// Loot on the town map: it turns up as the player covers ground. On foot it is tapped; on the bike it is picked up in passing.
// How often it turns up and what it is are not decided yet: while `rules.everyMetres` or `rules.kinds` is empty, nothing appears.
import { metres } from '../../game/src/life.js';

const RAD = Math.PI / 180;
export const offset = (p, east, north) => ({ lat: p.lat + north / 110540, lon: p.lon + east / (111320 * Math.cos(p.lat * RAD)) });

export function lootField(rules, junk, random = Math.random) {
  const out = [], kinds = rules.kinds ?? [], live = Boolean(rules.everyMetres && kinds.length);
  let since = 0, n = 0;
  const take = (l) => { out.splice(out.indexOf(l), 1); return l; };
  return {
    list: out, live,
    moved(me, d) {                                             // d metres covered since the last fix -> what has just turned up
      if (!live || !(d > 0)) return [];
      since += d; const fresh = [];
      while (since >= rules.everyMetres) {
        since -= rules.everyMetres;
        const a = random() * 2 * Math.PI, r = rules.spreadMetres * (.35 + .65 * random()), type = kinds[Math.floor(random() * kinds.length)];
        fresh.push({ id: `l${++n}`, type, ...offset(me, Math.cos(a) * r, Math.sin(a) * r), gives: { ...junk[type].yields } });
      }
      out.push(...fresh);
      for (const l of [...out]) if (metres(me, l) > rules.forgetMetres) take(l);
      return fresh;
    },
    pass(me, speed) { return live && speed >= rules.movingMetresPerSecond ? out.filter((l) => metres(me, l) <= rules.blockMetres).map(take) : []; },   // bike
    pick(me, id) { const l = out.find((x) => x.id === id); return l && metres(me, l) <= rules.reachMetres ? take(l) : null; },                           // on foot
  };
}
export const tally = (list) => list.reduce((t, l) => { for (const [k, v] of Object.entries(l.gives)) t[k] = (t[k] ?? 0) + v; return t; }, {});
export const bank = (bag, got) => { for (const [k, v] of Object.entries(got)) bag[k] = (bag[k] ?? 0) + v; };
