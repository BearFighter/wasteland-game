// The whole save: people, the settlement, the town map, and the fight in progress if there is one.
import { Battle } from './battle.js';
import { need } from './errors.js';
import { pointPolyDist, rectPoly } from './geometry.js';
import { afterTrip, encounterAt } from './life.js';
import { fillBodies, fillPlace, search } from './loot.js';
import { generateMap } from './mapgen.js';
import { Ground } from './paths.js';
import { Rng } from './rng.js';
import { newSettlement, settlementMap } from './settlement.js';
import { collect, emptyBags } from './sharing.js';

export const SAVE_VERSION = 2;
const newSeed = (game) => { const rng = new Rng(game.rng), n = Math.floor(rng.next() * 4294967296); game.rng = rng.state; return n; };

export function newGame(data, { companion, seed = 1, name = null }) {
  need(data.units[companion]?.group === 'companion', 'bad_companion', { companion });
  return {
    version: SAVE_VERSION, rng: seed >>> 0,
    party: [{ id: 'p1', type: 'wanderer', name, weapons: [...data.units.wanderer.weapons] }, { id: 'p2', type: companion, name: null, weapons: [...data.units[companion].weapons] }],
    settlers: [], nextPerson: 1, trips: 0, lastRaid: 0, raid: null, settlement: newSettlement(data, seed), pack: emptyBags(), gifts: [],
    town: { nextId: 1, home: null, landmarks: [], rides: [], riding: null }, fights: [], battle: null,
  };
}

function begin(data, game, info, map, enemies, seed) {
  need(!game.battle, 'already_fighting');
  const fighters = [...game.party.map((p, i) => ({ ...p, side: 'player', pos: map.playerStarts[i] })), ...enemies.map((type, i) => ({ type, side: 'enemy', pos: map.enemyStarts[i] }))];
  const b = Battle.start(data, { map, fighters, seed });
  const place = info.place ?? [];
  game.battle = { ...info, place: [...place, ...fillBodies(data, new Rng(newSeed(game)), b.state.units.filter((u) => u.side === 'enemy'), place.length + 1)], state: b.state };
  return b;
}
export function startEncounter(data, game, id, seed = newSeed(game)) {
  const e = data.encounters[id];
  need(e, 'no_such_thing', { id });
  const place = e.place ? fillPlace(data, new Rng(newSeed(game)), e.place) : [];
  const map = generateMap(data, e.kind, seed, { players: game.party.length, enemies: e.enemies.length, spots: place.map((s) => s.type) });
  place.forEach((s, i) => Object.assign(s, { x: map.spots[i].x, y: map.spots[i].y }));
  return begin(data, game, { encounter: id, place }, map, e.enemies, seed);
}
export function visit(data, game, spot, rideId = null) {       // a landmark, or a stop on a ride
  const e = encounterAt(data, game, spot), b = startEncounter(data, game, e.id, e.seed);
  game.battle.spot = spot.id; game.battle.ride = rideId;
  return b;
}
export function startRaid(data, game) {                        // fought in the camp exactly as the player built it
  need(game.raid, 'nothing_to_fight');
  const s = game.settlement, rng = new Rng(newSeed(game)), map = settlementMap(data, s), enemies = data.life.raids.groups[game.raid.level], g = new Ground(map), mesh = g.mesh(0.4);
  const spots = (n, ok) => {
    const out = [];
    for (let k = 0; k < 4000 && out.length < n; k++) {
      const p = { x: rng.next() * map.width, y: rng.next() * map.height, z: 0 };
      if (ok(p) && !mesh[g.index(p)] && out.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 1.5)) out.push(p);
    }
    return out;
  };
  const fire = s.structures.find((e) => e.type === 'camp_fire') ?? s.structures[0] ?? { x: map.width / 2, y: map.height / 2 };
  let mine = [];
  for (let r = 4; r < 30 && mine.length < game.party.length; r += 3) mine = spots(game.party.length, (p) => Math.hypot(p.x - fire.x, p.y - fire.y) < r);
  need(mine.length === game.party.length, 'bad_start_position');
  const way = g.reach({ pos: mine[0], radius: 0.4 }), edge = (p) => Math.min(p.x, p.y, map.width - p.x, map.height - p.y);
  const theirs = spots(enemies.length, (p) => edge(p) < 2.5 && mine.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 8) && way.to(p));
  need(theirs.length === enemies.length, 'bad_start_position');
  map.playerStarts = mine; map.enemyStarts = theirs;
  return begin(data, game, { encounter: 'raid', raid: true }, map, enemies, rng.int(1, 4294967295));
}
export function endEncounter(data, game) {
  const { encounter, state, raid, spot, ride, place } = game.battle ?? {};
  need(state?.over, 'fight_not_finished');
  const won = state.over.winner === 'player', e = data.encounters[encounter], r = won ? e?.reward ?? {} : {}, s = game.pack;      // what is found goes into your pack, see sharing.js
  game.settlement.money += r.money ?? 0;
  for (const [bag, more] of [[s.materials, r.materials], [s.items, r.items]]) for (const [k, n] of Object.entries(more ?? {})) bag[k] = (bag[k] ?? 0) + n;
  const result = { encounter, won, rounds: state.round, down: state.units.filter((u) => u.side === 'player' && u.down).map((u) => u.id), news: [], found: {} };
  const old = won && e?.place && !place ? fillPlace(data, new Rng(newSeed(game)), e.place) : [];      // a fight saved before things to search stood on the map: hand it all over
  for (const x of old) search(old, x.id, s.materials);
  for (const x of place ?? old) for (const [k, n] of Object.entries(x.took ?? (x.searched ? x.gives : {}))) result.found[k] = (result.found[k] ?? 0) + n;
  game.battle = null;
  if (raid) { game.raid = null; game.lastRaid = game.trips; } else {
    const mark = game.town.landmarks.find((m) => m.id === spot), stop = game.town.rides.find((x) => x.id === ride)?.stops.find((x) => x.id === spot);
    if (mark) mark.visits++;
    if (stop) { stop.visits++; if (won) stop.done = true; }
    result.news = afterTrip(data, game, won);
  }
  game.fights.push({ encounter, won, rounds: result.rounds, down: result.down });
  return result;
}
// Things standing on the map, and whoever fell there. A body's spot is where it lies now.
export function toSearch(game) {
  const { place, state } = game.battle;
  return place?.flatMap((s) => { if (!s.body) return [s]; const u = state.units.find((e) => e.id === s.body); return u.down ? [Object.assign(s, { x: u.pos.x, y: u.pos.y, z: u.pos.z ?? 0 })] : []; });
}
// After a win the place can be searched. Whoever does it has to stand next to the thing.
export const canSearch = (game) => game.battle?.state.over?.winner === 'player' && (toSearch(game)?.some((s) => !s.searched) ?? false);
export function searchSpot(data, game, who, id) {
  need(canSearch(game), 'nothing_to_search');
  const s = toSearch(game).find((e) => e.id === id), u = game.battle.state.units.find((e) => e.id === who); need(s && u, 'no_such_thing', { id });
  need(Math.abs((u.pos.z ?? 0) - (s.z ?? 0)) < 0.5 && (s.body ? Math.hypot(u.pos.x - s.x, u.pos.y - s.y) : pointPolyDist(u.pos, rectPoly(s.x, s.y, ...data.loot.spots[s.type].size, 0))) < 1, 'too_far_away');
  const b = s.body ? 'items' : 'materials';
  return search(game.battle.place, id, null, (gives) => { const r = collect(data, game, { [b]: gives }); return { took: r.took[b], left: r.left[b] }; });   // what does not fit stays where it is
}

export const save = (game) => JSON.stringify(game);
export function load(data, text) {
  const game = JSON.parse(text);
  need(game.version === SAVE_VERSION, 'save_from_another_version', { version: game.version });
  game.pack ??= emptyBags(); game.gifts ??= [];                 // saves from before there was a pack
  return { game, battle: game.battle ? new Battle(data, game.battle.state) : null };
}
