// Which sprites a custom building needs, and where. Takes the same building data as game/src/building.js:
//   { x, y, turn, pieces: [{ type, x, y, storey, side | dir }] } and game/data/kit.json. Returns [[sprite id, x, y, z], ...] for the scene list.
// Pictures exist for quarter turns only, so `turn` must be a multiple of 90.
const BEAMS = 0.16;                                              // an upper floor's origin is the underside of its beams
const STEP = { n: [0, 1], w: [-1, 0], s: [0, -1], e: [1, 0] }, ROUND = ['n', 'w', 's', 'e'];      // anticlockwise seen from above
const OUTSIDE = { s: '000', e: '090', n: '180', w: '270' }, CLIMBS = { n: '000', w: '090', s: '180', e: '270' };

export function kitSprites(b, kit) {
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
      put(`kit_${p.type}_${OUTSIDE[outside]}`, p.x + dx / 2, p.y + dy / 2, p.storey);
      for (const s of [-.5, .5]) {                                                                 // one post per corner, as high as the highest wall there
        const c = [p.x + dx / 2 + dy * s, p.y + dy / 2 + dx * s, p.storey], k = c.join();
        corners.set(k, { c, high: corners.get(k)?.high || !kit.pieces[p.type].height });
      }
    }
  }
  for (const { c, high } of corners.values()) put(high ? 'kit_post' : 'kit_post_half', ...c);
  return out;
}
