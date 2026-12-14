// Turns map data, or a scene from the art pipeline, into the { walls, floors, links } form battles use.
import { rectPoly } from './geometry.js';
import { buildingShapes } from './building.js';

export function buildMap(data, name) {
  const t = data.maps[name], m = { width: t.width, height: t.height, walls: [], floors: [], links: [] };
  for (const w of t.walls ?? []) m.walls.push({ poly: rectPoly(...w.at, ...w.size, w.turn), z0: w.bottom ?? 0, z1: w.top });
  for (const b of t.buildings ?? []) { const g = buildingShapes(b, data.kit); m.walls.push(...g.walls); m.floors.push(...g.floors); m.links.push(...g.links); }
  return m;
}

// manifest.json and scene.json as the art pipeline writes them. Art buildings have no stairs recorded yet, so `links` is empty.
export function mapFromArt(manifest, scene, { x0, y0, x1, y1 }) {
  const m = { width: x1 - x0, height: y1 - y0, walls: [], floors: [], links: [] };
  for (const [id, x, y] of scene.objects) {
    const s = manifest.sprites[id];
    if (!s || s.kind !== 'object' || s.height_m < 0.3) continue;
    const move = (poly) => poly.map(([u, v]) => [u + x - x0, v + y - y0]), [a, b, c, d] = s.footprint_m;
    if (s.plan) {
      for (const w of s.plan.walls ?? []) m.walls.push({ poly: move(w.poly), z0: w.z0, z1: w.z1 });
      for (const f of s.plan.floors ?? []) m.floors.push({ poly: move(f.poly), z: f.z });
    } else m.walls.push({ poly: move([[a, b], [c, b], [c, d], [a, d]]), z0: 0, z1: s.height_m });
  }
  return m;
}
