// The quick way to loot a place: flip its icon like a coin (decided 2026-12-14). Heads gives 25 to 30 % of what stopping to search
// it would give, tails 15 to 20 %. On foot you swipe the icon; on the bike it happens by itself, without a word, as you pass.
// The full amount is what the game itself would put there (game/src/loot.js), so a flip is always a share of the real thing.
import { encounterAt, metres } from '../../game/src/life.js';
import { fillPlace } from '../../game/src/loot.js';
import { Rng } from '../../game/src/rng.js';

export function fullLoot(data, game, spot, random = Math.random) {
  const place = data.encounters[encounterAt(data, game, spot).id].place; if (!place) return {};
  return fillPlace(data, new Rng(Math.floor(random() * 4294967296)), place).reduce((t, s) => { for (const [k, n] of Object.entries(s.gives)) t[k] = (t[k] ?? 0) + n; return t; }, {});
}
// Whole pieces only. The total stays inside the range where a whole number fits, and is dealt out in the same mix as the full loot.
export function flip(rules, full, random = Math.random) {
  const heads = random() < .5, [lo, hi] = heads ? rules.heads : rules.tails, all = Object.values(full).reduce((s, n) => s + n, 0), least = Math.ceil(all * lo - 1e-9), most = Math.floor(all * hi + 1e-9);
  const want = least <= most ? least + Math.floor(random() * (most - least + 1)) : Math.round(all * (lo + hi) / 2);
  const parts = Object.entries(full).map(([k, n]) => ({ k, n: Math.floor(n * want / all), rest: (n * want / all) % 1 })); let left = want - parts.reduce((s, p) => s + p.n, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest)) if (left-- > 0) p.n++;
  return { heads, got: Object.fromEntries(parts.filter((p) => p.n).map((p) => [p.k, p.n])) };
}
// The same place can be flipped again after an hour of real time (decided 2026-12-14): `againMinutes` in town.json.
export const waitLeft = (rules, flips, spot, now = Date.now()) => { const at = flips?.[keyOf(spot)]; return at === undefined ? 0 : Math.min(rules.againMinutes, Math.max(0, Math.ceil(rules.againMinutes - (now - at) / 60000))); };   // in minutes
export const canFlip = (rules, flips, spot, now = Date.now()) => waitLeft(rules, flips, spot, now) === 0;
export const keyOf = (spot) => spot.id.split(':').at(-1);      // a place on a built-in trip keeps its own id, whichever trip it is on
// Everything to flip around here. The same place can be on the map twice, from the scan and from a built-in trip; it counts once.
export function around(spots, me, reach) {
  const out = []; for (const s of spots) if (metres(me, s) <= reach && !out.some((o) => o.id === s.id || (o.name === s.name && metres(o, s) < 200))) out.push(s);
  return out;
}
