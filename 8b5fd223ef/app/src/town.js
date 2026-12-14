// The town map: the real streets with the camp, landmarks and rides on them. Where the player is stays in this browser;
// the only thing sent out is the request for map pictures of the area on screen, to OpenStreetMap.
// Tile numbering: wiki.openstreetmap.org/wiki/Slippy_map_tilenames. Rules of use: operations.osmfoundation.org/policies/tiles
import * as L from '../../game/src/life.js';
import { RuleError } from '../../game/src/errors.js';
import { music, sfx } from './sound.js';
import { $, btn, closeSheet, h, put, sheet, toast, deny } from './ui.js';

const TILE = 256, MAXZ = 18, MINZ = 3;
const px = (lon, z) => (lon + 180) / 360 * TILE * 2 ** z, py = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * TILE * 2 ** z; };
const lonOf = (x, z) => x / (TILE * 2 ** z) * 360 - 180, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / (TILE * 2 ** z)))) * 180 / Math.PI;
const far = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export function townScreen(G) {
  const { data, t } = G, at = { lat: 49.25, lon: -123.12, z: 11, first: true }, tiles = new Map();
  let me = null, watch = null, lock = null, drawing = null, picked = null, built = false, pane, lines, pins, dot;
  const town = () => G.game.town, ask = (f) => { try { return f(); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); return null; } };
  const size = () => [innerWidth, innerHeight], toXY = (p) => { const [w, hh] = size(); return [px(p.lon, at.z) - px(at.lon, at.z) + w / 2, py(p.lat, at.z) - py(at.lat, at.z) + hh / 2]; };
  const fromXY = (x, y) => { const [w, hh] = size(); return { lon: lonOf(px(at.lon, at.z) + x - w / 2, at.z), lat: latOf(py(at.lat, at.z) + y - hh / 2, at.z) }; };

  function build() {
    built = true; pane = h('div', { class: 'tiles' }); pins = h('div'); dot = h('div', { class: 'me', hidden: true });
    lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    put('town', pane, lines, h('div', { class: 'cross', 'aria-hidden': 'true' }), pins, dot, h('p', { class: 'credit' }, h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, '© OpenStreetMap contributors')));
    const el = $('town'), ptr = new Map(); let moved = 0, pinch = 0;
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a')) return; el.setPointerCapture(e.pointerId); moved = ptr.size ? 99 : 0; pinch = 0; ptr.set(e.pointerId, [e.clientX, e.clientY]); });
    el.addEventListener('pointermove', (e) => {
      const p = ptr.get(e.pointerId); if (!p) return;
      const q = [e.clientX, e.clientY];
      if (ptr.size === 1) { moved += Math.hypot(q[0] - p[0], q[1] - p[1]); const c = fromXY(innerWidth / 2 - q[0] + p[0], innerHeight / 2 - q[1] + p[1]); at.lat = Math.max(-80, Math.min(80, c.lat)); at.lon = c.lon; }
      if (ptr.size === 2) { const o = [...ptr].find(([id]) => id !== e.pointerId)[1], d = (a) => Math.hypot(a[0] - o[0], a[1] - o[1]); pinch += Math.log2(d(q) / Math.max(1, d(p))); if (Math.abs(pinch) >= 1) { zoom(Math.sign(pinch), (q[0] + o[0]) / 2, (q[1] + o[1]) / 2); pinch = 0; } }
      ptr.set(e.pointerId, q); draw();
    });
    const up = (e) => { const one = ptr.size === 1 && moved < 9; ptr.delete(e.pointerId); if (one && e.type === 'pointerup') tap(e.clientX, e.clientY); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    let wheel = 0; el.addEventListener('wheel', (e) => { e.preventDefault(); wheel -= e.deltaY; if (Math.abs(wheel) > 80) { zoom(Math.sign(wheel), e.clientX, e.clientY); wheel = 0; } }, { passive: false });
    addEventListener('resize', () => { if (!$('town').hidden) draw(); });
  }
  function zoom(by, x = innerWidth / 2, y = innerHeight / 2) {
    const keep = fromXY(x, y), z = Math.max(MINZ, Math.min(MAXZ, at.z + by)); if (z === at.z) return;
    at.z = z; const [w, hh] = size(); at.lon = lonOf(px(keep.lon, z) - x + w / 2, z); at.lat = latOf(py(keep.lat, z) - y + hh / 2, z); draw();
  }
  function draw() {
    const [w, hh] = size(), ox = px(at.lon, at.z) - w / 2, oy = py(at.lat, at.z) - hh / 2, n = 2 ** at.z, want = new Set();
    for (let ty = Math.max(0, Math.floor(oy / TILE)); ty <= Math.min(n - 1, Math.floor((oy + hh) / TILE)); ty++) for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + w) / TILE); tx++) {
      const k = `${at.z}/${((tx % n) + n) % n}/${ty}`, key = `${k}@${tx}`; want.add(key);
      let img = tiles.get(key); if (!img) { img = h('img', { alt: '', draggable: 'false', src: `https://tile.openstreetmap.org/${k}.png` }); tiles.set(key, img); pane.append(img); }
      img.style.transform = `translate(${Math.round(tx * TILE - ox)}px,${Math.round(ty * TILE - oy)}px)`;
    }
    for (const [k, img] of tiles) if (!want.has(k)) { img.remove(); tiles.delete(k); }
    const poly = (pts, color, dash) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); for (const [k, v] of Object.entries({ points: pts.map((p) => toXY(p).map(Math.round).join()).join(' '), fill: 'none', stroke: color, 'stroke-width': 5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', ...(dash ? { 'stroke-dasharray': '2 10' } : {}) })) e.setAttribute(k, v); return e; };
    const T = town(), riding = T.rides.find((r) => r.id === T.riding), shownRides = drawing ? [] : riding ? [riding] : T.rides;
    lines.replaceChildren(...shownRides.map((r) => poly(r.points, picked?.id === r.id || riding ? '#e8894e' : '#b9785a')), ...(drawing?.length ? [poly(drawing, '#f0c987', true)] : []));
    const pin = (p, text, cls, click) => { const [x, y] = toXY(p), e = btn(text, click, { class: `pin ${cls}` }); e.style.left = `${x}px`; e.style.top = `${y}px`; return e; };
    pins.replaceChildren(...(drawing ? drawing.map((p, i) => pin(p, String(i + 1), '', () => {})).slice(-1) : [
      ...(T.home ? [pin(T.home, 'Camp', 'camp', () => G.go('camp'))] : []),
      ...(riding ? [] : T.landmarks.map((l) => pin(l, l.name, '', () => { picked = l; panel(); draw(); }))),
      ...shownRides.flatMap((r) => (riding || picked?.id === r.id ? r.stops.map((s, i) => pin(s, s.done ? '✓' : String(i + 1), s.done ? 'done' : '', () => { picked = riding ? null : { ...r, stop: s }; panel(); })) : [pin(r.points[0], r.name, '', () => { picked = r; panel(); draw(); })]))]));
    dot.hidden = !me; if (me) { const [x, y] = toXY(me); dot.style.left = `${x}px`; dot.style.top = `${y}px`; }
  }
  function fit(pts) {
    const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lon); at.lat = (Math.min(...la) + Math.max(...la)) / 2; at.lon = (Math.min(...lo) + Math.max(...lo)) / 2;
    for (at.z = 17; at.z > MINZ; at.z--) if (px(Math.max(...lo), at.z) - px(Math.min(...lo), at.z) < innerWidth * .8 && py(Math.min(...la), at.z) - py(Math.max(...la), at.z) < innerHeight * .5) break;
    draw();
  }

  // ---- where the player is
  function follow(centre = false) {
    if (!('geolocation' in navigator)) { toast('This browser cannot tell where you are.'); return; }
    let first = centre;
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = navigator.geolocation.watchPosition((p) => { me = { lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed, heading: p.coords.heading, good: p.coords.accuracy }; if (first || town().riding) { at.lat = me.lat; at.lon = me.lon; if (first) at.z = Math.max(at.z, 15); first = false; } arrive(); draw(); panel(); },
      (e) => toast(e.code === 1 ? 'Location is switched off for this page. You can still move the map by hand.' : 'Cannot find you right now.'), { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
  async function awake(on) { try { if (on && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); else { await lock?.release(); lock = null; } } catch { lock = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && G.game?.town.riding && !$('town').hidden) awake(true); });   // the browser lets go of it whenever the page is hidden
  function arrive() {
    const r = town().rides.find((x) => x.id === town().riding), s = r && L.waitingStop(r);
    if (s && L.metres(me, s) <= data.life.rides.stopMetres) { s.reached = true; G.save(); sfx('whistle', { vary: 0 }); navigator.vibrate?.([300, 120, 300]); }
  }

  // ---- words
  const tools = () => put('bar', drawing ? [] : town().riding ? [] : [btn('Camp', () => G.go('camp')), btn('Find me', () => follow(true)), town().home ? btn('Add', addSheet) : null, btn('+', () => zoom(1), { 'aria-label': 'Zoom in' }), btn('−', () => zoom(-1), { 'aria-label': 'Zoom out' })].filter(Boolean));
  function panel() {
    const T = town(), riding = T.rides.find((r) => r.id === T.riding);
    put('top', h('span', { class: 'chip' }, 'Town'), btn('Menu', G.menu, { class: 'right' })); tools(); document.body.classList.toggle('nobar', !$('bar').children.length);
    if (drawing) {
      const len = drawing.slice(1).reduce((s, p, i) => s + L.metres(drawing[i], p), 0);
      put('panel', h('h2', {}, 'Draw a ride'), h('p', { class: 'dim' }, `Tap along roads and paths you already know are good to ride. ${far(len)} so far.`), h('div', { class: 'row' }, btn('Undo', () => { drawing.pop(); draw(); panel(); }, { disabled: !drawing.length }), btn('Cancel', () => { drawing = null; draw(); panel(); }), btn('Finish', () => nameSheet('Name this ride', (name) => addRide(name, drawing)), { class: 'go', disabled: drawing.length < 2 }))); return;
    }
    if (riding) {
      const ready = L.reachedStop(riding), s = ready ?? L.waitingStop(riding);
      if (!s) put('panel', h('h2', {}, 'Ride finished'), h('p', {}, 'Every stop on this ride is cleared.'), h('div', { class: 'row' }, btn('Done', stopRide, { class: 'go' })));
      else if (ready) put('panel', h('h2', {}, 'You made it'), h('p', {}, 'Pull over somewhere safe before you play. It keeps until later too.'), h('div', { class: 'row' }, btn('Play this stop', () => play(ready, riding.id), { class: 'go' }), L.waitingStop(riding) ? btn('Keep riding', () => { picked = 'ride on'; panel(); }) : null, btn('End ride', stopRide)));
      if (!s || (ready && picked !== 'ride on')) return;
      const next = L.waitingStop(riding), d = me && next ? L.metres(me, next) : null, turn = me && next ? L.heading(me, next) : 0, arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      arrow.setAttribute('viewBox', '-12 -12 24 24'); arrow.setAttribute('class', 'arrow'); arrow.style.transform = `rotate(${turn}deg)`; const a = document.createElementNS('http://www.w3.org/2000/svg', 'path'); a.setAttribute('d', 'M0-10 7 8 0 4-7 8Z'); a.setAttribute('fill', '#e8894e'); arrow.append(a);
      if (next) put('panel', h('p', { class: 'dim' }, `${riding.name}, stop ${riding.stops.indexOf(next) + 1} of ${riding.stops.length}`), h('div', { class: 'ride' }, arrow, h('span', {}, d === null ? 'Finding you…' : far(d))), h('p', { class: 'dim' }, 'Follow your own route. The arrow only points at the stop, with north up.'), h('div', { class: 'row' }, btn('End ride', stopRide)));
      return;
    }
    if (!T.home) { put('panel', h('h2', {}, 'Where is your camp?'), h('p', {}, 'Move the map until the middle of the screen is where you want it, or tap Find me.'), h('p', { class: 'dim' }, 'Your position stays on this device. Map pictures come from OpenStreetMap, so it can see which area you look at.'), h('div', { class: 'row' }, btn('Put the camp here', () => { if (at.z < 12) { toast('Zoom in closer first.'); return; } T.home = { lat: at.lat, lon: at.lon }; G.save(); draw(); panel(); }, { class: 'go' }))); return; }
    const p = picked?.id && (T.landmarks.find((l) => l.id === picked.id) ?? T.rides.find((r) => r.id === picked.id));
    if (!p) { put('panel', T.landmarks.length || T.rides.length ? null : h('p', {}, 'Nothing on your map yet. Tap Add to mark a real landmark or bring in a bike route.')); return; }
    if (p.stops) {
      const reached = L.reachedStop(p);
      put('panel', h('h2', {}, p.name), h('p', { class: 'dim' }, `${far(p.length)}, ${p.stops.filter((s) => s.done).length} of ${p.stops.length} stops cleared.`), h('div', { class: 'row' }, L.waitingStop(p) ? btn('Start riding', () => { T.riding = p.id; picked = null; music(null); G.save(); follow(true); awake(true); fit(p.points); panel(); }, { class: 'go' }) : null, reached ? btn('Play the stop you reached', () => play(reached, p.id), { class: 'go' }) : null, btn('Remove', () => remove(p))));
      return;
    }
    const d = me ? L.metres(me, p) : null, near = d !== null && d <= data.life.landmarks.reachMetres, e = L.encounterAt(data, G.game, p);
    put('panel', h('h2', {}, p.name), h('p', { class: 'dim' }, `${t(e.id)}.${d === null ? '' : ` ${far(d)} away.`}`), near || data.life.landmarks.playFromAnywhere ? null : h('p', {}, 'Get closer to go in.'), h('div', { class: 'row' }, btn('Go in', () => play(p), { class: 'go', disabled: !near && !data.life.landmarks.playFromAnywhere }), btn('Remove', () => remove(p))));
  }
  const play = (spot, ride = null) => { picked = null; G.fight((r) => r.visit(data, G.game, spot, ride)); };
  function stopRide() { town().riding = null; music('camp'); picked = null; awake(false); G.save(); draw(); panel(); }
  function remove(p) { sheet(`Remove ${p.name}?`, [h('p', {}, 'It comes off your map for good.'), h('div', { class: 'row' }, btn('Remove it', () => { const T = town(); T.landmarks = T.landmarks.filter((l) => l !== p); T.rides = T.rides.filter((r) => r !== p); picked = null; G.save(); closeSheet(); draw(); panel(); }, { class: 'alarm' }))]); }
  function nameSheet(title, ok) {
    const box = h('input', { type: 'text', maxlength: '40', 'aria-label': 'Name' }), done = () => { const v = box.value.trim(); if (!v) { box.focus(); return; } closeSheet(); ok(v); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); }); sheet(title, [box, h('div', { class: 'row' }, btn('Save', done, { class: 'go' }))]); box.focus();
  }
  function addRide(name, points) { const r = ask(() => L.addRide(data, G.game, { name, points })); if (!r) return; drawing = null; picked = r; G.save(); fit(r.points); panel(); }
  async function readGpx(file) {
    const doc = new DOMParser().parseFromString(await file.text(), 'application/xml'), all = [...doc.querySelectorAll('trkpt')], pts = (all.length ? all : [...doc.querySelectorAll('rtept')]).map((e) => ({ lat: Number(e.getAttribute('lat')), lon: Number(e.getAttribute('lon')) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180);
    if (doc.querySelector('parsererror') || pts.length < 2) { toast('That file has no route in it.'); return; }
    const gap = Math.ceil(pts.length / 600), thin = pts.filter((_, i) => i % gap === 0 || i === pts.length - 1);   // plenty for drawing, and keeps the save small
    nameSheet('Name this ride', (name) => addRide(name, thin));
  }
  function addSheet() {
    const file = h('input', { type: 'file', accept: '.gpx', onchange: (e) => { if (e.target.files[0]) { closeSheet(); readGpx(e.target.files[0]); } } });
    sheet('Add to your map', [h('h3', {}, 'A landmark'), h('p', {}, 'A real place you can get to safely: a park, a bridge, a statue.'), h('div', { class: 'row' }, btn('Mark the middle of the map', () => { const spot = { lat: at.lat, lon: at.lon }; nameSheet('What is this place called?', (name) => { picked = L.addLandmark(G.game, { ...spot, name }); G.save(); draw(); panel(); }); }, { class: 'go' })),
      h('h3', {}, 'A bike route'), h('p', {}, 'Only use routes you already know. The game puts stops on them and never sends you anywhere else.'), h('div', { class: 'row' }, h('label', { class: 'file' }, 'Open a GPX file', file), btn('Draw it on the map', () => { closeSheet(); drawing = []; picked = null; draw(); panel(); }))]);
  }
  function tap(x, y) { if (drawing) { drawing.push(fromXY(x, y)); } else picked = null; draw(); panel(); }

  return {
    enter() {
      if (!built) build(); $('town').hidden = false; $('world').hidden = true; picked = null; drawing = null;
      const T = town(); music(T.riding ? null : 'camp');           // no music on the bike, so the road can be heard
      if (T.home && at.first) { at.lat = T.home.lat; at.lon = T.home.lon; at.z = 15; } at.first = false;
      if (T.riding) { follow(true); awake(true); } draw(); panel();
    },
    leave() { $('town').hidden = true; $('world').hidden = false; document.body.classList.remove('nobar'); if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; } awake(false); },
    tap() {}, at, show: draw,
  };
}
