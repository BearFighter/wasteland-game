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
export function search(place, id, bag) {
  const s = place.find((e) => e.id === id); need(s, 'no_such_thing', { id }); need(!s.searched, 'already_searched', { id });
  s.searched = true;
  for (const [k, n] of Object.entries(s.gives)) bag[k] = (bag[k] ?? 0) + n;
  return s.gives;
}
