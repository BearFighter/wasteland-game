// Custom buildings made piece by piece. Pieces snap to a building's own frame of square bays; the building itself can stand anywhere at any angle.
//   bay piece:  { type, x, y, storey, dir? }         floor, stairs. dir is the way the stairs climb
//   edge piece: { type, x, y, storey, side }          walls. side: n | e | s | w of that bay
// One function, problems(), decides what may stand. Adding and removing both ask it, so the two can never disagree.
const STEP = { n: [0, 1], e: [1, 0], s: [0, -1], w: [-1, 0] }, BACK = { n: 's', e: 'w', s: 'n', w: 'e' };
export const bayKey = (x, y, storey) => `${x},${y},${storey}`;
export function edgeKey(x, y, storey, side) {                  // the same wall seen from either bay has one key
  if (side === 's') return edgeKey(x, y - 1, storey, 'n');
  if (side === 'w') return edgeKey(x - 1, y, storey, 'e');
  return `${x},${y},${storey},${side}`;
}

// Short form used in the data files: "type x y storey [side or climb] [broken or broken:letter]". Without a letter it is break a, see `broken` and `breaks` in kit.json.
const hurt = (words) => { const w = words.find((e) => /^broken(:|$)/.test(e)); return w && (w.slice(7) || true); };
export const breakKinds = (kit, type) => (kit.pieces[type]?.shape === 'edge' && type !== 'half_wall' ? [true, ...Object.keys(kit.breaks?.[type] ?? {})] : []);      // every way this piece can be broken
export function readPieces(rows, kit) {
  return rows.map((r) => {
    const [type, x, y, storey, ...rest] = r.split(' '), shape = kit.pieces[type]?.shape;
    return { type, x: +x, y: +y, storey: +storey, ...(shape === 'edge' ? { side: rest[0] } : shape === 'stairs' ? { dir: rest[0] } : {}), ...(hurt(rest) ? { broken: hurt(rest) } : {}) };
  });
}

export function problems(pieces, kit) {
  const floors = new Map(), stairs = new Map(), edges = new Map(), bad = [];
  for (const p of pieces) {
    const t = kit.pieces[p.type];
    if (!t || !Number.isInteger(p.x) || !Number.isInteger(p.y) || !Number.isInteger(p.storey) || p.storey < 0 || p.storey >= kit.storeys) { bad.push({ code: 'bad_piece', piece: p }); continue; }
    const [map, key] = t.shape === 'edge' ? [edges, edgeKey(p.x, p.y, p.storey, p.side)] : [t.shape === 'stairs' ? stairs : floors, bayKey(p.x, p.y, p.storey)];
    if ((p.broken && (t.shape !== 'edge' || (p.broken !== true && !kit.breaks?.[p.type]?.[p.broken]))) || (t.shape === 'edge' && !STEP[p.side]) || (t.shape === 'stairs' && !STEP[p.dir])) { bad.push({ code: 'bad_piece', piece: p }); continue; }
    if (map.has(key)) bad.push({ code: 'spot_taken', piece: p });
    map.set(key, p);
  }
  const floorAt = (x, y, s) => floors.has(bayKey(x, y, s));
  const held = new Set();                                      // upper floors held by a wall or stairs below, plus overhangs one bay out
  for (const f of floors.values()) {
    if (!f.storey) continue;
    const walls = Object.keys(STEP).some((d) => edges.has(edgeKey(f.x, f.y, f.storey - 1, d)));
    const landing = Object.entries(STEP).some(([d, [dx, dy]]) => stairs.get(bayKey(f.x - dx, f.y - dy, f.storey - 1))?.dir === d);
    if (walls || landing) held.add(bayKey(f.x, f.y, f.storey));
  }
  for (const f of floors.values()) {
    if (f.storey && !held.has(bayKey(f.x, f.y, f.storey)) && !Object.values(STEP).some(([dx, dy]) => held.has(bayKey(f.x + dx, f.y + dy, f.storey)))) bad.push({ code: 'nothing_holds_it_up', piece: f });
    if (stairs.has(bayKey(f.x, f.y, f.storey - 1))) bad.push({ code: 'blocks_the_stairs', piece: f });
  }
  for (const e of edges.values()) { const [dx, dy] = STEP[e.side]; if (!floorAt(e.x, e.y, e.storey) && !floorAt(e.x + dx, e.y + dy, e.storey)) bad.push({ code: 'needs_a_floor', piece: e }); }
  for (const s of stairs.values()) if (!floorAt(s.x, s.y, s.storey)) bad.push({ code: 'needs_a_floor', piece: s });
  const ground = [...floors.values()].filter((f) => !f.storey);   // one connected building, not two that share a name
  if (ground.length) {
    const seen = new Set([bayKey(ground[0].x, ground[0].y, 0)]), todo = [ground[0]];
    while (todo.length) { const c = todo.pop(); for (const [dx, dy] of Object.values(STEP)) { const k = bayKey(c.x + dx, c.y + dy, 0); if (floors.has(k) && !seen.has(k)) { seen.add(k); todo.push(floors.get(k)); } } }
    if (seen.size !== ground.length) bad.push({ code: 'not_joined_up', piece: ground.find((f) => !seen.has(bayKey(f.x, f.y, 0))) });
  } else if (pieces.length) bad.push({ code: 'needs_a_floor', piece: pieces[0] });
  return bad;
}

// Turns a building into the walls, floors and stairs a battle uses.
export function buildingShapes(b, kit) {
  const { bay, storey: up, thick } = kit, r = ((b.turn ?? 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const put = (x, y) => [b.x + x * c - y * s, b.y + x * s + y * c], rect = (x0, y0, x1, y1) => [put(x0, y0), put(x1, y0), put(x1, y1), put(x0, y1)];
  const out = { walls: [], floors: [], links: [], ground: [] }, has = new Set(b.pieces.filter((p) => kit.pieces[p.type].shape === 'bay').map((p) => bayKey(p.x, p.y, p.storey)));
  for (const p of b.pieces) {
    const t = kit.pieces[p.type], x = p.x * bay, y = p.y * bay, z = p.storey * up;
    if (t.shape === 'bay') {
      const poly = rect(x - bay / 2, y - bay / 2, x + bay / 2, y + bay / 2);
      out.floors.push({ poly, z });
      if (!p.storey) out.ground.push(poly);
    } else if (t.shape === 'stairs') {
      const [dx, dy] = STEP[p.dir], half = bay / 2 - 0.2, at = (k, zz) => { const [px, py] = put(x + dx * k, y + dy * k); return { x: px, y: py, z: zz }; };
      for (let k = 0; k < 4; k++) {                            // four blocks, each higher than the last
        const a = -half + (k * half) / 2, e = a + half / 2;
        out.walls.push({ poly: dx ? rect(x + Math.min(a * dx, e * dx), y - half, x + Math.max(a * dx, e * dx), y + half) : rect(x - half, y + Math.min(a * dy, e * dy), x + half, y + Math.max(a * dy, e * dy)), z0: z, z1: z + ((k + 1) * up) / 4 - 0.05 });
      }
      if (has.has(bayKey(p.x + dx, p.y + dy, p.storey + 1))) out.links.push({ a: at(-bay / 2 - 0.5, z), b: at(bay / 2 + 0.5, z + up) });
    } else {
      const [dx, dy] = STEP[p.side], along = (u0, u1, z0, z1) => {
        const mx = x + (dx * bay) / 2, my = y + (dy * bay) / 2, h = thick / 2;
        out.walls.push({ poly: dx ? rect(mx - h, my + u0, mx + h, my + u1) : rect(mx + u0, my - h, mx + u1, my + h), z0: z + z0, z1: z + z1 });
      };
      const H = t.height ?? up, o = t.opening;
      const rows = p.broken && kit.breaks?.[p.type]?.[p.broken];
      if (rows) {                                              // any other break: where it still stands, from outside, left to right
        const left = p.side === 's' || p.side === 'e' ? 1 : -1;
        for (const [u, v, z0, z1] of rows) along(Math.min(u * left, v * left), Math.max(u * left, v * left), z0, z1);
      } else if (p.broken) {                                          // the left part, seen from outside, still stands; the rest is broken down low
        const { standing, high, low } = kit.broken, left = p.side === 's' || p.side === 'e' ? 1 : -1;
        for (const [a, e, h] of [[-bay / 2, -bay / 2 + standing, high], [-bay / 2 + standing, bay / 2, low]]) {
          const bits = p.type === 'wall_doorway' && o ? [[a, Math.min(e, -o.width / 2)], [Math.max(a, o.width / 2), e]] : [[a, e]];   // a doorway stays open
          for (const [u, v] of bits) if (v - u > 0.01) along(Math.min(u * left, v * left), Math.max(u * left, v * left), 0, Math.min(h, H));
        }
      } else if (!o) along(-bay / 2, bay / 2, 0, H);
      else {
        along(-bay / 2, -o.width / 2, 0, H); along(o.width / 2, bay / 2, 0, H);
        if (o.from > 0) along(-o.width / 2, o.width / 2, 0, o.from);
        if (o.to < H) along(-o.width / 2, o.width / 2, o.to, H);
      }
    }
  }
  for (const [name, x, y, storey, yaw] of b.trim ?? []) for (const [x0, y0, x1, y1, h] of kit.fallen?.[name] ?? []) {      // things that came down into a room: solid, see ruin.js
    const t = (yaw * Math.PI) / 180, C = Math.round(Math.cos(t)), S = Math.round(Math.sin(t)), p = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([u, v]) => put(x * bay + u * C - v * S, y * bay + u * S + v * C));
    out.walls.push({ poly: p, z0: storey * up, z1: storey * up + h });
  }
  return out;
}
export const opposite = BACK;
