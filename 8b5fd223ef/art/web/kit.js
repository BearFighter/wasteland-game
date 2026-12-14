// Which sprites a custom building needs, and where. Takes the same building data as game/src/building.js:
//   { x, y, turn, pieces: [{ type, x, y, storey, side | dir, broken }], look, trim } and game/data/kit.json. Returns [[sprite id, x, y, z], ...] for the scene list.
// broken: true (break a) or the letter of another break. look.made: 'brick' or 'plaster', otherwise wood. trim: roofs and fallen things, see game/src/ruin.js.
// has(id): whether a picture is there. What is missing is drawn with the nearest piece that is.
// Pictures exist for quarter turns only, so `turn` must be a multiple of 90.
const BEAMS = 0.16;                                              // an upper floor's origin is the underside of its beams
const STEP = { n: [0, 1], w: [-1, 0], s: [0, -1], e: [1, 0] }, ROUND = ['n', 'w', 's', 'e'];      // anticlockwise seen from above
const OUTSIDE = { s: '000', e: '090', n: '180', w: '270' }, CLIMBS = { n: '000', w: '090', s: '180', e: '270' };

const RISE = 1.25;                                              // a pitched roof climbs this much over one bay
export function kitSprites(b, kit, has = () => true) {
  const made = b.look?.made === 'brick' || b.look?.made === 'plaster' ? `${b.look.made}_` : '', whole = kit.storey - .3;
  const first = (...ids) => ids.find(has) ?? ids.at(-1);
  // how high a wall still stands at its two ends, seen from outside: [left, right]
  const ends = (p) => { const t = kit.pieces[p.type]; if (t.height) return [t.height, t.height]; if (!p.broken) return [up, up]; const r = kit.breaks?.[p.type]?.[p.broken]; return r ? [r[0], r.at(-1)].map((e, i) => Math.max(...r.filter((q) => Math.abs(q[i] - e[i]) < .02).map((q) => q[3]))) : [kit.broken.high, kit.broken.low]; };
  const quarter = (b.turn ?? 0) / 90;
  if (!Number.isInteger(quarter)) throw new Error(`No pictures for a building turned ${b.turn} degrees: only 0, 90, 180 and 270.`);
  const q = ((quarter % 4) + 4) % 4, { bay, storey: up } = kit, out = [];
  const spin = (x, y) => [[x, y], [-y, x], [-x, -y], [y, -x]][q], turned = (d) => ROUND[(ROUND.indexOf(d) + q) % 4];
  const put = (id, x, y, storey, drop = 0) => { const [u, v] = spin(x * bay, y * bay); out.push([id, +(b.x + u).toFixed(3), +(b.y + v).toFixed(3), +(storey * up - drop).toFixed(3)]); };
  const shape = (p) => kit.pieces[p.type].shape, floors = new Set(b.pieces.filter((p) => shape(p) === 'bay').map((p) => `${p.x},${p.y},${p.storey}`));
  const corners = new Map();
  for (const p of b.pieces) {
    if (shape(p) === 'bay') put(p.storey ? 'kit_floor_upper' : 'kit_floor_ground', p.x, p.y, p.storey, p.storey ? BEAMS : 0);
    else if (shape(p) === 'stairs') put(`kit_stairs_${CLIMBS[turned(p.dir)]}`, p.x, p.y, p.storey);
    else {
      const [dx, dy] = STEP[p.side], mine = floors.has(`${p.x},${p.y},${p.storey}`), other = floors.has(`${p.x + dx},${p.y + dy},${p.storey}`);
      let outside = turned(p.side);
      if (!mine && other) outside = ROUND[(ROUND.indexOf(outside) + 2) % 4];                       // placed from the far side
      if (mine && other && (outside === 's' || outside === 'e')) outside = outside === 's' ? 'n' : 'w';   // between two rooms: show the lining
      const yaw = OUTSIDE[outside], kind = !p.broken ? p.type : p.broken === true ? `${p.type}_broken` : `${p.type}_broken_${p.broken}`;
      put(first(`kit_${made}${kind}${made && p.broken === true ? '_a' : ''}_${yaw}`, `kit_${kind}_${yaw}`, ...(p.broken ? [`kit_${p.type}_broken_${yaw}`, `kit_half_wall_${yaw}`] : [`kit_${p.type}_${yaw}`])), p.x + dx / 2, p.y + dy / 2, p.storey);
      const spill = `litter_${made.slice(0, -1) || 'wood'}_${(p.x + p.y) % 2 ? 'a' : 'b'}_${yaw}`;                 // what fell outwards, on the ground only
      if (p.broken && !p.storey && p.type !== 'wall_doorway' && has(spill)) put(spill, p.x + dx / 2, p.y + dy / 2, 0);
      const tops = ends(p), left = p.side === 's' || p.side === 'e' ? -.5 : .5;
      for (const s of [-.5, .5]) {                                                                 // one post per corner, as high as the highest wall there
        const c = [p.x + dx / 2 + dy * s, p.y + dy / 2 + dx * s, p.storey], k = c.join();
        corners.set(k, { c, high: Math.max(corners.get(k)?.high ?? 0, tops[s === left ? 0 : 1]) });
      }
    }
  }
  for (const { c, high } of corners.values()) {
    const full = high > whole || corners.has([c[0], c[1], c[2] + 1].join()), name = full ? 'post' : Math.abs(high - kit.pieces.half_wall.height) < .01 ? 'post_half' : high > 1.5 ? 'post_broken_a' : 'post_broken_b';
    put(first(`kit_${made}${name}`, `kit_${name}`, name === 'post_half' ? 'kit_post_half' : 'kit_post'), ...c);
  }
  for (const [name, x, y, storey, yaw, rise] of b.trim ?? []) {
    const slab = name.startsWith('slab_') && storey ? BEAMS : 0, id = `${name}_${String((yaw + q * 90) % (name.endsWith('_ridge') || name.startsWith('heap_') ? 180 : 360)).padStart(3, '0')}`;
    if (has(id)) put(id, x, y, storey, slab - (rise ? RISE : 0));
  }
  return out;
}
