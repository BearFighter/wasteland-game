// Line of sight and cover from the real shapes on the map: rays run from the shooter's eyes to points on the target's body.
import { clipSegment, dist, lerp, pointInPoly } from './geometry.js';

function blocked(a, za, b, zb, walls, floors) {
  for (const f of floors) if (za > f.z !== zb > f.z && pointInPoly(lerp(a, b, (f.z - za) / (zb - za)), f.poly)) return true;   // any shape, broken edges included
  for (const w of walls) {
    if (Math.min(za, zb) >= w.z1 || Math.max(za, zb) <= w.z0) continue;
    const c = clipSegment(a, b, w.poly);
    if (!c) continue;
    const z = [za + (zb - za) * c[0], za + (zb - za) * c[1]];
    if (Math.min(...z) < w.z1 && Math.max(...z) > w.z0) return true;
  }
  return false;
}

const BODY = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((up) => [0, -0.7, 0.7].map((across) => [up, across]));   // evenly spread: share of height, share of radius sideways

// Returns { seen, hidden } where hidden is the share of the target's body the shooter cannot see, 0..1.
export function look(from, to, walls, floors = []) {
  const d = dist(from.pos, to.pos) || 1e-6;
  const side = { x: -(to.pos.y - from.pos.y) / d, y: (to.pos.x - from.pos.x) / d };
  const lo = { x: Math.min(from.pos.x, to.pos.x) - 1, y: Math.min(from.pos.y, to.pos.y) - 1 };
  const hi = { x: Math.max(from.pos.x, to.pos.x) + 1, y: Math.max(from.pos.y, to.pos.y) + 1 };
  const near = walls.filter((w) => w.poly.some(([x]) => x >= lo.x) && w.poly.some(([x]) => x <= hi.x) && w.poly.some(([, y]) => y >= lo.y) && w.poly.some(([, y]) => y <= hi.y));
  const eyes = (from.pos.z ?? 0) + from.height * 0.9, feet = to.pos.z ?? 0;
  let best = 0;
  for (const lean of [0, -0.8, 0.8]) {                         // a shooter leans to the side that sees most
    const eye = { x: from.pos.x + side.x * from.radius * lean, y: from.pos.y + side.y * from.radius * lean };
    if (lean && blocked(from.pos, eyes, eye, eyes, near, floors)) continue;
    let n = 0;
    for (const [up, across] of BODY) {
      const p = { x: to.pos.x + side.x * to.radius * across, y: to.pos.y + side.y * to.radius * across };
      if (!blocked(eye, eyes, p, feet + to.height * up, near, floors)) n++;
    }
    best = Math.max(best, n);
    if (best === BODY.length) break;
  }
  return { seen: best > 0, hidden: 1 - best / BODY.length };
}
