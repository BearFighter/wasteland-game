// Makes a new fight map from a seed: ground, props, houses you can enter, and starting spots that can always reach each other.
import { buildingShapes, readPieces } from './building.js';
import { pointPolyDist, polysOverlap, rectPoly } from './geometry.js';
import { Ground } from './paths.js';
import { Rng } from './rng.js';

export const housePieces = (data, name) => readPieces(data.places.houses[name].rows, data.kit);

const EDGE = 28;                                               // metres of ground drawn beyond the map
// The ground pictures for any lot, with a margin so the edge of the world is off screen.
export function groundTiles(rng, W, H, { road = null, weeds = 5, ground = 'dirt' } = {}) {
  const G = [], two = () => rng.pick(['a', 'b']);
  for (let y = H + EDGE; y >= -EDGE; y -= 4) for (let x = -EDGE; x <= W + EDGE; x += 4) G.push([`tile_${ground}_${two()}`, x, y]);
  if (road !== null) {
    for (const y of [road + 2, road - 2]) for (let x = -EDGE; x <= W + EDGE; x += 4) G.push([`tile_asphalt_${rng.pick(['a', 'b', 'c'])}`, x, y]);
    for (let x = 1 - EDGE; x < W + EDGE; x += 5) G.push(['decal_line', x, road]);
  }
  for (let i = 0; i < weeds; i++) { const y = rng.next() * H; if (road === null || Math.abs(y - road) > 6) G.push([`tile_weeds_${two()}`, rng.next() * W, y]); }
  return G;
}

export function generateMap(data, kindName, seed, { players = 5, enemies = 5 } = {}) {
  for (let n = 0; n < 40; n++) { const m = attempt(data, kindName, new Rng((seed + n * 7919) >>> 0), players, enemies); if (m) return m; }
  throw new Error(`No workable ${kindName} map from seed ${seed}`);
}

function attempt(data, kindName, rng, players, enemies) {
  const kind = data.places.kinds[kindName], W = 32, H = 24, used = [];
  const road = kind.road ? rng.int(2, 4) * 4 : null;
  const m = { width: W, height: H, walls: [], floors: [], links: [], draw: { ground: groundTiles(rng, W, H, { road, ground: kind.ground }), props: [], buildings: [] } };
  m.draw.ground.push([rng.pick(['decal_crater', 'decal_tracks', 'decal_oil', 'decal_puddle']), 6 + rng.next() * (W - 12), road ?? 4 + rng.next() * (H - 8)]);

  const free = (polys, gap) => polys.every((p) => p.every(([x, y]) => x > 1 && y > 1 && x < W - 1 && y < H - 1) && !used.some((q) => polysOverlap(p, q, gap)));
  for (const name of kind.houses) {
    const pieces = housePieces(data, name);
    for (let n = 0; n < 60; n++) {
      const b = { x: 13 + rng.next() * 11, y: 6 + rng.next() * 12, turn: rng.int(0, 3) * 90, pieces }, g = buildingShapes(b, data.kit);
      if (!free(g.ground, 1.2)) continue;
      used.push(...g.ground); m.walls.push(...g.walls); m.floors.push(...g.floors); m.links.push(...g.links); m.draw.buildings.push(b);
      break;
    }
  }
  for (const [id, most] of Object.entries(kind.props)) for (let i = rng.int(Math.ceil(most / 2), most); i > 0; i--) {
    const t = data.places.props[id];
    for (let n = 0; n < 30; n++) {
      const yaw = t.yaws ? rng.pick(t.yaws) : 0, x = 5 + rng.next() * (W - 10), y = 1.5 + rng.next() * (H - 3), poly = rectPoly(x, y, ...t.size, yaw);
      if (!free([poly], t.height ? 1.1 : 0.2)) continue;
      used.push(poly);
      if (t.height) m.walls.push({ poly, z0: 0, z1: t.height });
      m.draw.props.push([t.sprite + (t.yaws ? `_${String(yaw).padStart(3, '0')}` : t.kinds ? `_${rng.pick(t.kinds)}` : ''), x, y, 0]);
      break;
    }
  }

  const ground = new Ground(m), mesh = ground.mesh(0.4);
  const starts = (count, x0, x1, first = []) => {
    const out = [...first];
    for (let n = 0; n < 400 && out.length < count; n++) {
      const p = { x: x0 + rng.next() * (x1 - x0), y: 3 + rng.next() * (H - 6), z: 0 };
      if (!mesh[ground.index(p)] && out.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 1.6) && m.walls.every((w) => pointPolyDist(p, w.poly) > 0.5)) out.push(p);
    }
    return out.length >= count ? out : null;
  };
  const upstairs = m.links.length && rng.next() < 0.7 ? upstairsSpot(m, data, ground, mesh) : null;   // sometimes one of them is already at the upstairs window
  const P = starts(players, 1.5, 5), E = starts(enemies, W - 9, W - 2, upstairs ? [upstairs] : []);
  if (!P || !E) return null;
  const reach = ground.reach({ pos: P[0], radius: 0.4 });
  if (![...P.slice(1), ...E].every((p) => reach.to(p))) return null;
  m.playerStarts = P; m.enemyStarts = E;
  return m;
}

function upstairsSpot(m, data, ground, mesh) {                 // the upper floor nearest the players
  const top = m.floors.filter((f) => f.z === data.kit.storey).sort((p, q) => Math.min(...p.poly.map((c) => c[0])) - Math.min(...q.poly.map((c) => c[0])))[0];
  if (!top) return null;
  const p = { x: top.poly.reduce((s, c) => s + c[0], 0) / 4, y: top.poly.reduce((s, c) => s + c[1], 0) / 4, z: top.z };
  return mesh[ground.index(p)] ? null : p;
}
