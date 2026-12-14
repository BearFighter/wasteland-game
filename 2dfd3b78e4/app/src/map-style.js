// The filter between OpenStreetMap and the wasteland: which real thing is drawn, and as what. Places, shapes and widths stay true.
// Colours come from `look` in game/data/town.json. Style rules: maplibre.org/maplibre-style-spec. Data fields: openmaptiles.org/schema.
// Every layer says which views it belongs to: walk, bike or plan (the flat overview).
const FONT = ['Bahnschrift', 'Barlow', 'Roboto Condensed', 'Arial Narrow', 'sans-serif'];
const BIG = ['motorway', 'trunk', 'primary', 'secondary'], MID = ['tertiary', 'busway'], SMALL = ['minor', 'raceway'], LANE = ['service', 'track'];
const METRES = { motorway: 22, trunk: 20, primary: 17, secondary: 15, tertiary: 11.5, busway: 8, minor: 8.5, raceway: 8, service: 4.5, track: 3.5, path: 2.2 };

export function wastelandStyle({ look: L, data, hills, bikeMap }, lat) {
  const perPx = (z) => 78271.517 * Math.cos(lat * Math.PI / 180) / 2 ** z, cls = (...c) => ['in', ['get', 'class'], ['literal', c.flat()]], sub = (...c) => ['in', ['get', 'subclass'], ['literal', c.flat()]];
  // A width in real metres at every zoom; `least` keeps it visible when zoomed out.
  const wide = (m, extra = 0, least = 1) => ['interpolate', ['exponential', 2], ['zoom'], 12, Array.isArray(m) ? ['max', least, ['*', m, 1 / perPx(12)]] : Math.max(least, m / perPx(12)), 15, Array.isArray(m) ? ['max', least * 1.6, ['*', ['+', m, extra], 1 / perPx(15)]] : Math.max(least * 1.6, (m + extra) / perPx(15)), 21, Array.isArray(m) ? ['*', ['+', m, extra], 1 / perPx(21)] : (m + extra) / perPx(21)];
  const byClass = ['match', ['get', 'class'], ...Object.entries(METRES).flat(), 6], road = (id, filter, paint, views, more = {}) => ({ id, type: 'line', source: 'town', 'source-layer': 'transportation', filter: ['all', ['!=', ['get', 'brunnel'], 'tunnel'], filter], layout: { 'line-join': 'round', 'line-cap': 'round', ...more }, paint, metadata: { views } });
  const area = (id, layer, filter, paint, views) => ({ id, type: 'fill', source: 'town', 'source-layer': layer, ...(filter ? { filter } : {}), paint: { 'fill-antialias': false, ...paint }, metadata: { views } });
  const W = ['walk', 'plan'], B = ['bike'], ALL = ['walk', 'plan', 'bike'];
  const bikeable = ['any', ['==', ['get', 'subclass'], 'cycleway'], ['==', ['get', 'bicycle'], 'designated']];
  const rides = { type: 'line', source: 'rides', layout: { 'line-join': 'round', 'line-cap': 'round' } };

  return {
    version: 8, light: { anchor: 'map', color: '#fff1d8', intensity: .4 },
    sources: {
      town: { type: 'vector', url: data }, rides: { type: 'geojson', data: empty() }, pins: { type: 'geojson', data: empty() }, draft: { type: 'geojson', data: empty() },
      hills: { type: 'raster-dem', ...hills }, slopes: { type: 'raster-dem', ...hills },   // the same data twice, as the MapLibre example does, so each is drawn at its best
      'bike-map': { type: 'raster', ...bikeMap },
    },
    terrain: { source: 'hills', exaggeration: 1 },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-pattern': 'dirt' }, metadata: { views: W } },
      { id: 'b-ground', type: 'background', paint: { 'background-color': L.bikeGround }, metadata: { views: B } },
      area('built', 'landuse', cls('residential', 'suburb', 'neighbourhood', 'quarter'), { 'fill-pattern': 'yard' }, W),
      area('works', 'landuse', cls('industrial', 'commercial', 'retail', 'railway', 'garages', 'bus_station', 'school', 'university', 'college', 'hospital', 'stadium'), { 'fill-pattern': 'paving' }, W),
      area('weeds', 'landcover', cls('grass', 'farmland'), { 'fill-pattern': 'weeds' }, W),
      area('scrub', 'landcover', cls('wood'), { 'fill-pattern': 'scrub' }, W),
      area('marsh', 'landcover', cls('wetland'), { 'fill-pattern': 'marsh' }, W),
      area('sand', 'landcover', cls('sand', 'rock'), { 'fill-pattern': 'sand' }, W),
      area('courts', 'landuse', cls('pitch', 'playground', 'track'), { 'fill-pattern': 'paving', 'fill-opacity': .75 }, W),
      area('b-park', 'landcover', cls('grass', 'wood', 'wetland'), { 'fill-color': L.bikePark }, B),
      area('water', 'water', null, { 'fill-pattern': 'water' }, W),
      { id: 'shore', type: 'line', source: 'town', 'source-layer': 'water', paint: { 'line-color': L.shore, 'line-width': wide(5, 0, 2), 'line-blur': 2, 'line-opacity': .8 }, metadata: { views: W } },
      area('b-water', 'water', null, { 'fill-color': L.bikeWater }, B),
      { id: 'slopes', type: 'hillshade', source: 'slopes', paint: { 'hillshade-exaggeration': .45, 'hillshade-shadow-color': '#1d140a', 'hillshade-highlight-color': '#e9cf9f', 'hillshade-accent-color': '#3a2c1c' }, metadata: { views: W } },
      { id: 'b-slopes', type: 'hillshade', source: 'slopes', paint: { 'hillshade-exaggeration': .5, 'hillshade-shadow-color': '#0c0a08', 'hillshade-highlight-color': '#4a4236', 'hillshade-accent-color': '#15110d' }, metadata: { views: B } },
      { id: 'creek', type: 'line', source: 'town', 'source-layer': 'waterway', paint: { 'line-color': L.water, 'line-width': wide(4) }, metadata: { views: W } },

      road('rail-bed', cls('rail', 'transit'), { 'line-color': '#4a3f33', 'line-width': wide(4) }, W),
      road('rail-ties', cls('rail', 'transit'), { 'line-color': L.rail, 'line-width': wide(2.6), 'line-dasharray': [.22, .3] }, W, { 'line-cap': 'butt' }),
      road('path', ['all', cls('path'), ['!', sub('platform')]], { 'line-color': L.path, 'line-width': wide(2, 0, .5), 'line-opacity': .3 }, W),
      road('lane', cls(LANE), { 'line-color': '#6f6353', 'line-width': wide(byClass, 0, .6), 'line-opacity': .8 }, W),
      road('kerb', cls(BIG, MID, SMALL), { 'line-color': L.kerb, 'line-width': wide(byClass, 3.4, 1), 'line-opacity': .6 }, W),
      road('road-small', cls(SMALL), { 'line-pattern': 'road-small', 'line-width': wide(byClass) }, W),
      road('road-mid', cls(MID), { 'line-pattern': 'road-mid', 'line-width': wide(byClass, 0, 1.4) }, W),
      road('road-big', cls(BIG), { 'line-pattern': 'road-big', 'line-width': wide(byClass, 0, 2) }, W),
      road('bikeway', bikeable, { 'line-color': L.leaf, 'line-width': wide(.8, 0, 1.6), 'line-opacity': .5, 'line-dasharray': [5, 4] }, W, { 'line-cap': 'butt' }),

      road('b-lane', cls(LANE, 'path'), { 'line-color': L.bikeRoad, 'line-width': wide(3, 0, .5), 'line-opacity': .45 }, B),
      road('b-road', cls(BIG, MID, SMALL), { 'line-color': L.bikeRoad, 'line-width': wide(byClass, 0, 1) }, B),
      road('b-bikeway', bikeable, { 'line-color': L.bikeWay, 'line-width': wide(4, 0, 2), 'line-opacity': .6 }, B),
      area('b-building', 'building', null, { 'fill-color': L.bikeBlock }, B),
      { ...area('footprint', 'building', null, { 'fill-color': '#4b3f31', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, .35, 15, .75] }, ['plan']), minzoom: 13 },

      { id: 'bike-map', type: 'raster', source: 'bike-map', layout: { visibility: 'none' } },
      { ...rides, id: 'ride-edge', paint: { 'line-color': L.ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 18, 26], 'line-opacity': .8 }, metadata: { views: ALL } },
      { ...rides, id: 'ride-line', paint: { 'line-color': ['case', ['get', 'on'], L.ride, '#b9785a'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 18, 17] }, metadata: { views: ALL } },
      { ...rides, id: 'ride-done', filter: ['get', 'done'], paint: { 'line-color': '#6b5846', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 18, 17] }, metadata: { views: B } },
      { id: 'ride-way', type: 'symbol', source: 'rides', minzoom: 14, filter: ['get', 'on'], layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'chevron', 'icon-size': .34, 'icon-allow-overlap': true, 'icon-ignore-placement': true }, metadata: { views: ALL } },
      { ...rides, id: 'draft-line', source: 'draft', paint: { 'line-color': '#f0c987', 'line-width': 5, 'line-dasharray': [1, 1.6] }, metadata: { views: ['plan'] } },
      { id: 'draft-dots', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#f0c987', 'circle-radius': 6, 'circle-stroke-color': L.ink, 'circle-stroke-width': 2 }, metadata: { views: ['plan'] } },

      { id: 'street', type: 'symbol', source: 'town', 'source-layer': 'transportation_name', minzoom: 14.5, filter: ['all', ['has', 'name'], cls(BIG, MID, SMALL)], layout: { 'symbol-placement': 'line', 'text-field': ['upcase', ['get', 'name']], 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 9.5, 18, 13, 20, 17], 'text-letter-spacing': .12, 'symbol-spacing': 380, 'text-padding': 12 }, paint: { 'text-color': '#cdbfa3', 'text-halo-color': '#2a2119', 'text-halo-width': 1.4, 'text-opacity': .85 }, metadata: { views: ALL } },
      { id: 'area-name', type: 'symbol', source: 'town', 'source-layer': 'place', maxzoom: 15.5, filter: cls('city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter'), layout: { 'text-field': ['upcase', ['get', 'name']], 'text-font': FONT, 'text-size': 15, 'text-letter-spacing': .2, 'text-max-width': 8 }, paint: { 'text-color': L.paper, 'text-halo-color': L.ink, 'text-halo-width': 1.6 }, metadata: { views: ['plan'] } },
      { id: 'pins', type: 'symbol', source: 'pins', layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-size': ['interpolate', ['linear'], ['zoom'], 11, .32, 14, .5, 18, ['case', ['get', 'near'], 1.1, .85]], 'icon-allow-overlap': ['step', ['zoom'], false, 15.5, true], 'icon-padding': 0, 'symbol-sort-key': ['get', 'sort'], 'symbol-z-order': 'auto', 'text-field': ['step', ['zoom'], '', 14.5, ['get', 'name']], 'text-font': FONT, 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, .25], 'text-optional': true, 'text-max-width': 9 }, paint: { 'text-color': L.paper, 'text-halo-color': L.ink, 'text-halo-width': 1.8, 'icon-opacity': ['case', ['get', 'faded'], .55, 1] }, metadata: { views: ALL } },
    ],
  };
}
export const empty = () => ({ type: 'FeatureCollection', features: [] });
