// Wrecks a whole building: which panels are broken and how, what is left of the roof, what lies on the floor, and its colours.
// How far it goes is set in game/data/places.json under "ruin" (a draft, level design is the designer's). Same seed, same ruin.
import { bayKey, breakKinds, edgeKey } from './building.js';

const STEP = { n: [0, 1], e: [1, 0], s: [0, -1], w: [-1, 0] };
const KEEPS_ITS_TOP = { wall: ['c'], wall_window: ['b'], wall_doorway: [] };      // breaks that still carry a roof or a floor
const weighted = (rng, w) => { const all = Object.entries(w).filter(([, n]) => n > 0); let k = rng.next() * all.reduce((s, [, n]) => s + n, 0); return all.find(([, n]) => (k -= n) < 0)?.[0] ?? all[0][0]; };

// One colour of each kind. The names are those in palettes.json.
export const pickLook = (data, rng) => ({ made: weighted(rng, data.places.ruin.made), cover: rng.pick(['shingle', 'tin']), ...Object.fromEntries(['brick', 'wood', 'plaster', 'paint', 'roof'].map((k) => [k, rng.pick(Object.keys(data.palettes[k]))])) });

// pieces: a whole building. roof: { storey, x: [from, to], y: row } - two rows of bays with the ridge between them, see places.json.
// -> { pieces, trim, look }. trim: pictures without rules of their own, and things that fell down: [name, x, y, storey, yaw, up]
export function ruined(data, pieces, roof, rng) {
  const D = data.places.ruin, kit = data.kit, look = pickLook(data, rng), trim = [], gone = {}, carries = new Set();
  const floors = new Set(pieces.filter((p) => p.type === 'floor').map((p) => bayKey(p.x, p.y, p.storey))), walls = new Map(pieces.filter((p) => p.side).map((p) => [edgeKey(p.x, p.y, p.storey, p.side), p]));
  for (const k of walls.keys()) { const [x, y, s, side] = k.split(','); if (walls.has([x, y, s - 1, side].join())) carries.add([x, y, s - 1, side].join()); }
  if (roof) {
    const name = `roof_${look.cover}`, z = roof.storey, columns = [];
    for (let x = roof.x[0]; x <= roof.x[1]; x++) columns.push([0, 1].map((r) => (gone[`${x},${r}`] = weighted(rng, D.roof))));
    columns.forEach((c, i) => {
      const x = roof.x[0] + i;
      c.forEach((k, r) => {
        const y = roof.y + r, yaw = r ? 180 : 0;
        if (k !== 'gone') trim.push([k === 'rafters' ? 'roof_rafters' : k === 'whole' ? name : `${name}_broken_${k}`, x, y, z, yaw]);
        else if (z === 1 && floors.has(bayKey(x, y, 0)) && rng.next() < D.fallen) trim.push([rng.next() < 0.5 ? `${name}_fallen_flat` : 'heap_wood', x, y, 0, rng.pick([0, 90])]);
        if (k !== 'gone') for (const side of 'nesw') carries.add(edgeKey(x, y, z - 1, side));
      });
      if (c.every((k) => ['whole', 'a', 's'].includes(k))) trim.push([`${name}_ridge`, x, roof.y + 0.5, z, 0, 1]);
    });
    for (const [x, side, yaw] of [[roof.x[0], 'w', 270], [roof.x[1], 'e', 90]]) for (const r of [0, 1]) {
      if (!walls.has(edgeKey(x, roof.y + r, z - 1, side))) continue;       // no wall under it to stand on
      const up = (side === 'e') === (r === 0) ? 'up' : 'down', whole = gone[`${x},${r}`] !== 'gone';
      if (!whole && rng.next() < D.fallen) continue;                        // it went down with the roof
      trim.push([`gable_${look.made}_${up}${whole ? '' : '_broken'}`, x + (side === 'e' ? 0.5 : -0.5), roof.y + r, z, yaw]);
      carries.add(edgeKey(x, roof.y + r, z - 1, side));
    }
  }
  const out = pieces.map((p) => {
    if (!p.side || p.type === 'half_wall' || rng.next() > (p.storey ? D.upstairs : D.panels)) return { ...p };
    const ways = carries.has(edgeKey(p.x, p.y, p.storey, p.side)) ? KEEPS_ITS_TOP[p.type] ?? [] : breakKinds(kit, p.type);
    return ways.length ? { ...p, broken: rng.pick(ways) } : { ...p };
  });
  return { pieces: out, trim, look };
}
