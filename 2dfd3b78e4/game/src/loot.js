// Loot without clutter: a place has a few search spots, and each one hands over everything in it at once.
import { need } from './errors.js';

export function fillPlace(data, rng, { size, spots }) {
  const p = data.loot.places[size]; need(p, 'no_such_thing', { size });
  const names = Object.keys(data.loot.spots), list = Array.from({ length: p.spots }, (_, i) => ({ id: i + 1, type: spots?.[i] ?? rng.pick(names), gives: {}, searched: false }));
  for (let n = 0; n < p.parts; n++) {                          // deal the parts out one at a time, so the total is always exact
    const s = n < list.length ? list[n] : rng.pick(list), kinds = Object.entries(data.loot.spots[s.type].gives).map(([id, weight]) => ({ id, weight }));
    const k = rng.weighted(kinds).id; s.gives[k] = (s.gives[k] ?? 0) + 1;
  }
  return list;
}
// What each fallen enemy carries: something of theirs, or something of the animal's. Never one of its own teeth.
export function fillBodies(data, rng, units, firstId = 1) {
  const L = data.loot.bodies;
  return units.map((u, i) => {
    const animal = data.units[u.type].group === 'animals', arms = data.units[u.type].weapons, kind = rng.pick(animal ? L.animals : arms.length ? L.people : L.people.filter((k) => k !== 'their_weapon'));
    return { id: firstId + i, body: u.id, type: u.type, gives: { [kind === 'their_weapon' ? rng.pick(arms) : kind]: 1 }, searched: false };
  });
}
// take(gives) says how much of it was carried off: { took, left }. Without it everything goes into `bag`.
export function search(place, id, bag, take = null) {
  const s = place.find((e) => e.id === id); need(s, 'no_such_thing', { id }); need(!s.searched, 'already_searched', { id });
  if (take) {
    const { took, left } = take(s.gives); need(Object.keys(took).length, 'pack_full', { id });
    s.took ??= {}; for (const [k, n] of Object.entries(took)) s.took[k] = (s.took[k] ?? 0) + n;
    s.gives = left; s.searched = !Object.keys(left).length; return took;
  }
  s.searched = true;
  for (const [k, n] of Object.entries(s.gives)) bag[k] = (bag[k] ?? 0) + n;
  return s.gives;
}
