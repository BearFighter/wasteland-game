// Between fights: settlers, the party, camp level, raids, landmarks and rides. The numbers live in data/life.json.
import { need } from './errors.js';
import { Rng } from './rng.js';
import { beaconOf } from './settlement.js';

export const beds = (data, g) => g.settlement.structures.reduce((n, s) => n + (data.structures[s.type].gives?.beds ?? 0), 0);
export const people = (g) => [...g.party, ...g.settlers];
export const settled = (data, g) => people(g).filter((p) => p.id !== 'p1' && data.units[p.type].group !== 'companion').length;

export function campLevel(data, g) {
  const L = data.life.level, pieces = g.settlement.buildings.reduce((n, b) => n + b.pieces.length, 0);
  const score = g.settlement.structures.length * L.perStructure + Math.floor(pieces / L.perPieces), level = L.steps.filter((s) => score >= s).length;
  return { level, score, next: L.steps[level] ?? null };
}

export function afterTrip(data, g, won) {                      // runs once when a fight away from camp ends
  const news = [], A = data.life.arrivals, R = data.life.raids;
  g.trips++;
  if ((won || !A.afterWins) && (!A.needsBeacon || beaconOf(g.settlement)) && (!A.needsFreeBed || beds(data, g) > settled(data, g))) {
    const rng = new Rng(g.rng), taken = new Set(people(g).map((p) => p.name)), free = A.names.filter((n) => !taken.has(n));
    const name = free.length ? rng.pick(free) : `Settler ${g.nextPerson}`;
    g.rng = rng.state;
    g.settlers.push({ id: `s${g.nextPerson++}`, type: A.type, name, weapons: [...data.units[A.type].weapons] });
    news.push({ kind: 'arrival', name });
  }
  const { level } = campLevel(data, g);
  if (!g.raid && level >= R.fromLevel && g.trips - g.lastRaid >= R.everyTrips) {
    g.raid = { level: Math.min(level, Math.max(...Object.keys(R.groups).map(Number))) };
    news.push({ kind: 'raid' });
  }
  return news;
}

export function joinParty(data, g, id) {
  const i = g.settlers.findIndex((p) => p.id === id);
  need(i >= 0, 'no_such_thing', { id }); need(g.party.length < data.life.partyLimit, 'party_full');
  g.party.push(...g.settlers.splice(i, 1));
}
export function leaveParty(g, id) {                            // the first two, you and your animal, always stay
  const i = g.party.findIndex((p) => p.id === id);
  need(i > 1, 'no_such_thing', { id });
  g.settlers.push(...g.party.splice(i, 1));
}
export function equip(data, g, id, weapon) {                   // swaps a spare weapon in; whatever it replaces goes back into the store
  const p = people(g).find((q) => q.id === id), w = data.weapons[weapon], items = g.settlement.items;
  need(p && w, 'no_such_thing', { id, weapon }); need((items[weapon] ?? 0) > 0, 'not_enough_materials');
  const at = p.weapons.findIndex((k) => data.weapons[k].kind === w.kind);
  items[weapon]--;
  if (at < 0) { p.weapons.push(weapon); return; }
  const old = p.weapons[at];
  p.weapons[at] = weapon; items[old] = (items[old] ?? 0) + 1;
}

// ---- the real map
const RAD = Math.PI / 180;
export function metres(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function heading(a, b) {                                // degrees clockwise from north
  const d = (b.lon - a.lon) * RAD, p = a.lat * RAD, q = b.lat * RAD;
  return (Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / RAD + 360) % 360;
}
export function addLandmark(g, { lat, lon, name }) {
  const l = { id: `m${g.town.nextId++}`, name, lat, lon, visits: 0 };
  g.town.landmarks.push(l);
  return l;
}
export function encounterAt(data, g, spot) {                   // same spot and visit, same fight; a new one each visit
  let h = 2166136261;
  for (const c of `${spot.id}:${spot.lat.toFixed(5)}:${spot.lon.toFixed(5)}:${spot.visits}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const pools = data.life.landmarks.pools, pool = pools[Math.min(campLevel(data, g).level, Math.max(...Object.keys(pools).map(Number)))];
  return { id: new Rng(h).pick(pool), seed: h };
}
export function addRide(data, g, { name, points }) {           // a route the rider already trusts, with stops spread evenly along it
  need(points.length > 1, 'route_too_short');
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + metres(points[i - 1], points[i]));
  const length = at.at(-1), n = data.life.rides.stops, id = `r${g.town.nextId++}`;
  need(length > 200, 'route_too_short');
  const stops = Array.from({ length: n }, (_, k) => {
    const want = (length * (k + 1)) / n, i = Math.max(1, at.findIndex((d) => d >= want - 1e-6));
    const t = at[i] > at[i - 1] ? (want - at[i - 1]) / (at[i] - at[i - 1]) : 0, p = points[i - 1], q = points[i];
    return { id: `${id}s${k + 1}`, lat: p.lat + (q.lat - p.lat) * t, lon: p.lon + (q.lon - p.lon) * t, along: want, done: false, visits: 0 };
  });
  const ride = { id, name, points, length, stops };
  g.town.rides.push(ride);
  return ride;
}
export const nextStop = (ride) => ride.stops.find((s) => !s.done) ?? null;
export const waitingStop = (ride) => ride.stops.find((s) => !s.done && !s.reached) ?? null;   // where the arrow points
export const reachedStop = (ride) => ride.stops.find((s) => s.reached && !s.done) ?? null;   // ridden to, still to be played
