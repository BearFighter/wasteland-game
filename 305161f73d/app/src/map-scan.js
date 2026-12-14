// Turns the open map data around the player into landmarks: where it is, what type it is, and its name.
// No drawing and no network here. The data is OpenStreetMap's, in the OpenMapTiles layout (openmaptiles.org/schema).
import { metres } from '../../game/src/life.js';

const inRing = ([x, y], ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const polygons = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
export const covers = (geometry, at) => polygons(geometry).some(([outer, ...holes]) => inRing(at, outer) && !holes.some((r) => inRing(at, r)));

// A kind marked `plain` goes by its type, so shops and fuel stops do not carry today's brand names into the wasteland.
export function typeOf(kinds, { class: c, subclass: s }) {     // the first kind that lists the place's own tag
  return Object.keys(kinds).find((k) => kinds[k].from.includes(s) || kinds[k].from.includes(`${c}/*`)) ?? null;
}

// Places that are closed to people (town.json): nothing inside one becomes a landmark. Where there is a safe spot to look from, that is shown instead.
const shut = (closed, l) => closed.find((c) => c.map.includes(l.id) || metres(c, l) <= c.metres);
const lookout = (c) => ({ ...c.stop, named: true, visits: 0, source: 'osm' });
// The same for pins from a scan made before the place closed. Pins the player set are left alone.
export function dropClosed(town, closed = []) {
  const hit = new Set(); let n = 0;
  town.landmarks = town.landmarks.filter((l) => { const c = l.source === 'osm' && !l.id.startsWith('closed:') && shut(closed, l); if (c) { hit.add(c); n++; } return !c; });
  for (const c of hit) if (c.stop && !town.removed?.includes(c.stop.id) && !town.landmarks.some((l) => l.id === c.stop.id)) town.landmarks.push(lookout(c));
  return n;
}

// spots: point features. areas: land-use features. kinds and keepOut come from game/data/town.json.
export function findLandmarks({ spots, areas, centre, within, kinds, keepOut = [], closed = [], nameFor = (k) => k }) {
  const banned = areas.filter((a) => keepOut.includes(a.properties.class)), seen = new Map();
  for (const f of spots) {
    if (f.geometry.type !== 'Point') continue;
    const type = typeOf(kinds, f.properties); if (!type) continue;
    const [lon, lat] = f.geometry.coordinates, p = { lat, lon };
    if (metres(centre, p) > within || banned.some((a) => covers(a.geometry, [lon, lat]))) continue;
    // The map data's own number for the place, so two players who scan the same street get the same landmark.
    const id = `osm${f.id ?? `${lat.toFixed(5)},${lon.toFixed(5)}`}`;
    if (shut(closed, { id, ...p })) continue;
    if (!seen.has(id)) seen.set(id, { id, type, name: (!kinds[type].plain && f.properties.name) || nameFor(type), named: Boolean(f.properties.name && !kinds[type].plain), lat: +lat.toFixed(6), lon: +lon.toFixed(6), visits: 0, source: 'osm' });
  }
  for (const c of closed) if (c.stop && metres(centre, c.stop) <= within) seen.set(c.stop.id, lookout(c));
  // One thing is often mapped twice (a park's sign and the park itself): same type and same name close together is one landmark.
  const out = [];
  for (const l of seen.values()) if (!out.some((o) => o.type === l.type && o.name === l.name && metres(o, l) < (l.named ? 250 : 40))) out.push(l);
  return out.sort((a, b) => metres(centre, a) - metres(centre, b));
}

export function mergeLandmarks(town, found) {                  // adds what is new, and never touches the ones already there
  const have = new Set(town.landmarks.map((l) => l.id)), fresh = found.filter((l) => !have.has(l.id));
  town.landmarks.push(...fresh);
  return fresh;
}
