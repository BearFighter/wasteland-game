// Flat shapes on the ground, in metres. A wall is { poly: [[x, y], ...] convex, z0, z1 }, the same form the art pipeline writes.
export const dist = (a, b) => { const x = a.x - b.x, y = a.y - b.y; return Math.sqrt(x * x + y * y); };
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function rectPoly(x, y, w, d, deg = 0) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
}

export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointPolyDist(p, poly) {                       // 0 when inside
  if (pointInPoly(p, poly)) return 0;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], dx = poly[i][0] - ax, dy = poly[i][1] - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(p.x - ax - t * dx, p.y - ay - t * dy));
  }
  return best;
}

// Where the line a-b is inside a convex polygon, as [enter, leave] in 0..1, or null.
export function clipSegment(a, b, poly) {
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) area += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  const way = area >= 0 ? 1 : -1;
  let t0 = 0, t1 = 1;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ex = poly[i][0] - poly[j][0], ey = poly[i][1] - poly[j][1];
    const from = way * (ex * (a.y - poly[j][1]) - ey * (a.x - poly[j][0]));   // >= 0 means inside this edge
    const step = way * (ex * (b.y - a.y) - ey * (b.x - a.x));
    if (Math.abs(step) < 1e-12) { if (from < 0) return null; continue; }
    const t = -from / step;
    if (step > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 >= t1) return null;
  }
  return [t0, t1];
}

export function polysOverlap(A, B, gap = 0) {                  // separating axis test for convex shapes
  for (const [P, Q] of [[A, B], [B, A]]) {
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const nx = P[i][1] - P[j][1], ny = P[j][0] - P[i][0], len = Math.hypot(nx, ny);
      if (!len) continue;
      const span = (S) => S.reduce(([lo, hi], [x, y]) => { const d = (x * nx + y * ny) / len; return [Math.min(lo, d), Math.max(hi, d)]; }, [Infinity, -Infinity]);
      const [a0, a1] = span(P), [b0, b1] = span(Q);
      if (a1 + gap <= b0 + 1e-9 || b1 + gap <= a0 + 1e-9) return false;
    }
  }
  return true;
}
