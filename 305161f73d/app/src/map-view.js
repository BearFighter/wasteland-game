// The town map on screen: MapLibre with the wasteland style, the ruins layer, the cameras and the moving player.
//   walk: the camp's own camera angle, so people and ruins stand on the real streets. The map never turns.
//   bike: flat and quiet, turned so that forward is always up, with the rider low on the screen to see further ahead.
//   plan: flat, north up, free to move: for placing things and drawing routes.
import { Map as Town, MercatorCoordinate } from './vendor/maplibre/maplibre-gl.mjs';
import { heading, metres } from '../../game/src/life.js';
import { empty, wastelandStyle } from './map-style.js';
import { chevron, dice, groundTextures, sign } from './map-textures.js';
import { loadArt, ruinsLayer } from './map-ruins.js';
import { heightBook } from './map-heights.js';
import { surroundings } from './map-around.js';

const CAMERA = { walk: { pitch: 60, bearing: -45, fov: 9 }, bike: { pitch: 45, bearing: 0, fov: 36.87 }, plan: { pitch: 0, bearing: 0, fov: 36.87 } };   // 60 from above = the art's 30 degrees
const line = (pts, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) } });
const PROPS = { wrecked_car: 5, barrel: 1, tyre_pile: 1, rubbish_bags: 2, rubble_heap: 2, barrier: 1, rubbish_heap: 1 };

export async function createMap(host, { town: cfg, at, onTap, onDrag, onSwipe = () => {}, onReady = () => {} }) {
  const { art, light } = await loadArt((id) => /^scavenger(_[a-z]+)*_\d(_\d)?$/.test(id) || /^(dead_tree|scrub|wrecked_car|barrel|tyre_pile|rubbish_bags|rubble_heap|barrier|rubbish_heap|timber_heap|rag_pile|scrap_sheets|dead_fridge|bottle_crates|tool_chest)/.test(id));
  const pick = (name) => Object.keys(art.sprites).filter((id) => id === name || (id.startsWith(`${name}_`) && !id.startsWith('scavenger')));
  const map = new Town({
    container: host, style: wastelandStyle(cfg, at.lat), center: [at.lon, at.lat], zoom: cfg.walk.zoom, pitch: 60, bearing: -45, maxPitch: 60, minZoom: 3, maxZoom: 20,
    dragRotate: false, touchPitch: false, pitchWithRotate: false, keyboard: false, fadeDuration: 150, attributionControl: false, pixelRatio: Math.min(devicePixelRatio, 2),
    canvasContextAttributes: { antialias: true }, zoomLevelsToOverscale: undefined,   // the default cuts tiles into smaller ones close up, and then street widths set per kind of road stop growing
  });
  map.touchZoomRotate.disableRotation(); map.setVerticalFieldOfView(CAMERA.walk.fov);
  const book = heightBook(); const look = cfg.look, ruins = ruinsLayer({ look, art, light });
  // Pictures are painted when the style first asks for them.
  const ground = groundTextures(look), kinds = Object.keys(cfg.kinds);
  const paint = (id) => (ground[id] ? [ground[id]] : id === 'chevron' ? [chevron('#fff3df'), { pixelRatio: 1 }] : id.startsWith('stop-') ? [sign('own', { text: id.slice(5), edge: look.ride }), { pixelRatio: 2 }] : id === 'stop-done' ? null
    : id === 'camp' ? [sign('camp', { edge: look.leaf, face: '#3c4329' }), { pixelRatio: 2 }] : [sign(kinds.includes(id) ? id : 'own', { edge: look.rust }), { pixelRatio: 2 }]);
  map.setMissingStyleImageResolver((id) => { const p = paint(id); if (p && !map.hasImage(id)) map.addImage(id, ...p); });

  let mode = 'walk', me = null, shown = null, dir = 135, follow = true, marks = [], last = performance.now(), gait = 0, moving = 0, gear = [], on = true, busy = false, turn = 0, bikeMap = false;
  const ready = new Promise((ok) => map.once('style.load', () => { map.addLayer(ruins, 'street'); layers(); ok(); }));
  function layers() { for (const l of map.getStyle().layers) if (l.metadata?.views) map.setLayoutProperty(l.id, 'visibility', l.metadata.views.includes(mode) ? 'visible' : 'none'); map.setLayoutProperty('ruins', 'visibility', mode === 'walk' ? 'visible' : 'none'); map.setLayoutProperty('bike-map', 'visibility', mode === 'plan' && bikeMap && !busy ? 'visible' : 'none'); }

  // ---- ruins around the player: raised again after every 120 m, from the map data already loaded
  const focus = () => { const c = map.getCenter(); return { lat: c.lat, lon: c.lng }; };
  let fresh = true; map.on('sourcedata', (e) => { if ((e.sourceId === 'town' || e.sourceId === 'hills') && e.tile) fresh = true; });   // new map data came in since the last time
  function raise(force = false) {
    if (mode !== 'walk' || busy || map.getZoom() < 15.5 || !map.getSource('town')) return;
    const c = focus(); if (!force && !fresh && ruins.built && metres(ruins.built, c) < 120) return;
    if (!map.areTilesLoaded()) return; fresh = false;
    book.near(c).then((more) => { if (more) raise(true); });
    const q = (sourceLayer, filter) => map.querySourceFeatures('town', { sourceLayer, ...(filter ? { filter } : {}) });
    lean(c, q('transportation', ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor']]]));
    ruins.build(c, q('building'), marks, scatter(c, q('transportation', ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor', 'service']]]), q('landcover', ['in', ['get', 'class'], ['literal', ['grass', 'wood']]])), book.inside, walkBearing, surroundings(q('landuse'), q('poi'), c, 400));
  }
  // Streets look best running corner to corner. This finds which way the streets around here run and turns the camera to suit,
  // by the shortest way, and only when the streets really differ from how it already looks.
  let walkBearing = CAMERA.walk.bearing, turning = false;
  function lean(c, roads) {
    let x = 0, y = 0, all = 0; const cos = Math.cos(c.lat * Math.PI / 180);
    for (const f of roads) for (const r of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) for (let i = 1; i < r.length; i++) {
      if (metres(c, { lon: r[i][0], lat: r[i][1] }) > 260) continue; const e = (r[i][0] - r[i - 1][0]) * cos, n = r[i][1] - r[i - 1][1], l = Math.hypot(e, n), a = Math.atan2(e, n) * 4; x += Math.cos(a) * l; y += Math.sin(a) * l; all += l;
    }
    if (!all || Math.hypot(x, y) / all < .5) return;            // no clear grid here: leave the camera alone
    const grid = Math.atan2(y, x) / 4 * 180 / Math.PI, off = ((grid + 45 - walkBearing) % 90 + 135) % 90 - 45; if (Math.abs(off) < 12) return;
    walkBearing = ((walkBearing + off + 540) % 360) - 180; drawn = ''; if (mode !== 'walk') return; turning = true; map.once('moveend', () => { turning = false; drawn = ''; }); map.easeTo({ bearing: walkBearing, ...(follow && shown ? { center: [shown.lon, shown.lat] } : {}), duration: 900 });
  }

  // Wrecks and rubbish along the real kerbs, dead trees on real grass. The same spot always gets the same thing.
  function scatter(c, roads, greens) {
    const out = [], seen = new Set(), bag = Object.entries(PROPS).flatMap(([n, k]) => { const ids = pick(n); return ids.length ? Array(k).fill(ids) : []; }), trees = pick('dead_tree'), bushes = pick('scrub'), cos = Math.cos(c.lat * Math.PI / 180);
    const put = (p, ids, rnd, size) => { const k = `${Math.round(p.lat * 1e4)},${Math.round(p.lon * 1e4)}`; if (!ids?.length || seen.has(k) || metres(c, p) > 260) return; seen.add(k); out.push({ ...p, id: ids[Math.floor(rnd() * ids.length)], size }); };
    for (const f of roads) for (const r of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) for (let i = 1; i < r.length; i++) {
      const a = { lon: r[i - 1][0], lat: r[i - 1][1] }, b = { lon: r[i][0], lat: r[i][1] }; if (metres(a, c) > 900) continue; const len = metres(a, b), dx = (b.lon - a.lon) * cos, dy = b.lat - a.lat, l = Math.hypot(dx, dy) || 1, half = { primary: 7.6, secondary: 6.6, tertiary: 4.8, minor: 3.4, service: 2.6 }[f.properties.class];
      for (let d = 9; d < len; d += 17) { const rnd = dice(Math.round((a.lat + dy * d / len) * 1e5) * 31 + Math.round((a.lon + (b.lon - a.lon) * d / len) * 1e5)); if (rnd() > .42) continue; const tree = trees.length && rnd() < .4, side = (rnd() < .5 ? -1 : 1) * (half + (tree ? 2.4 : 0) + rnd() * 1.2 - .4) / 111320; put({ lat: a.lat + dy * d / len + dx / l * side, lon: a.lon + (b.lon - a.lon) * d / len - dy / l * side / cos }, tree ? trees : bag[Math.floor(rnd() * bag.length)], rnd, tree ? 1 : 1.25); }
    }
    const pointIn = (x, y, ring) => { let k = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > y !== ring[j][1] > y && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) k = !k; return k; };
    for (const f of greens) for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []) {
      const s = 13 / 111320, xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]), R = 260 / 111320, x0 = Math.max(Math.min(...xs), c.lon - R / cos), x1 = Math.min(Math.max(...xs), c.lon + R / cos), y0 = Math.max(Math.min(...ys), c.lat - R), y1 = Math.min(Math.max(...ys), c.lat + R);
      for (let y = Math.ceil(y0 / s) * s; y < y1; y += s) for (let x = Math.ceil(x0 / s) * s; x < x1; x += s / cos) { const rnd = dice(Math.round(x * 1e5) * 17 + Math.round(y * 1e5)); if (rnd() > (f.properties.class === 'wood' ? .8 : .3)) continue; const p = { lon: x + (rnd() - .5) * s, lat: y + (rnd() - .5) * s * .7 }; if (pointIn(p.lon, p.lat, poly[0])) put(p, rnd() < .62 ? trees : bushes, rnd, 1.1); }
    }
    return out.sort((a, b) => metres(c, a) - metres(c, b)).slice(0, 240);
  }

  // ---- the player
  function picture(now) {                                      // which way, which step, and whatever is in their hands
    const art8 = ((Math.round((180 - (dir - walkBearing - 45)) / 45) % 8) + 8) % 8, hands = gear.map((w) => `scavenger_${w.split('_').at(-1)}`).find((n) => art.sprites[`${n}_0`]);
    if (moving > .25) { const clip = [hands && `${hands}_walk`, 'scavenger_walk'].find((n) => n && art.sprites[`${n}_${art8}_0`]); if (clip) { let n = 0; while (art.sprites[`${clip}_${art8}_${n}`]) n++; return `${clip}_${art8}_${Math.floor(gait * n) % n}`; } }
    return `${hands ?? 'scavenger'}_${art8}`;
  }
  let drawn = '';
  function tick(now) {
    if (!on) return; requestAnimationFrame(tick);
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    if (!me) return;
    if (!shown || metres(shown, me) > 400) shown = { ...me };
    const gap = metres(shown, me), k = 1 - Math.exp(-dt * 2.2), step = gap < .05 ? 0 : gap * k;
    if (step) { if (gap > .6) dir = heading(shown, me); shown = { lat: shown.lat + (me.lat - shown.lat) * k, lon: shown.lon + (me.lon - shown.lon) * k }; }
    moving = moving * .85 + (step / Math.max(dt, .001)) * .15; gait = (gait + dt * Math.min(2, .75 + moving * .12)) % 1;
    const id = picture(now), key = `${id},${shown.lat.toFixed(7)},${shown.lon.toFixed(7)},${mode}`;
    if (follow && mode !== 'plan' && !busy && !map.isZooming() && !turning) {
      if (mode === 'bike') { const want = me.dir ?? turn, d = ((want - turn + 540) % 360) - 180; turn = Math.abs(d) < .5 ? want : turn + d * Math.min(1, dt * 2.5); }
      if (key !== drawn || (mode === 'bike' && Math.abs(map.getBearing() - ((turn + 540) % 360 - 180)) > .4)) map.jumpTo({ center: [shown.lon, shown.lat], ...(mode === 'bike' ? { bearing: turn } : {}) });
    }
    if (key === drawn) return; drawn = key;
    if (mode === 'walk') ruins.setFigure(shown, id, cfg.walk.figureTimes);
    onMoved?.();
  }
  let onMoved = null; requestAnimationFrame(tick);

  map.on('idle', () => raise());
  map.on('dragstart', () => { if (mode !== 'plan') { follow = false; onDrag?.(); } });
  const pinAt = (x, y) => { const r = 24; return map.getLayer('pins') ? map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r + 20]], { layers: ['pins'] })[0]?.properties.id ?? null : null; };
  // A swipe that starts on an icon belongs to the icon, so the map holds still for it.
  let swipe = null; const canvas = map.getCanvasContainer();
  canvas.addEventListener('pointerdown', (e) => {
    if (swipe) { map.dragPan.enable(); swipe = null; return; }    // a second finger: this is a zoom
    if (mode !== 'walk' || !e.isPrimary) return; const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, id = pinAt(x, y);
    if (id && id !== 'camp') { swipe = { id, x, y }; map.dragPan.disable(); }
  }, true);
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => { if (!swipe) return; const s = swipe, b = canvas.getBoundingClientRect(); swipe = null; map.dragPan.enable(); if (type === 'pointerup' && Math.hypot(e.clientX - b.left - s.x, e.clientY - b.top - s.y) > 28) onSwipe(s.id); });
  map.on('click', (e) => { onTap({ id: pinAt(e.point.x, e.point.y), x: e.point.x, y: e.point.y, lat: e.lngLat.lat, lon: e.lngLat.lng }); });
  map.on('error', (e) => console.warn('map:', e.error?.message ?? e));
  ready.then(onReady);

  return {
    map, ready, ruins, art, focus,
    get mode() { return mode; }, get following() { return follow; },
    setMode(m, { zoom, centre } = {}) {
      mode = m; follow = m !== 'plan'; drawn = ''; layers(); const c = CAMERA[m];
      map.setMinZoom(m === 'walk' ? cfg.walk.farthest : 3); map.setMaxZoom(m === 'walk' ? cfg.walk.closest : 19);
      map.setVerticalFieldOfView(c.fov); if (m === 'bike') turn = me?.dir ?? 0;
      map.scrollZoom.enable(m === 'plan' ? {} : { around: 'center' }); map.touchZoomRotate.enable(m === 'plan' ? {} : { around: 'center' }); map.touchZoomRotate.disableRotation();
      const p = centre ?? (m !== 'plan' && me ? shown ?? me : focus());
      map.jumpTo({ center: [p.lon, p.lat], pitch: c.pitch, bearing: m === 'bike' ? turn : m === 'walk' ? walkBearing : c.bearing, zoom: zoom ?? (m === 'plan' ? 15 : cfg[m].zoom), padding: { top: m === 'bike' ? innerHeight * .34 : 0, bottom: 0, left: 0, right: 0 } });
    },
    setMe(p, weapons = gear) { me = p; gear = weapons; if (!p) { shown = null; ruins.setFigure(null); } },
    get shown() { return shown; },
    recentre() { follow = true; drawn = ''; if (shown) map.easeTo({ center: [shown.lon, shown.lat], duration: 350 }); },
    lookAt(p, zoom) { follow = false; map.easeTo({ center: [p.lon, p.lat], ...(zoom ? { zoom } : {}), duration: 600 }); },
    setPins(list) {
      map.getSource('pins')?.setData({ type: 'FeatureCollection', features: list.map((p) => ({ type: 'Feature', properties: { id: p.id, icon: p.icon, name: p.label ?? '', sort: p.sort ?? 5, near: Boolean(p.near), faded: Boolean(p.faded) }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
    },
    setMarks(list) { const n = marks.length; marks = list; if (list.length !== n && ruins.built) raise(true); },
    setRides(list) { map.getSource('rides')?.setData({ type: 'FeatureCollection', features: list.flatMap((r) => [line(r.points, { id: r.id, on: Boolean(r.on), done: false }), ...(r.done?.length > 1 ? [line(r.done, { on: false, done: true })] : [])]) }); },
    setDraft(pts) { map.getSource('draft')?.setData(!pts?.length ? empty() : { type: 'FeatureCollection', features: [...(pts.length > 1 ? [line(pts)] : []), ...pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }))] }); },
    setBikeMap(v) { bikeMap = v; layers(); },
    fit(pts, bottom = 260) { const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lon); map.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], { padding: { top: 90, bottom, left: 40, right: 40 }, maxZoom: 16.5, pitch: 0, bearing: 0, duration: 600 }); },
    toScreen(p) { const q = map.project([p.lon, p.lat]); return [q.x, q.y]; },
    streetNear(p, dir = null) {                                // the name of the road at a point, if the map data on hand has it
      let best = null; for (const f of map.querySourceFeatures('town', { sourceLayer: 'transportation_name', filter: ['has', 'name'] })) for (const r of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) for (let i = 1; i < r.length; i++) {
        const a = { lon: r[i - 1][0], lat: r[i - 1][1] }, b = { lon: r[i][0], lat: r[i][1] }, k = Math.cos(p.lat * Math.PI / 180), ax = (a.lon - p.lon) * k, ay = a.lat - p.lat, dx = (b.lon - a.lon) * k, dy = b.lat - a.lat, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + dx * t, ay + dy * t) * 111320;
        if (d > 22) continue; if (dir !== null) { const w = Math.abs(((heading(a, b) - dir + 540) % 360) - 180); if (Math.min(w, 180 - w) > 30) continue; } if (!best || d < best.d) best = { d, name: f.properties.name };
      } return best?.name ?? null;
    },
    // Loads the map data around a place and hands it over. The map itself does the loading, so nothing is fetched that is not shown.
    async survey(centre, within) {
      const before = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }, was = mode, f = follow; busy = true; mode = 'plan'; layers(); map.setMinZoom(3); map.setVerticalFieldOfView(CAMERA.plan.fov);
      const spots = new Map(), areas = [], gather = () => { for (const s of map.querySourceFeatures('town', { sourceLayer: 'poi' })) spots.set(s.id ?? `${s.geometry.coordinates}`, s); areas.push(...map.querySourceFeatures('town', { sourceLayer: 'landuse' })); };
      const r = within / (40075016.686 * Math.cos(centre.lat * Math.PI / 180)), m = MercatorCoordinate.fromLngLat([centre.lon, centre.lat]), still = () => new Promise((ok) => { const t = setTimeout(ok, 9000); map.once('idle', () => { clearTimeout(t); ok(); }); });
      const step = Math.max(.4, innerWidth / innerHeight), down = 2, across = Math.max(2, Math.round(down / step));   // the data for landmarks only comes at zoom 14, so a tall phone looks in a few places
      for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
        const q = new MercatorCoordinate(m.x - r + (i + .5) * 2 * r / across, m.y - r + (j + .5) * 2 * r / down).toLngLat();
        map.easeTo({ center: q, zoom: 14.05, pitch: 0, bearing: 0, duration: 450 }); await still(); gather();
      }
      mode = was; busy = false; follow = f; map.setVerticalFieldOfView(CAMERA[was].fov); layers(); map.jumpTo(before); if (was === 'walk') map.setMinZoom(cfg.walk.farthest); drawn = '';
      return { spots: [...spots.values()], areas };
    },
    start() { if (on) return; on = true; last = performance.now(); requestAnimationFrame(tick); map.resize(); }, stop() { on = false; },
    set onMoved(f) { onMoved = f; },
  };
}
