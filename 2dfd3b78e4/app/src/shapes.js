// Triangles in metres for ground markings and for stand-ins where a picture does not exist yet.
const hex = (c, a = 1) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).concat(a);
export const rgb = (c) => hex(c).slice(0, 3);
export function area(poly, z, color, alpha = .35) { const c = hex(color, alpha); return poly.slice(2).map((_, i) => ({ p: [[...poly[0], z], [...poly[i + 1], z], [...poly[i + 2], z]], c })); }
export function line(a, b, z, width, color, alpha = .9, z2 = z) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / L) * width / 2, ny = ((b[0] - a[0]) / L) * width / 2, c = hex(color, alpha);
  const [p, q, r, s] = [[a[0] + nx, a[1] + ny, z], [b[0] + nx, b[1] + ny, z2], [b[0] - nx, b[1] - ny, z2], [a[0] - nx, a[1] - ny, z]];
  return [{ p: [p, q, r], c }, { p: [p, r, s], c }];
}
export const outline = (poly, z, width, color, alpha) => poly.flatMap((p, i) => line(p, poly[(i + 1) % poly.length], z, width, color, alpha));
export function ring(x, y, z, radius, width, color, alpha = .9) {
  const n = 28, c = hex(color, alpha), at = (k, r) => [x + Math.cos((k / n) * 2 * Math.PI) * r, y + Math.sin((k / n) * 2 * Math.PI) * r, z];
  return Array.from({ length: n }, (_, k) => [{ p: [at(k, radius), at(k + 1, radius), at(k + 1, radius + width)], c }, { p: [at(k, radius), at(k + 1, radius + width), at(k, radius + width)], c }]).flat();
}
export function box(poly, z0, z1, color, turn = 0) {          // lit from the art's own sun side, however the view is turned
  const tone = (k) => { const [r, g, b] = hex(color); return [r * k, g * k, b * k, 1]; }, out = area(poly, z1, color, 1).map((t) => ({ ...t, c: tone(1) }));
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, m = [(q[1] - p[1]) / L, -(q[0] - p[0]) / L], n = [m, [-m[1], m[0]], [-m[0], -m[1]], [m[1], -m[0]]][turn], k = .5 + .3 * Math.max(0, -n[0] * .47 - n[1] * .56), c = tone(k);
    out.push({ p: [[...p, z0], [...q, z0], [...q, z1]], c }, { p: [[...p, z0], [...q, z1], [...p, z1]], c }); });
  return out;
}
export function cells(list, size, color, alpha) {              // many small squares, joined into strips along x
  const rows = new Map(), out = [];
  for (const c of list) { const k = `${Math.round(c.y / size * 2)},${c.z}`; if (!rows.has(k)) rows.set(k, []); rows.get(k).push(c); }
  for (const r of rows.values()) { r.sort((a, b) => a.x - b.x); let s = r[0], e = r[0]; const put = () => out.push(...area([[s.x - size / 2, s.y - size / 2], [e.x + size / 2, s.y - size / 2], [e.x + size / 2, s.y + size / 2], [s.x - size / 2, s.y + size / 2]], s.z, color, alpha));
    for (const c of r.slice(1)) { if (c.x - e.x > size * 1.2) { put(); s = c; } e = c; } put(); }
  return out;
}
// A plain four-legged animal, facing `angle` (radians).
export function animal(x, y, z, t, angle, color) {
  const h = t.height, l = t.radius * 2.6, w = t.radius * .75, c = Math.cos(angle), s = Math.sin(angle), dark = '#3a322a';
  const part = (u0, v0, u1, v1, a, b, col) => box([[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]), z + a * h, z + b * h, col);
  return [...[[-.42, -.5], [-.42, .22], [.28, -.5], [.28, .22]].flatMap(([u, v]) => part(u * l, v * w, u * l + l * .11, v * w + w * .28, 0, .5, dark)),
    ...part(-l * .48, -w / 2, l * .42, w / 2, .42, .82, color), ...part(l * .38, -w * .38, l * .72, w * .38, .62, 1, color), ...part(-l * .72, -w * .1, -l * .46, w * .1, .6, .72, dark)];
}
// The outer edge of an area made of small squares, rounded off so it reads as a free shape.
export function rim(list, size, width, color, alpha) {
  const k = (v) => Math.round(v / size * 2), name = (x, y, z) => `${x},${y},${z}`, has = new Set(list.map((c) => name(k(c.x), k(c.y), c.z))), next = new Map(), out = [];
  for (const c of list) { const x = k(c.x), y = k(c.y);          // edges run anticlockwise, so they join end to end into loops
    for (const [dx, dy, a, b] of [[2, 0, [1, -1], [1, 1]], [0, 2, [1, 1], [-1, 1]], [-2, 0, [-1, 1], [-1, -1]], [0, -2, [-1, -1], [1, -1]]])
      if (!has.has(name(x + dx, y + dy, c.z))) { const from = name(x + a[0], y + a[1], c.z); if (!next.has(from)) next.set(from, []); next.get(from).push([x + b[0], y + b[1], c.z]); } }
  for (const [start, ends] of next) while (ends.length) {
    const loop = []; let at = ends.pop(), guard = 0;
    while (at && guard++ < 20000) { loop.push(at); const key = name(...at); if (key === start) break; at = next.get(key)?.pop(); }
    if (loop.length < 12) continue;
    const n = loop.length, r = 4, soft = loop.map((_, i) => { let x = 0, y = 0; for (let d = -r; d <= r; d++) { const p = loop[(i + d + n) % n]; x += p[0]; y += p[1]; } return [x / (2 * r + 1) * size / 2, y / (2 * r + 1) * size / 2]; });
    const few = soft.filter((_, i) => i % 2 === 0); few.forEach((p, i) => out.push(...line(p, few[(i + 1) % few.length], loop[0][2] + .01, width, color, alpha)));
  }
  return out;
}
