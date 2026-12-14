// Free movement around obstacles. A fine hidden mesh finds the way; paths are then straight lines at any angle (Theta*),
// so nothing on the screen or in the rules is on a grid.
import { dist, lerp, pointPolyDist } from './geometry.js';

export const CELL = 0.2;
export const GROUND_STEP = 0.6;                                // a floor this low counts as the ground: a doorstep or a porch
const BODY_TOP = 1.7, STEP_UP = 0.3;                           // walls above the head or low enough to step over do not stop anyone

// A map is { width, height, walls, floors: [{ poly, z }], links: [{ a, b }] }. The ground is z = 0 everywhere. Floors are the upper
// storeys a body can stand on. Links are stairs and ladders: a and b are points { x, y, z } at the bottom and the top.
export const sameStorey = (a, b) => Math.abs((a.z ?? 0) - (b.z ?? 0)) < 0.5;

export class Ground {
  constructor(map) {
    this.map = map;
    this.w = Math.ceil(map.width / CELL);
    this.h = Math.ceil(map.height / CELL);
    this.size = this.w * this.h;
    this.levels = [0, ...new Set((map.floors ?? []).map((f) => f.z).filter((z) => z > GROUND_STEP))].sort((a, b) => a - b);
    this.solid = this.levels.map((z) => map.walls.filter((w) => w.z0 < z + BODY_TOP && w.z1 > z + STEP_UP));
    this.byRadius = new Map();
  }
  level(p) { const z = p.z ?? 0; return this.levels.findIndex((l) => Math.abs(l - z) < 0.5); }
  centre(i) { const c = i % this.size; return { x: ((c % this.w) + 0.5) * CELL, y: (Math.floor(c / this.w) + 0.5) * CELL, z: this.levels[Math.floor(i / this.size)] }; }
  index(p) {
    const x = Math.floor(p.x / CELL), y = Math.floor(p.y / CELL), l = this.level(p);
    return l < 0 || x < 0 || y < 0 || x >= this.w || y >= this.h ? -1 : l * this.size + y * this.w + x;
  }
  box(poly, grow) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    return [Math.max(0, Math.floor((Math.min(...xs) - grow) / CELL)), Math.min(this.w - 1, Math.floor((Math.max(...xs) + grow) / CELL)),
      Math.max(0, Math.floor((Math.min(...ys) - grow) / CELL)), Math.min(this.h - 1, Math.floor((Math.max(...ys) + grow) / CELL))];
  }
  mesh(radius) {                                               // 1 = a body this wide cannot stand here
    if (this.byRadius.has(radius)) return this.byRadius.get(radius);
    const m = new Uint8Array(this.size * this.levels.length), { width, height } = this.map;
    this.levels.forEach((z, l) => {
      const base = l * this.size;
      if (l) {
        m.fill(1, base, base + this.size);
        for (const f of this.map.floors) if (Math.abs(f.z - z) < 0.5) {
          const [x0, x1, y0, y1] = this.box(f.poly, 0);
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = base + y * this.w + x; if (pointPolyDist(this.centre(i), f.poly) === 0) m[i] = 0; }
        }
      }
      for (let i = base; i < base + this.size; i++) {
        const c = this.centre(i);
        if (c.x < radius || c.y < radius || c.x > width - radius || c.y > height - radius) m[i] = 1;
      }
      for (const { poly } of this.solid[l]) {
        const [x0, x1, y0, y1] = this.box(poly, radius);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const i = base + y * this.w + x;
          if (!m[i] && pointPolyDist(this.centre(i), poly) < radius) m[i] = 1;
        }
      }
    });
    this.byRadius.set(radius, m);
    return m;
  }

  // Everywhere `unit` can get to. `until` is a place: the search stops once it knows the way there and a little beyond. foes block the way; friends can be passed but not stood on.
  reach(unit, { foes = [], friends = [], limit = Infinity, until = null } = {}) {
    const mesh = this.mesh(unit.radius), { w, h, size } = this, total = mesh.length, start = { z: 0, ...unit.pos };
    const touching = new Set(foes.filter((f) => sameStorey(f.pos, start) && dist(f.pos, start) < f.radius + unit.radius + 0.06));
    const block = foes.map((f) => ({ x: f.pos.x, y: f.pos.y, l: this.level(f.pos), r2: (f.radius + unit.radius - 0.005) ** 2, out: touching.has(f) ? (dist(f.pos, start) - 0.005) ** 2 : Infinity }));
    const free = (x, y, l) => {                                // the innermost check, kept to plain numbers for speed
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      if (cx < 0 || cy < 0 || cx >= w || cy >= h || mesh[l * size + cy * w + cx]) return false;
      for (const f of block) if (f.l === l) { const dx = f.x - x, dy = f.y - y, d2 = dx * dx + dy * dy; if (d2 < f.r2 && d2 < f.out) return false; }
      return true;
    };
    const clearAt = (p) => { const l = this.level(p); return l >= 0 && free(p.x, p.y, l); };
    const clearLine = (a, b) => {
      if (!sameStorey(a, b)) return false;
      const l = this.level(a), n = Math.ceil(dist(a, b) / (CELL / 2)), dx = (b.x - a.x) / n, dy = (b.y - a.y) / n;
      if (l < 0) return false;
      for (let k = n; k >= 1; k--) if (!free(a.x + dx * k, a.y + dy * k, l)) return false;
      return true;
    };
    const stairs = new Map();
    for (const { a, b } of this.map.links ?? []) for (const [p, q] of [[a, b], [b, a]]) {
      const i = this.index(p), j = this.index(q);
      if (i < 0 || j < 0 || mesh[i] || mesh[j]) continue;
      stairs.set(i, [...(stairs.get(i) ?? []), { j, length: Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) }]);
    }
    const cost = new Float64Array(total).fill(Infinity), from = new Int32Array(total).fill(-2);   // from: -1 = straight from the start
    const heap = [], at = (i) => (i === -1 ? start : this.centre(i));
    const push = (i) => { let k = heap.push([cost[i], i]) - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[c], heap[k]] = [heap[k], heap[c]]; k = c; } }
      return top;
    };
    const around = (p, n) => {
      const l = this.level(p), px = Math.floor(p.x / CELL), py = Math.floor(p.y / CELL), out = [];
      for (let y = py - n; y <= py + n; y++) for (let x = px - n; x <= px + n; x++) if (l >= 0 && x >= 0 && y >= 0 && x < w && y < h) out.push(l * size + y * w + x);
      return out;
    };
    const seeds = new Set();
    for (const i of around(start, 2)) { const c = this.centre(i); if (clearAt(c) && clearLine(start, c)) { cost[i] = dist(start, c); from[i] = -1; seeds.add(i); push(i); } }
    const done = new Uint8Array(total), climbed = new Uint8Array(total), reached = [];   // climbed: got here by stairs, not in a straight line
    const aim = until && { ...until, l: this.level(until) };
    let enough = limit;
    while (heap.length) {
      const [c, i] = pop();
      if (c > enough) break;
      if (done[i] || c > cost[i] + 1e-9) continue;
      const base = Math.floor(i / size) * size, x = (i - base) % w, y = (i - base - x) / w, here = this.centre(i);
      if (!climbed[i] && !seeds.has(i) && !clearLine(at(from[i]), here)) {   // the guess was wrong: use the best neighbour already reached
        cost[i] = Infinity;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, j = base + ny * w + nx;
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h || !done[j]) continue;
          const via = cost[j] + CELL * Math.hypot(dx, dy);
          if (via < cost[i] && clearLine(this.centre(j), here)) { cost[i] = via; from[i] = j; }
        }
        if (cost[i] < Infinity) push(i);
        if (cost[i] > c + 1e-9) continue;
      }
      if (c > limit) continue;
      done[i] = 1; reached.push(i);
      if (aim && enough === limit && Math.floor(i / size) === aim.l && dist(here, aim) < 1) enough = Math.min(limit, c + 2.5);
      const parent = climbed[i] ? i : from[i], start0 = at(parent), g = parent === -1 ? 0 : cost[parent];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = base + ny * w + nx;
        if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h || done[j] || mesh[j]) continue;
        const L = g + Math.hypot(start0.x - (nx + 0.5) * CELL, start0.y - (ny + 0.5) * CELL);
        if (L < cost[j] - 1e-9 && free((nx + 0.5) * CELL, (ny + 0.5) * CELL, base / size)) { cost[j] = L; from[j] = parent; climbed[j] = 0; push(j); }
      }
      for (const s of stairs.get(i) ?? []) if (cost[i] + s.length < cost[s.j] - 1e-9 && clearAt(this.centre(s.j))) { cost[s.j] = cost[i] + s.length; from[s.j] = i; climbed[s.j] = 1; push(s.j); }
    }
    const standable = (p) => clearAt(p) && friends.every((f) => !sameStorey(f.pos, p) || dist(f.pos, p) >= f.radius + unit.radius - 0.005);
    // Shortest way to an exact point: { length, path } or null.
    const to = (goal) => {
      const p = { z: 0, ...goal };
      if (!clearAt(p)) return null;
      if (clearLine(start, p)) return dist(start, p) <= limit + 1e-6 ? { length: dist(start, p), path: [{ ...start }, p] } : null;
      let best = null;
      for (const i of around(p, 2)) {
        if (cost[i] === Infinity) continue;
        for (const k of [from[i], i]) {
          const L = (k === -1 ? 0 : cost[k]) + dist(at(k), p);
          if ((!best || L < best.length - 1e-9) && clearLine(at(k), p)) best = { length: L, k };
        }
      }
      if (!best || best.length > limit + 1e-6) return null;
      const path = [p];
      for (let k = best.k; k !== -1; k = from[k]) path.unshift(this.centre(k));
      path.unshift({ ...start });
      return { length: best.length, path };
    };
    return { to, standable, spots: () => reached.map((i) => ({ ...this.centre(i), cost: cost[i] })) };
  }
}

export function walk(path, length) {                           // the part of a path up to a length. Nobody stops halfway up the stairs.
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], stairs = !sameStorey(a, b), d = stairs ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : dist(a, b);
    if (d >= length) { if (!stairs) out.push({ ...lerp(a, b, d ? length / d : 0), z: a.z ?? 0 }); return out; }
    length -= d; out.push(b);
  }
  return out;
}
