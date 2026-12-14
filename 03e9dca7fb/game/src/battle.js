// A battle: whose turn it is, what each fighter may do, and an event log the screen plays back. Plain data in `state`, so it saves as JSON.
import { Rng } from './rng.js';
import { need } from './errors.js';
import { dist } from './geometry.js';
import { look } from './sight.js';
import { GROUND_STEP, Ground, sameStorey, walk } from './paths.js';
import { chanceFrom, rollHit } from './checks.js';

export const CONTACT = 0.06;                                   // metres between bodies that still counts as touching
const reachOf = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const other = (side) => (side === 'player' ? 'enemy' : 'player');

export class Battle {
  constructor(data, state) {
    this.data = data; this.rules = data.settings.battle; this.state = state;
    this.rng = new Rng(state.rng);
    this.ground = new Ground(state.map);
    this.slabs = (state.map.floors ?? []).filter((f) => f.z > GROUND_STEP);
  }

  // fighters: [{ type, side, pos: {x, y}, weapons?, name?, harm? }]
  static start(data, { map, fighters, seed = 1, goal = { kind: 'defeat' } }) {
    const units = fighters.map((f, i) => {
      const t = data.units[f.type];
      need(t, 'unknown_unit', { type: f.type });
      return { id: f.id ?? `${f.side[0]}${i + 1}`, type: f.type, side: f.side, name: f.name ?? null, pos: { z: 0, ...f.pos }, home: { z: 0, ...f.pos }, radius: t.radius, height: t.height,
        health: t.health, harm: { normal: 0, radiation: 0, ...f.harm }, weapons: [...(f.weapons ?? t.weapons)], actions: 0, acted: false, chargedAt: null, down: false };
    });
    const b = new Battle(data, { version: 1, rng: seed >>> 0, map, goal, units, round: 0, side: null, active: null, first: null, streak: { playerMisses: 0, enemyHits: 0 }, log: [], over: null });
    for (const u of units) {
      need(b.ground.mesh(u.radius)[b.ground.index(u.pos)] === 0, 'bad_start_position', { id: u.id });
      need(units.every((v) => v === u || !sameStorey(v.pos, u.pos) || dist(v.pos, u.pos) >= v.radius + u.radius), 'bad_start_position', { id: u.id });
    }
    b.newRound();
    return b;
  }

  // ---- looking things up
  unit(id) { const u = this.state.units.find((v) => v.id === id); need(u, 'no_such_fighter', { id }); return u; }
  type(u) { return this.data.units[u.type]; }
  left(u) { return u.health - u.harm.normal - u.harm.radiation; }
  standing(side) { return this.state.units.filter((u) => !u.down && (!side || u.side === side)); }
  touching(a, b) { return sameStorey(a.pos, b.pos) && dist(a.pos, b.pos) <= a.radius + b.radius + CONTACT; }
  engagedWith(u) { return this.standing(other(u.side)).filter((v) => this.touching(u, v)); }
  look(a, b) { return look(a, b, this.state.map.walls, this.slabs); }
  waiting(side) { return this.standing(side).filter((u) => !u.acted); }
  field(u, limit, until = null) { return this.ground.reach(u, { limit, until, foes: this.standing(other(u.side)), friends: this.standing(u.side).filter((v) => v !== u) }); }

  // ---- rounds and turns: sides take turns acting with one fighter; the side with fewer standing starts the round
  event(kind, detail = {}) { const e = { n: this.state.log.length, round: this.state.round, kind, ...detail }; this.state.log.push(e); return e; }
  newRound() {
    const s = this.state, p = this.standing('player').length, e = this.standing('enemy').length;
    s.round++;
    s.first = p === e ? (s.first ? other(s.first) : this.rng.pick(['player', 'enemy'])) : p < e ? 'player' : 'enemy';
    s.side = s.first;
    for (const u of s.units) { u.acted = false; u.actions = 0; }
    this.event('round', { first: s.first });
  }
  begin(id) {
    const s = this.state, u = this.unit(id);
    need(!s.over, 'battle_over'); need(!s.active, 'someone_is_acting', { id: s.active });
    need(u.side === s.side, 'not_their_turn', { id }); need(!u.down && !u.acted, 'cannot_act', { id });
    s.active = id; u.actions = this.rules.actionsPerTurn;
    if (u.side === 'player') s.streak.playerMisses = 0; else s.streak.enemyHits = 0;
    return this.event('begin', { id });
  }
  finish() {
    const s = this.state, u = this.unit(s.active);
    u.acted = true; u.actions = 0; u.chargedAt = null; s.active = null;
    this.event('end', { id: u.id });
    this.passTurn();
  }
  passTurn() {
    const s = this.state;
    if (s.over) return;
    if (this.waiting(other(s.side)).length) s.side = other(s.side);
    else if (!this.waiting(s.side).length) this.newRound();
  }
  acting(id) {
    const u = this.unit(id);
    need(!this.state.over, 'battle_over'); need(this.state.active === id, 'not_acting', { id }); need(u.actions > 0, 'no_actions_left', { id });
    return u;
  }
  spend(u) { u.actions--; this.state.rng = this.rng.state; if (this.state.active === u.id && (u.down || u.actions === 0 || this.state.over)) this.finish(); }

  // ---- moving
  move(id, pos) {
    const u = this.acting(id), f = this.field(u, this.type(u).move), way = f.to(pos);
    need(way, 'cannot_reach', { id, pos }); need(f.standable(pos), 'spot_taken', { id, pos });
    this.travel(u, way, 'move'); u.chargedAt = null; this.spend(u);
  }
  // Runs into contact with a foe that can be seen. The next hand-to-hand attack on it is stronger.
  chargeSpot(u, foe, f = this.field(u, this.type(u).charge)) {
    let best = null;
    for (let k = 0; k < 32; k++) {
      const a = (k / 32) * 2 * Math.PI, r = u.radius + foe.radius + 0.02, p = { x: foe.pos.x + Math.cos(a) * r, y: foe.pos.y + Math.sin(a) * r, z: foe.pos.z };
      const way = f.standable(p) ? f.to(p) : null;
      if (way && (!best || way.length < best.way.length)) best = { pos: p, way };
    }
    return best;
  }
  charge(id, foeId) {
    const u = this.acting(id), foe = this.unit(foeId);
    need(foe.side !== u.side && !foe.down, 'bad_target', { foeId }); need(!this.engagedWith(u).length, 'already_engaged', { id });
    need(this.look(u, foe).seen, 'no_line_of_sight', { id, foeId });
    const spot = this.chargeSpot(u, foe);
    need(spot, 'cannot_reach', { id, foeId });
    this.travel(u, spot.way, 'charge', { target: foeId }); u.chargedAt = u.down ? null : foeId; this.spend(u);
  }
  travel(u, way, kind, extra = {}) {
    const end = way.path[way.path.length - 1];
    for (const foe of this.engagedWith(u)) {                    // leaving contact gives a free strike to anyone not busy with someone else
      if ((sameStorey(foe.pos, end) && dist(foe.pos, end) <= foe.radius + u.radius + CONTACT) || this.engagedWith(foe).length > 1) continue;
      const w = this.bestMelee(foe);
      if (w) this.resolve(foe, u, w, { free: true });
      if (u.down) return;
    }
    const from = { ...u.pos };
    u.pos = { x: end.x, y: end.y, z: end.z ?? 0 };
    this.event(kind, { id: u.id, from, path: way.path, length: Math.round(way.length * 100) / 100, ...extra });
  }
  bestMelee(u) { return u.weapons.filter((w) => this.data.weapons[w].kind === 'melee').sort((a, b) => this.data.weapons[b].damage - this.data.weapons[a].damage)[0] ?? null; }

  // ---- attacking. preview() is what the screen shows before the player commits: the honest chance and why.
  preview(id, targetId, weaponId) {
    const u = this.unit(id), t = this.unit(targetId), w = this.data.weapons[weaponId], R = this.rules.aim;
    const no = (why) => ({ ok: false, why, chance: 0, reasons: [] });
    if (!w || !u.weapons.includes(weaponId)) return no('no_such_weapon');
    if (u.side === t.side || t.down || u.down) return no('bad_target');
    const close = this.touching(u, t), reasons = [], add = (key, value) => value && reasons.push({ key, value });
    let hidden = 0;
    if (w.kind === 'melee') {
      if (!close) return no('not_touching');
      if (u.chargedAt === targetId) add('charged', R.charged);
      if (this.engagedWith(t).length > 1) add('outnumbered', R.outnumbered);
    } else {
      if (this.engagedWith(u).length && !close) return no('busy_in_melee');
      const d = Math.max(0, reachOf(u.pos, t.pos) - u.radius - t.radius);
      if (d > w.range.long) return no('out_of_range');
      const seen = this.look(u, t);
      if (!seen.seen) return no('no_line_of_sight');
      hidden = seen.hidden;
      if (close) add('shooting_in_melee', R.shootingInMelee);
      else if (d > w.range.short) add('long_range', R.longRange);
      if ((u.pos.z ?? 0) - (t.pos.z ?? 0) > 1.5) add('high_ground', R.highGround);
      const c = this.cover(hidden);
      if (c) add(c.key, c.aim);
    }
    add('weapon', w.aim ?? 0);
    const base = this.type(u).skills[w.skill] ?? 0;
    return { ok: true, chance: chanceFrom(base, reasons, this.rules.chance), base, reasons, hidden, cover: this.cover(hidden)?.key ?? null, damage: w.damage, damageType: w.damageType };
  }
  cover(hidden) { return [...this.rules.cover].sort((a, b) => b.hiddenFrom - a.hiddenFrom).find((c) => hidden >= c.hiddenFrom) ?? null; }
  attack(id, targetId, weaponId) {
    const u = this.acting(id), t = this.unit(targetId), p = this.preview(id, targetId, weaponId);
    need(p.ok, p.why, { id, targetId, weaponId });
    this.resolve(u, t, weaponId); u.chargedAt = null; this.spend(u);
  }
  resolve(u, t, weaponId, { free = false } = {}) {
    const w = this.data.weapons[weaponId], p = this.preview(u.id, t.id, weaponId), s = this.state;
    if (free) { p.reasons.push({ key: 'free_strike', value: this.rules.aim.freeStrike }); p.chance = chanceFrom(p.base, p.reasons, this.rules.chance); }
    const downed = s.units.filter((v) => v.side === 'player' && v.down).length;
    const roll = rollHit(this.rng, p.chance, { side: u.side, streak: s.streak, downed, assist: free ? null : this.rules.assist });
    if (!free) { if (u.side === 'player') s.streak.playerMisses = roll.hit ? 0 : s.streak.playerMisses + 1; else s.streak.enemyHits = roll.hit ? s.streak.enemyHits + 1 : 0; }
    const e = this.event('attack', { id: u.id, target: t.id, weapon: weaponId, free, chance: p.chance, reasons: p.reasons, roll: roll.roll, adjusted: roll.adjusted, helped: roll.helped, hit: roll.hit });
    if (!roll.hit) return;
    const bonus = { damage: 0, pierce: 0 };
    for (const x of w.extras ?? []) if (this.rng.percent() < x.chance) bonus[x.effect] += x.amount;
    const coverArmour = p.cover ? this.rules.coverArmour : 0;
    const rating = Math.max(0, (this.type(t).armour[w.damageType] ?? 0) + coverArmour - bonus.pierce);
    const block = this.rng.int(1, this.rules.armourDie), stopped = rating && block <= rating ? block : 0;
    const dealt = Math.max(0, w.damage + bonus.damage - stopped);
    Object.assign(e, { rolledDamage: w.damage + bonus.damage, damageType: w.damageType, armour: rating, armourRoll: rating ? block : null, stopped, dealt });
    t.harm[w.damageType === 'radiation' ? 'radiation' : 'normal'] += dealt;
    if (dealt && this.left(t) <= 0) { t.down = true; t.acted = true; this.event('down', { id: t.id, by: u.id }); this.checkOver(); }
  }
  checkOver() {
    const s = this.state, p = this.standing('player').length, e = this.standing('enemy').length;
    if (!s.over && (!p || !e)) { s.over = { winner: p ? 'player' : 'enemy', round: s.round }; this.event('over', s.over); }
  }
  // How far along a longer path a fighter can get this action, ending somewhere they may stand.
  stopShort(u, path, length, f) {
    for (let L = length; L > 0.2; L -= 0.2) { const p = walk(path, L).at(-1); if (f.standable(p) && f.to(p)) return p; }
    return null;
  }
}
