// The settlement: clear junk for materials, then build from materials or buy outright with money. Plain data, changed only through these functions.
import { Rng } from './rng.js';
import { need } from './errors.js';
import { polysOverlap, rectPoly } from './geometry.js';
import { buildingShapes, problems, readPieces } from './building.js';

const total = (bag, more, sign = 1) => { for (const [k, n] of Object.entries(more ?? {})) { bag[k] = (bag[k] ?? 0) + sign * n; } };
const part = (cost, share) => Object.fromEntries(Object.entries(cost).map(([k, n]) => [k, Math.ceil(n * share)]));
export const canPay = (bag, cost) => Object.entries(cost).every(([k, n]) => (bag[k] ?? 0) >= n);

export function newSettlement(data, seed = 1) {
  const lot = data.startingLot, rng = new Rng(seed), s = { lot: { width: lot.width, depth: lot.depth }, money: lot.money, materials: {}, items: {}, junk: [], structures: [], buildings: [], nextId: 1 };
  const taken = [];
  if (lot.ruin) {                                              // what is left of a house, to build around or knock down
    const share = data.settings.settlement.repairShare, b = { id: s.nextId++, x: lot.ruin.x, y: lot.ruin.y, turn: lot.ruin.turn, pieces: readPieces(lot.ruin.rows, data.kit) };
    for (const p of b.pieces) p.paid = { how: 'materials', cost: part(data.kit.pieces[p.type].materials, p.broken ? share : 1) };
    s.buildings.push(b); taken.push(...buildingShapes(b, data.kit).ground);
  }
  for (const [type, count] of Object.entries(lot.junk)) for (let i = 0; i < count; i++) {
    const t = data.junk[type];
    let spot = null;
    for (let n = 0; n < 500 && !spot; n++) {
      const x = rng.next() * lot.width, y = rng.next() * lot.depth, turn = 0, poly = rectPoly(x, y, ...t.size, turn);
      if (inLot(s, poly) && !taken.some((q) => polysOverlap(poly, q, 0.3))) { spot = { x, y, turn }; taken.push(poly); }
    }
    need(spot, 'starting_lot_too_full', { type });
    s.junk.push({ id: s.nextId++, type, ...spot });
  }
  return s;
}
const inLot = (s, poly) => poly.every(([x, y]) => x >= 0 && y >= 0 && x <= s.lot.width && y <= s.lot.depth);
const find = (list, id) => { const i = list.findIndex((e) => e.id === id); need(i >= 0, 'no_such_thing', { id }); return i; };

export function clearJunk(data, s, id) {
  const i = find(s.junk, id), gained = data.junk[s.junk[i].type].yields;
  s.junk.splice(i, 1); total(s.materials, gained);
  return gained;
}

// ---- ground that is already in use
function shapesInUse(data, s, skip) {
  return [...s.junk.map((j) => rectPoly(j.x, j.y, ...data.junk[j.type].size, j.turn)),
    ...s.structures.filter((e) => e.id !== skip).map((e) => rectPoly(e.x, e.y, ...data.structures[e.type].size, e.turn)),
    ...s.buildings.filter((b) => b.id !== skip).flatMap((b) => buildingShapes(b, data.kit).ground)];
}
function needRoom(data, s, polys, skip) {
  need(polys.every((p) => inLot(s, p)), 'outside_the_lot');
  const used = shapesInUse(data, s, skip);
  need(!polys.some((p) => used.some((q) => polysOverlap(p, q))), 'something_in_the_way');
}

// ---- paying. how: 'materials' or 'money'
function price(data, t, how, name) {
  need(how === 'materials' || how === 'money', 'bad_payment', { how });
  const cost = how === 'money' ? t.price : t.materials;
  need(cost !== null && cost !== undefined, 'not_for_sale', { name, how });
  return cost;
}
function pay(s, how, cost) {
  if (how === 'money') { need(s.money >= cost, 'not_enough_money', { cost }); s.money -= cost; } else { need(canPay(s.materials, cost), 'not_enough_materials', { cost }); total(s.materials, cost, -1); }
}
function refund(data, s, paid) {
  const share = data.settings.settlement.refundShare;
  if (paid.how === 'money') { const n = Math.floor(paid.cost * share); s.money += n; return { money: n }; }
  const back = Object.fromEntries(Object.entries(paid.cost).map(([k, n]) => [k, Math.floor(n * share)]).filter(([, n]) => n));
  total(s.materials, back); return back;
}
const hasStation = (s, type) => s.structures.some((e) => e.type === type);

// ---- ready-made structures, placed freely at any angle
export function addStructure(data, s, type, { x, y, turn = 0 }, how = 'materials') {
  const t = data.structures[type];
  need(t, 'no_such_thing', { type }); const cost = price(data, t, how, type);
  need(how === 'money' || !t.needsStation || hasStation(s, t.needsStation), 'needs_station', { station: t.needsStation });
  need(!t.most || s.structures.filter((e) => e.type === type).length < t.most, 'already_have_the_most', { type });
  needRoom(data, s, [rectPoly(x, y, ...t.size, turn)]); pay(s, how, cost);
  const e = { id: s.nextId++, type, x, y, turn, on: true, paid: { how, cost } };
  s.structures.push(e); return e;
}
// ---- the radio beacon: it names the place, and every upgrade widens the land on all four sides
export const beaconOf = (s) => s.structures.find((e) => e.type === 'radio_beacon') ?? null;
export const beaconLevel = (s) => { const b = beaconOf(s); return b ? b.level ?? 1 : 0; };
export const stage = (data, s) => data.life.beacon.levels[beaconLevel(s) - 1]?.stage ?? 'camp';
export const nextBeacon = (data, s) => (beaconOf(s) ? data.life.beacon.levels[beaconLevel(s)] ?? null : null);
export function upgradeBeacon(data, s, how = 'materials') {
  need(beaconOf(s), 'no_beacon_here'); const t = nextBeacon(data, s); need(t, 'beacon_at_its_best');
  pay(s, how, price(data, t, how, 'radio_beacon')); beaconOf(s).level = beaconLevel(s) + 1; widen(s, t.widen ?? 0); return t.widen ?? 0;
}
function widen(s, d) {                                        // the corner of the lot is always 0, 0, so everything on it moves along
  s.lot = { ...s.lot, width: s.lot.width + 2 * d, depth: s.lot.depth + 2 * d, grown: (s.lot.grown ?? 0) + d };
  for (const e of [...s.junk, ...s.structures, ...s.buildings]) { e.x += d; e.y += d; }
}
export function moveStructure(data, s, id, { x, y, turn = 0 }) {
  const e = s.structures[find(s.structures, id)];
  needRoom(data, s, [rectPoly(x, y, ...data.structures[e.type].size, turn)], id); Object.assign(e, { x, y, turn }); return e;
}
export function removeStructure(data, s, id) { need(s.structures[find(s.structures, id)].type !== 'radio_beacon' || beaconLevel(s) < 2, 'beacon_holds_the_land'); return refund(data, s, s.structures.splice(find(s.structures, id), 1)[0].paid); }

// ---- custom buildings
export function startBuilding(data, s, { x, y, turn = 0 }, how = 'materials', type = 'floor') {
  need(data.kit.pieces[type]?.shape === 'bay', 'needs_a_floor', { type });
  const b = { id: s.nextId++, x, y, turn, pieces: [] };
  s.buildings.push(b);
  try { addPiece(data, s, b.id, { type, x: 0, y: 0, storey: 0 }, how); } catch (e) { s.buildings.pop(); throw e; }
  return b;
}
export function addPiece(data, s, buildingId, piece, how = 'materials') {
  const b = s.buildings[find(s.buildings, buildingId)], t = data.kit.pieces[piece.type];
  need(t, 'no_such_thing', { type: piece.type }); const cost = price(data, t, how, piece.type);
  need(how === 'money' || !t.needsStation || hasStation(s, t.needsStation), 'needs_station', { station: t.needsStation });
  const p = { ...piece }, bad = problems([...b.pieces, p], data.kit)[0];
  need(!bad, bad?.code, { piece: p });
  needRoom(data, s, buildingShapes({ ...b, pieces: [...b.pieces, p] }, data.kit).ground, b.id); pay(s, how, cost);
  p.paid = { how, cost }; b.pieces.push(p); return p;
}
export function removePiece(data, s, buildingId, piece) {
  const at = find(s.buildings, buildingId), b = s.buildings[at], shape = data.kit.pieces[piece.type]?.shape;
  const i = b.pieces.findIndex((p) => p.type === piece.type && p.x === piece.x && p.y === piece.y && p.storey === piece.storey && (shape !== 'edge' || p.side === piece.side));
  need(i >= 0, 'no_such_thing', { piece });
  const rest = b.pieces.filter((_, k) => k !== i);
  need(!problems(rest, data.kit).length, 'other_pieces_need_it', { piece });
  const back = refund(data, s, b.pieces[i].paid);
  if (rest.length) b.pieces = rest; else s.buildings.splice(at, 1);
  return back;
}

export function removeBuilding(data, s, id) {                  // knock the whole thing down at once
  const b = s.buildings[find(s.buildings, id)], got = {};
  for (const p of b.pieces) total(got, refund(data, s, p.paid));
  s.buildings.splice(s.buildings.indexOf(b), 1);
  return got;
}
// How long clearing a pile takes, in seconds: the smallest kind the least, the largest kind the most, the rest in between by size.
export function clearSeconds(data, type, kinds = data.junk) {
  const size = (j) => Math.cbrt(j.size[0] * j.size[1] * j.height), all = Object.values(kinds).map(size), lo = Math.min(...all), hi = Math.max(...all), [least, most] = data.settings.settlement.clearSeconds;
  return least + (most - least) * (hi > lo ? (size(kinds[type]) - lo) / (hi - lo) : 0);
}

// ---- broken panels: repaired in place, for a share of what a new one costs
export function repairCost(data, piece) { const t = data.kit.pieces[piece.type], share = data.settings.settlement.repairShare; return { price: Math.ceil(t.price * share), materials: part(t.materials, share) }; }
export function repairPiece(data, s, buildingId, piece, how = 'materials') {
  const b = s.buildings[find(s.buildings, buildingId)], p = b.pieces.find((q) => q.type === piece.type && q.x === piece.x && q.y === piece.y && q.storey === piece.storey && q.side === piece.side);
  need(p, 'no_such_thing', { piece }); need(p.broken, 'not_broken'); const cost = price(data, repairCost(data, p), how, p.type);
  pay(s, how, cost); delete p.broken;
  p.paid = { how: 'materials', cost: data.kit.pieces[p.type].materials };   // it counts as a whole panel from now on
  return p;
}

// ---- making items at a station, and running costs
export function craft(data, s, recipeId) {
  const r = data.recipes[recipeId];
  need(r, 'no_such_thing', { recipeId }); need(!r.station || hasStation(s, r.station), 'needs_station', { station: r.station });
  pay(s, 'materials', r.materials); total(s.items, { [r.makes]: r.count ?? 1 }); return r.makes;
}
export function supplies(data, s) {                            // made and used of power, water and so on, by everything switched on
  const out = {};
  for (const e of s.structures) if (e.on) { const t = data.structures[e.type]; for (const [k, n] of Object.entries(t.gives ?? {})) (out[k] ??= { made: 0, used: 0 }).made += n; for (const [k, n] of Object.entries(t.uses ?? {})) (out[k] ??= { made: 0, used: 0 }).used += n; }
  for (const v of Object.values(out)) v.short = Math.max(0, v.used - v.made);
  return out;
}

// The settlement as a battle map, so a fight can happen in what the player built.
export function settlementMap(data, s) {
  const m = { width: s.lot.width, height: s.lot.depth, walls: [], floors: [], links: [] };
  for (const j of s.junk) m.walls.push({ poly: rectPoly(j.x, j.y, ...data.junk[j.type].size, j.turn), z0: 0, z1: data.junk[j.type].height });
  for (const e of s.structures) m.walls.push({ poly: rectPoly(e.x, e.y, ...data.structures[e.type].size, e.turn), z0: 0, z1: data.structures[e.type].height });
  for (const b of s.buildings) { const g = buildingShapes(b, data.kit); m.walls.push(...g.walls); m.floors.push(...g.floors); m.links.push(...g.links); }
  return m;
}
