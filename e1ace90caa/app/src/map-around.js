// What stands around a building, from the map data already loaded: the land use it lies in and the places inside its outline.
// Names of land use and places are the OpenMapTiles ones (openmaptiles.org/schema, layers landuse and poi). No drawing here.
import { metres } from '../../game/src/life.js';

const inside = (x, y, r) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k; return k; };
const box = (r) => r.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const within = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const WIDE = ['residential', 'suburb', 'quarter', 'neighbourhood'];   // these cover whole districts, so anything more exact wins

// Returns (ring) => { land, places }. ring: the outline as [lon, lat]. land: 'residential', 'retail', 'industrial', 'school' ... or null.
// places: [{ class, subclass }] of every shop, church and so on inside the outline.
export function surroundings(landuse, poi, centre, reach) {
  const areas = landuse.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []).map((p) => ({ land: f.properties.class, ring: p[0], holes: p.slice(1), box: box(p[0]) }))).sort((a, b) => WIDE.includes(a.land) - WIDE.includes(b.land));
  const spots = poi.filter((f) => f.geometry.type === 'Point' && metres(centre, { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }) <= reach).map((f) => ({ at: f.geometry.coordinates, class: f.properties.class, subclass: f.properties.subclass }));
  return (ring) => {
    const n = ring.length - 1 || 1, x = ring.slice(0, n).reduce((s, p) => s + p[0], 0) / n, y = ring.slice(0, n).reduce((s, p) => s + p[1], 0) / n, b = box(ring), seen = new Set();
    const land = areas.find((a) => within(a.box, x, y) && inside(x, y, a.ring) && !a.holes.some((o) => inside(x, y, o)))?.land ?? null;
    const places = spots.filter((s) => within(b, ...s.at) && inside(...s.at, ring) && !seen.has(`${s.at}${s.subclass}`) && seen.add(`${s.at}${s.subclass}`)).map((s) => ({ class: s.class, subclass: s.subclass }));
    return { land, places };
  };
}
