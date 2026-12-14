// What you carry, what your camp keeps, and other people's camps. The same chest opens on everyone's own store (decided 2026-12-14):
// whoever opens one, in any camp, sees and moves only their own things. Giving goes through the beacon of the camp you stand in.
import { need } from './errors.js';

const BAGS = ['materials', 'items'];
export const emptyBags = () => ({ materials: {}, items: {} });
export const isEmpty = (bags) => BAGS.every((b) => !Object.values(bags?.[b] ?? {}).some((n) => n > 0));
const all = (bags) => Object.fromEntries(BAGS.map((b) => [b, Object.fromEntries(Object.entries(bags?.[b] ?? {}).filter(([, n]) => n > 0))]));
function move(from, to, what) {                                // all of it or nothing
  const w = all(what); need(!isEmpty(w), 'nothing_chosen');
  for (const b of BAGS) for (const [k, n] of Object.entries(w[b])) need(Number.isInteger(n) && (from[b][k] ?? 0) >= n, 'not_that_many', { what: k });
  for (const b of BAGS) for (const [k, n] of Object.entries(w[b])) { if (!(from[b][k] -= n)) delete from[b][k]; if (to) to[b][k] = (to[b][k] ?? 0) + n; }
  return w;
}
const has = (camp, type) => camp.structures.some((e) => e.type === type);

// Coming home: everything you carry goes into your own store.
export const unpack = (game) => (isEmpty(game.pack) ? null : move(game.pack, game.settlement, game.pack));

// camp: whichever camp you are standing in, your own (game.settlement) or somebody else's.
export function putInChest(game, camp, what = game.pack) { need(has(camp, 'storage_chest'), 'no_chest_here'); return move(game.pack, game.settlement, what); }
export function takeFromChest(game, camp, what) { need(has(camp, 'storage_chest'), 'no_chest_here'); return move(game.settlement, game.pack, what); }

// Giving to somebody else's camp, from what you carry. The gift is handed to them once, whenever their game next hears of it.
export function donate(game, camp, what, from = game.party[0].name) {
  need(camp.owner, 'your_own_camp'); need(has(camp, 'radio_beacon'), 'no_beacon_here');
  return { id: `${game.trips}-${Math.random().toString(36).slice(2, 12)}`, to: camp.owner.id, from, ...move(game.pack, null, what) };
}
export function receive(game, gift) {
  game.gifts ??= []; need(!game.gifts.includes(gift.id), 'already_received');
  const w = all(gift), s = game.settlement;
  for (const b of BAGS) for (const [k, n] of Object.entries(w[b])) { need(Number.isInteger(n), 'not_that_many', { what: k }); s[b][k] = (s[b][k] ?? 0) + n; }
  game.gifts.push(gift.id); return { kind: 'gift', from: gift.from, ...w };
}

// What visitors get to see: the place and who lives there. Never what is in the store, the money, or where it really is.
export function campForVisitors(game, owner) {
  const s = structuredClone(game.settlement);
  return { owner, lot: s.lot, junk: s.junk, structures: s.structures.map(({ paid, ...e }) => e), buildings: s.buildings.map((b) => ({ ...b, pieces: b.pieces.map(({ paid, ...p }) => p) })), people: [...game.party, ...game.settlers].map(({ id, type, name }) => ({ id, type, name })) };
}
