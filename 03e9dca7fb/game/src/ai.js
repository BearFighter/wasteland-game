// Enemy decisions. At the start of a turn the fighter's situation picks a weighted table and one intent is drawn from it.
// Before each action the fighter looks again at what that intent means right now. The tables are data: data/behaviours.json.
//   intent   attack | goal | retreat | guard
//   method   shoot | melee
//   manner   bold: straight at it. careful: prefers cover and leaves fighters in a brawl alone
//   holds    true: stays in a brawl instead of breaking away
import { dist } from './geometry.js';
import { sameStorey } from './paths.js';

const situations = {
  healthAtMost: (b, u, v) => b.left(u) / u.health <= v,
  friendsStandingAtMost: (b, u, v) => b.standing(u.side).length - 1 <= v,
  foeWithin: (b, u, v) => foes(b, u).some((f) => dist(f.pos, u.pos) <= v),
};
const foes = (b, u) => b.standing(u.side === 'player' ? 'enemy' : 'player');
const order = {                                                // lower comes first
  nearest: (b, u, t) => dist(u.pos, t.pos),
  weakest: (b, u, t) => b.left(t),
  toughest: (b, u, t) => -b.left(t),
  most_hurt: (b, u, t) => b.left(t) - t.health,
  least_armoured: (b, u, t) => Object.values(b.type(t).armour).reduce((s, n) => s + n, 0),
  best_chance: (b, u, t) => -Math.max(0, ...u.weapons.map((w) => b.preview(u.id, t.id, w).chance)),
  yet_to_act: (b, u, t) => (t.acted ? 1 : 0),
  in_a_brawl: (b, u, t) => (b.engagedWith(t).length ? 0 : 1),
};

export function choose(b, u) {
  const t = b.data.behaviours[b.type(u).behaviour];
  const s = t.situations.find((x) => Object.entries(x.when).every(([k, v]) => situations[k](b, u, v))) ?? t.situations.at(-1);
  return { ...b.rng.weighted(s.choices), targets: t.targets };
}
function rank(b, u, list, targets) {
  let left = list;
  for (const key of targets) {
    if (left.length < 2) break;
    const v = left.map((t) => order[key](b, u, t)), lo = Math.min(...v);
    left = left.filter((_, i) => v[i] <= lo + 1e-9);
  }
  return left.length > 1 ? b.rng.pick(left) : left[0];
}
const guns = (b, u) => u.weapons.filter((w) => b.data.weapons[w].kind === 'ranged');

export function takeTurn(b, id) {
  const u = b.unit(id);
  b.begin(id);
  const plan = choose(b, u);
  b.event('intent', { id, intent: plan.intent, method: plan.method ?? null, manner: plan.manner });
  while (b.state.active === id) if (!act(b, u, plan)) b.finish();
}

function act(b, u, plan) {
  const busy = b.engagedWith(u);
  if (busy.length && (plan.holds || plan.method === 'melee')) return strike(b, u, busy, plan);
  if (plan.intent === 'retreat') return goTo(b, u, u.home, 'careful') || (busy.length ? strike(b, u, busy, plan) : fight(b, u, plan, foes(b, u)));
  if (plan.intent === 'goal' && b.state.goal.kind === 'reach' && u.side === (b.state.goal.side ?? 'enemy')) return goTo(b, u, b.state.goal.pos, plan.manner) || fight(b, u, plan, foes(b, u));
  if (plan.intent === 'guard' && b.state.goal.kind === 'protect') {
    const ward = b.state.units.find((v) => v.id === b.state.goal.id && !v.down);
    if (ward) { const threat = rank(b, ward, foes(b, u), ['nearest']); if (threat) return fight(b, u, plan, [threat]); }
  }
  return fight(b, u, plan, foes(b, u));
}

function strike(b, u, list, plan) {
  const t = rank(b, u, list, plan.targets), w = b.bestMelee(u) ?? guns(b, u)[0];
  if (!t || !w) return false;
  b.attack(u.id, t.id, w); return true;
}

function fight(b, u, plan, list) {
  if (!list.length) return false;
  const gun = guns(b, u)[0], melee = b.bestMelee(u);
  return (plan.method === 'shoot' && gun) || !melee ? shoot(b, u, plan, list, gun) : brawl(b, u, plan, list);
}

function shoot(b, u, plan, list, gun) {
  const fair = plan.manner === 'careful' ? list.filter((t) => !b.engagedWith(t).length) : list;
  const open = fair.filter((t) => b.preview(u.id, t.id, gun).ok && !b.engagedWith(u).length);
  if (open.length) { b.attack(u.id, rank(b, u, open, plan.targets).id, gun); return true; }
  const t = rank(b, u, fair.length ? fair : list, plan.targets), f = b.field(u, b.type(u).move), range = b.data.weapons[gun].range, keep = b.rules.ai.shooterKeepsAway, stuck = b.engagedWith(u);
  let best = null;
  for (const p of thin(f.spots().filter((s) => f.standable(s)))) {
    const gap = Math.hypot(p.x - t.pos.x, p.y - t.pos.y, p.z - t.pos.z) - u.radius - t.radius;
    if (gap > range.long || gap < Math.min(keep, range.short)) continue;
    const there = { ...u, pos: p };
    if (stuck.some((v) => dist(v.pos, p) < b.rules.ai.breakAwayBy)) continue;   // backing off means really getting clear
    if (!b.look(there, t).seen) continue;
    let score = p.cost + (gap > range.short ? 3 : 0);
    if (plan.manner === 'careful') score -= 8 * b.look(t, there).hidden;   // harder for the target to see
    if (!best || score < best.score) best = { p, score };
  }
  if (best) { b.move(u.id, { x: best.p.x, y: best.p.y, z: best.p.z }); return true; }
  return goTo(b, u, t.pos, plan.manner, t) || (b.engagedWith(u).length ? strike(b, u, b.engagedWith(u), plan) : false);
}

function brawl(b, u, plan, list) {
  const near = b.engagedWith(u).filter((t) => list.includes(t));
  if (near.length) return strike(b, u, near, plan);
  const f = b.field(u, b.type(u).charge), can = list.filter((t) => b.look(u, t).seen && b.chargeSpot(u, t, f));
  if (can.length) { b.charge(u.id, rank(b, u, can, plan.targets).id); return true; }
  const t = rank(b, u, list, plan.targets);
  return goTo(b, u, t.pos, plan.manner, t);
}

// Heads for a place as far as one move allows. `foe` means stop in contact with it.
function goTo(b, u, pos, manner, foe = null) {
  if (sameStorey(u.pos, pos) && dist(u.pos, pos) < 0.5) return false;
  const far = b.field(u, Infinity, pos), f = b.field(u, b.type(u).move);
  const way = foe ? b.chargeSpot(u, foe, far)?.way : far.to(pos) ?? nearestWay(far, pos);
  if (!way || way.length < 0.3) return false;
  let p = b.stopShort(u, way.path, Math.min(way.length, b.type(u).move), f);
  if (p && manner === 'careful') {                             // give up some distance to end out of sight
    const watchers = foes(b, u), togo = dist(p, pos);
    let best = { p, score: exposure(b, u, p, watchers) * 4 };
    for (const s of thin(f.spots().filter((q) => f.standable(q) && q.cost >= b.type(u).move / 2 && dist(q, pos) < togo + 2.5), 24)) {
      const score = exposure(b, u, s, watchers) * 4 + Math.max(0, dist(s, pos) - togo);
      if (score < best.score - 1e-9) best = { p: { x: s.x, y: s.y, z: s.z }, score };
    }
    p = best.p;
  }
  if (!p) return false;
  b.move(u.id, p); return true;
}
const exposure = (b, u, p, list) => list.reduce((s, t) => s + 1 - b.look(t, { ...u, pos: p }).hidden, 0) / Math.max(1, list.length);
function nearestWay(f, pos) { const s = f.spots().filter((p) => f.standable(p)).sort((a, b) => dist(a, pos) - dist(b, pos))[0]; return s ? f.to(s) : null; }
function thin(spots, most = 60) { const step = Math.max(1, Math.ceil(spots.length / most)); return spots.filter((_, i) => i % step === 0); }

// Plays every enemy turn that is due, stopping when the player has a choice to make.
export function playEnemies(b) {
  while (!b.state.over && b.state.side === 'enemy') takeTurn(b, b.rng.pick(b.waiting('enemy')).id);
}
