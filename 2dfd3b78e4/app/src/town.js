// The town screen: the real streets as a wasteland, on foot or by bike. Where the player is stays in this browser; the only
// thing sent out is the request for map data of the area on screen, to OpenFreeMap (terms: openfreemap.org/tos).
//   Walk: your character on the map, landmarks to enter, loot to pick up.
//   Bike: directions only. Nothing to tap on the move; loot in passing is counted and shown at the end.
//   Map:  the flat overview, for placing the camp, marking places, scanning and drawing routes.
import * as L from '../../game/src/life.js';
import { stage } from '../../game/src/settlement.js';
import { collect, isEmpty } from '../../game/src/sharing.js';
import { RuleError } from '../../game/src/errors.js';
import { createMap } from './map-view.js';
import { guide, readRoute, along, snap, tracker } from './map-guide.js';
import { dropClosed, findLandmarks, mergeLandmarks } from './map-scan.js';
import { around, canFlip, flip, fullLoot, keyOf, waitLeft } from './map-flip.js';
import { sign } from './map-textures.js';
import { bank, lootField, offset, tally } from './map-loot.js';
import { asRide, passing } from './map-routes.js';
import { care, facts, far, routeBook } from './town-routes.js';
import { music, sfx } from './sound.js';
import { $, bag, btn, closeSheet, h, put, sheet, toast, deny } from './ui.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const svg = (tag, props, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...kids); return e; };
const HERE = ['localhost', '127.0.0.1'].includes(location.hostname);   // on the PC, arrow keys stand in for GPS

// A plain arrow pointing somewhere, for finding the way back to the route.
const needle = (deg) => { const e = arrowFor(0); e.style.transform = `rotate(${Math.round(deg)}deg)`; return e; };
// A turn arrow: up the road, then off at the real angle of the turn. Beyond 160 degrees it is a hairpin.
function arrowFor(deg) {
  if (Math.abs(deg) >= 160) return svg('svg', { viewBox: '-50 -50 100 100', class: 'arrow', 'aria-hidden': 'true' }, svg('g', deg < 0 ? { transform: 'scale(-1 1)' } : {}, svg('path', { d: 'M-20 42V-12a20 20 0 0 1 40 0V14', fill: 'none', stroke: 'currentColor', 'stroke-width': 15 }), svg('path', { d: 'M20 38 2 12H38Z', fill: 'currentColor', stroke: 'currentColor', 'stroke-width': 4, 'stroke-linejoin': 'round' })));
  const a = Math.max(-165, Math.min(165, deg)) * Math.PI / 180, bent = Math.abs(deg) > 10, x = Math.sin(a), y = -Math.cos(a), reach = 25, e = bent ? [x * reach, y * reach] : [0, -30], n = [-y, x], tip = [e[0] + x * 13, e[1] + y * 13];
  return svg('svg', { viewBox: '-50 -50 100 100', class: 'arrow', 'aria-hidden': 'true' },
    svg('path', { d: `M0 40V0L${e.map((v) => v.toFixed(1)).join(' ')}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 15, 'stroke-linejoin': 'round' }),
    svg('path', { d: `M${[tip, [e[0] + n[0] * 19 - x * 5, e[1] + n[1] * 19 - y * 5], [e[0] - n[0] * 19 - x * 5, e[1] - n[1] * 19 - y * 5]].map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}Z`, fill: 'currentColor', stroke: 'currentColor', 'stroke-width': 4, 'stroke-linejoin': 'round' }));
}

export function townScreen(G) {
  const { data, t } = G;
  let cfg = null, M = null, starting = null, view = 'walk', me = null, real = false, watch = null, lock = null, drawing = null, picked = null, open = false, scanning = null, track = tracker(), loot = null, route = null, done = null, flash = null, box, guideBox, note, lootBox, credit, sweep, rider, awakeUntil = 0, hinted = false, found = false, book, side, dial, spotBtn, bikeCredit, bikeMap = false, trail = null, coin = null;
  const T = () => G.game.town, ask = (f) => { try { return f(); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); return null; } };
  const ride = () => T().rides.find((r) => r.id === T().riding) ?? null, hike = () => T().rides.find((r) => r.id === T().hiking) ?? null, trip = () => (T().trip ??= { metres: 0, got: {} });

  async function build() {
    cfg = await fetch(new URL('../../game/data/town.json', import.meta.url)).then((r) => { if (!r.ok) throw new Error(`town.json: ${r.status}`); return r.json(); });
    if (!document.querySelector('link[data-map]')) document.head.append(h('link', { rel: 'stylesheet', 'data-map': '1', href: new URL('./vendor/maplibre/maplibre-gl.css', import.meta.url).href }));
    loot = lootField(cfg.loot, data.junk);
    box = h('div', { class: 'land' }); lootBox = h('div', { class: 'finds' }); guideBox = h('div', { class: 'guide', hidden: true, role: 'status' }); note = h('p', { class: 'note', hidden: true }); sweep = h('div', { class: 'sweep', hidden: true, 'aria-hidden': 'true' });
    rider = h('div', { class: 'rider', 'aria-hidden': 'true' }, svg('svg', { viewBox: '-20 -20 40 40' }, svg('path', { d: 'M0-16 13 14 0 7-13 14Z' })));
    const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
    credit = h('p', { class: 'credit' }, a('https://openfreemap.org', 'OpenFreeMap'), ' ', a('https://www.openmaptiles.org/', '© OpenMapTiles'), ' Data from ', a('https://www.openstreetmap.org/copyright', 'OpenStreetMap'), ' ', h('button', { type: 'button', onclick: () => sheet('Where the map comes from', [
      h('p', {}, 'Streets, paths and buildings: ', a('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors'), ', served by ', a('https://openfreemap.org', 'OpenFreeMap'), ' in the ', a('https://www.openmaptiles.org/', 'OpenMapTiles'), ' form.'),
      h('p', {}, 'Hills: ', a('https://mapterhorn.com/attribution', 'Mapterhorn'), '. Places: ', a('https://www.wikidata.org/', 'Wikidata'), '.'),
      h('p', {}, 'Bike map: ', a('https://www.cyclosm.org/', 'CyclOSM'), ', hosted by ', a('https://www.openstreetmap.fr/', 'OpenStreetMap France'), '.'),
      h('p', {}, 'Building heights and some bike routes: Contains information licensed under the ', a('https://opendata.vancouver.ca/pages/licence/', 'Open Government Licence – Vancouver'), '.'),
      h('p', { class: 'dim' }, 'Your position stays on this device. OpenFreeMap and Mapterhorn can see which area of the map you look at, and so can OpenStreetMap France while the bike map is on.')]) }, 'All credits'));
    bikeCredit = h('span', { hidden: true }, ' Bike map ', a('https://www.cyclosm.org/', 'CyclOSM'), ', ', a('https://www.openstreetmap.fr/', 'OpenStreetMap France')); credit.append(bikeCredit);
    const draws = (d, more = {}) => svg('svg', { viewBox: '-24 -24 48 48', 'aria-hidden': 'true', ...more }, ...[d].flat());
    dial = h('div', { class: 'compass', role: 'img', 'aria-label': 'Compass' }, draws([svg('path', { d: 'M0-13 5.5 2H-5.5Z', fill: '#e2602c' }), svg('path', { d: 'M0 17 5.5 2H-5.5Z', fill: '#d9cdb6' }), (() => { const n = svg('text', { x: 0, y: -14.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: 'currentColor' }); n.textContent = 'N'; return n; })()]));
    spotBtn = h('button', { type: 'button', class: 'recentre', 'aria-label': 'Centre the map on me', onclick: recentre }, draws([svg('circle', { r: 8.5, fill: 'none', stroke: 'currentColor', 'stroke-width': 3 }), svg('circle', { r: 3, fill: 'currentColor' }), svg('path', { d: 'M0-16V-9M0 16V9M-16 0H-9M16 0H9', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round' })]));
    side = h('div', { class: 'side' }, dial, spotBtn);
    put('town', box, h('div', { class: 'dust', 'aria-hidden': 'true' }), h('div', { class: 'cross', 'aria-hidden': 'true' }), lootBox, rider, sweep, guideBox, note, side, credit);
    book = routeBook($('town'), { from: spot, onPick: pickTrip, onClose: () => { book.hide(); panel(); } });
    const from = T().home ?? cfg.opensAt;
    M = await createMap(box, { town: cfg, at: from, onTap: tap, onDrag: tools, onSwipe: swiped });
    const place = () => { placeLoot(); placeRider(); placeDial(); }; M.onMoved = place; M.map.on('move', place); M.map.on('idle', place);
    if (location.hash === '#debug') G.map = M;
    if (HERE) keys();
    await M.ready;
  }
  // Back to the player. On foot and on the bike the map then keeps following; in the overview it just goes there.
  function recentre() {
    awakeUntil = performance.now() + 6000; if (watch === null && !(HERE && real)) locate();
    if (view === 'plan') { const p = me ?? T().home; if (p) M.lookAt(p, 16); } else M.recentre(); tools();
  }
  function placeDial() { const b = M.map.getBearing(); dial.firstChild.style.transform = `rotate(${(-b).toFixed(1)}deg)`; dial.setAttribute('aria-label', `Compass. The top of the screen is ${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((b + 360) % 360) / 45) % 8]}`); }
  const homeName = () => t(stage(data, G.game.settlement));      // Camp, Settlement or Town. The pin itself stays the same size at every stage.
  const spot = () => me ?? T().home ?? M?.focus() ?? null;

  function show(v, more = {}) {                                // walk, bike or plan
    view = v; $('town').className = v; M.setMode(v, { ...(v !== 'plan' && !me && T().home ? { centre: T().home } : {}), ...more }); person(); draw(); panel();
  }
  const person = () => M.setMe(real ? { ...me } : T().home ? offset(T().home, 5, -7) : null, G.game.party[0].weapons.filter((w) => data.weapons[w].kind === 'ranged').concat(G.game.party[0].weapons.filter((w) => data.weapons[w].kind !== 'ranged')));

  // ---- what is on the map
  function draw() {
    if (!M) return; const g = T(), R = ride() ?? (view === 'walk' ? hike() : null), plan = view === 'plan', reach = data.life.landmarks.reachMetres, on = R ?? (picked?.stops ? picked : null), pins = [];
    if (g.home) pins.push({ ...g.home, id: 'camp', icon: 'camp', label: homeName(), sort: 0 });
    if (!drawing && view !== 'bike') for (const l of g.landmarks) pins.push({ id: l.id, lat: l.lat, lon: l.lon, icon: l.type ?? 'own', label: l.name, sort: picked?.id === l.id ? 1 : l.type ? 4 : 2, faded: !canFlip(cfg.flip, g.flips, l), near: picked?.id === l.id || (me && L.metres(me, l) <= reach) });
    if (!drawing && on) on.stops.forEach((s, i) => pins.push({ id: s.id, lat: s.lat, lon: s.lon, icon: `stop-${i + 1}`, sort: 1, faded: s.done || s.reached }));
    M.setPins(pins); M.setMarks(g.landmarks); M.setDraft(drawing);
    const rides = drawing ? [] : R ? [R] : plan ? (picked?.tour ? [picked] : g.rides) : on ? [on] : [];
    M.setRides(rides.map((r) => ({ id: r.id, points: r.points, on: r === on, done: R === r && done !== null && route ? [...route.pts.filter((_, i) => route.at[i] < done), along(route, done)] : null })));
  }
  function placeLoot() {
    if (!M || !loot) return; const foot = view === 'walk';
    lootBox.hidden = !foot || !loot.list.length; if (lootBox.hidden) return;
    const have = new Map([...lootBox.children].map((e) => [e.dataset.id, e]));
    for (const l of loot.list) { let e = have.get(l.id); have.delete(l.id); if (!e) { e = h('button', { type: 'button', class: 'find', 'aria-label': t(l.type), 'data-id': l.id, onclick: () => grab(l) }, picture(l.type)); lootBox.append(e); } const [x, y] = M.toScreen(l); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; e.classList.toggle('near', Boolean(spot() && L.metres(spot(), l) <= cfg.loot.reachMetres)); }
    for (const e of have.values()) e.remove();
  }
  function placeRider() {
    rider.hidden = view !== 'bike' && !(view === 'plan' && real); const p = M?.shown ?? me; if (rider.hidden || !p) return;
    const [x, y] = M.toScreen(p); rider.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${((track.dir ?? M.map.getBearing()) - M.map.getBearing()).toFixed(0)}deg)`;
  }
  // On the move the buttons get out of the way, so a bump cannot end the ride. Tapping the screen brings them back for a moment.
  const quiet = () => $('town').classList.toggle('moving', view === 'bike' && track.speed >= 1 && performance.now() > awakeUntil);
  function picture(type) { const id = [type, `${type}_a`].find((n) => M.art.sprites[n]), c = h('canvas', { width: 84, height: 84 }), s = M.art.sprites[id]; if (s) { const [x, y, w, hh] = s.at, k = Math.min(84 / w, 84 / hh); c.getContext('2d').drawImage(M.art.canvas, x, y, w, hh, (84 - w * k) / 2, 84 - hh * k, w * k, hh * k); } return c; }
  // Everything found on the map goes into the pack as far as it fits (game/src/sharing.js). Says what was taken and whether anything had to stay behind.
  const carry = (found) => { const r = collect(data, G.game, { materials: found }); return { got: r.took.materials, full: !isEmpty(r.left) }; };
  function grab(l) {
    if (!loot.pick(spot(), l.id)) { toast('Get closer to pick that up.'); return; }
    sfx('search'); const r = cfg.loot.test ? { got: l.gives } : carry(l.gives); if (!cfg.loot.test) G.save(); toast(`${t(l.type)}: ${bag(r.got)}${r.full ? ` ${t('pack_full')}` : ''}`); placeLoot();
  }

  // ---- flipping a place for a quick share of its loot (map-flip.js)
  const places = () => [...T().landmarks, ...((ride() ?? hike())?.tour ? (ride() ?? hike()).stops : [])];
  function flipNow(s) {                                        // does it and puts it in the pack, without a word
    const f = flip(cfg.flip, fullLoot(data, G.game, s)); (T().flips ??= {})[keyOf(s)] = Date.now(); return { heads: f.heads, ...carry(f.got) };
  }
  function swiped(id) {
    const s = places().find((x) => x.id === id), from = spot(); if (!s || scanning || drawing || coin) return;
    if (!from || L.metres(from, s) > data.life.landmarks.reachMetres) { toast(`Get closer to ${s.name ?? 'it'} first.`); return; }
    if (!canFlip(cfg.flip, T().flips, s)) { toast(`You can flip this one again in ${waitLeft(cfg.flip, T().flips, s)} min.`); return; }
    const f = flipNow(s); G.save(); picked = null; spin(s, f); panel();
  }
  function spin(s, f) {                                        // the icon turns over like a coin, then shows what it gave
    const face = (c) => { const e = h('canvas', { width: 88, height: 84 }); e.getContext('2d').putImageData(c, 0, 0); return e; }, [x, y] = M.toScreen(s);
    coin = h('div', { class: `coin ${f.heads ? 'heads' : 'tails'}`, role: 'status', style: `left:${x}px;top:${y}px` },
      h('div', { class: 'turn' }, face(sign(cfg.kinds[s.type] ? s.type : 'own', { edge: cfg.look.leaf, face: '#3c4329' })), face(sign('own', { text: ' ', edge: cfg.look.rust }))),
      h('p', { style: `margin-left:${Math.max(118, Math.min(innerWidth - 118, x)) - x}px` }, h('b', {}, f.heads ? 'Heads' : 'Tails'), Object.keys(f.got).length ? h('span', {}, bag(f.got)) : null, f.full ? h('span', { class: 'full' }, t('pack_full')) : null));
    lootBox.after(coin); sfx('search'); draw(); const mine = coin; setTimeout(() => { mine.remove(); if (coin === mine) coin = null; }, 3600);
  }
  // On the bike every place within a block flips by itself while you are moving. Nothing is shown until the ride is over.
  function flipPassing(moving) {
    if (moving < cfg.loot.movingMetresPerSecond) return; const was = trip();
    for (const s of around(places(), me, cfg.loot.blockMetres)) { if (!canFlip(cfg.flip, T().flips, s)) continue; const f = flipNow(s); bank(was.got, f.got); if (f.full) was.full = true; (was.flips ??= []).push({ name: s.name ?? 'A stop', heads: f.heads }); }
  }

  // ---- where the player is
  function fix(p) {
    me = { lat: p.lat, lon: p.lon, good: p.good }; const first = !real; real = true;
    const d = track.add({ ...p, time: p.time ?? performance.now() }), moving = track.speed; me.dir = track.dir;
    loot.moved(me, d);
    if (view === 'bike' && T().riding) {
      trip().metres += d; const got = loot.pass(me, moving);
      if (got.length) { const sum = tally(got), r = cfg.loot.test ? { got: sum } : carry(sum); bank(trip().got, r.got); if (r.full) trip().full = true; }
      if (d) flipPassing(moving);
      arrive(); if (d) G.save(); steer(); quiet();
    }
    if (view === 'walk' && hike()) passBy();
    M.setMe({ ...me });
    if (first) { M.recentre(); draw(); } else if (d && view === 'walk') draw();
    if (view !== 'bike' && !$('sheet').contains(document.activeElement)) panel(); placeLoot();
  }
  function locate() {
    if (!('geolocation' in navigator)) { toast('This browser cannot tell where you are.'); return; }
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    let first = true;
    watch = navigator.geolocation.watchPosition((p) => {
      fix({ lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed, heading: p.coords.heading, good: p.coords.accuracy, time: p.timestamp });
      found = true; if (first) { first = false; if (view === 'plan') M.lookAt(me, 17); awake(true); }
    }, (e) => toast(e.code === 1 ? 'Location is switched off for this page. You can still move the map by hand.' : 'Cannot find you right now.'), { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }
  async function awake(on) { try { if (on && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); else { await lock?.release(); lock = null; } } catch { lock = null; } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && open && (real || G.game?.town.riding)) awake(true); });   // the browser lets go of it whenever the page is hidden
  function keys() {                                            // PC only: arrow keys walk or ride, so the map can be tried without GPS
    const down = new Set(), way = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    addEventListener('keydown', (e) => { if (way[e.key] && open && view !== 'plan' && $('sheet').hidden && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); down.add(e.key); } });
    addEventListener('keyup', (e) => down.delete(e.key)); addEventListener('blur', () => down.clear());
    setInterval(() => {
      if (!open || !down.size || !spot()) return; const [x, y] = [...down].reduce((s, k) => [s[0] + way[k][0], s[1] + way[k][1]], [0, 0]); if (!x && !y) return;
      const a = Math.atan2(x, y) + M.map.getBearing() * Math.PI / 180, v = view === 'bike' ? 8 : 5, s = v * .25, p = spot();
      fix({ lat: p.lat + Math.cos(a) * s / 110540, lon: p.lon + Math.sin(a) * s / (111320 * Math.cos(p.lat * Math.PI / 180)), speed: v, heading: (a * 180 / Math.PI + 360) % 360, good: 3 });
    }, 250);
  }
  let pretend = null;
  function pretendRide() {                                     // PC only: rides the chosen route by itself
    clearInterval(pretend); if (!route) return; let d = Math.max(0, done ?? 0), was = along(route, d); const r = T().riding;
    pretend = setInterval(() => { if (!open || T().riding !== r || d >= route.length) { clearInterval(pretend); return; } d = Math.min(route.length, d + 7 * .5); const p = along(route, d), q = along(route, Math.min(route.length, d + 6)); fix({ ...p, speed: 7, heading: d < route.length ? L.heading(p, q) : track.dir, good: 4 }); was = p; }, 500);
  }

  // ---- riding
  function arrive() {
    const r = ride(), s = r && (r.tour ? passing(r, me, route && snap(route, me, done), data.life.rides.stopMetres) : [L.waitingStop(r)].find((x) => x && L.metres(me, x) <= data.life.rides.stopMetres));
    if (s) { s.reached = true; flash = { text: s.name ?? `Stop ${r.stops.indexOf(s) + 1} reached`, until: performance.now() + 6000 }; G.save(); draw(); sfx('whistle', { vary: 0 }); navigator.vibrate?.([300, 120, 300]); }
  }
  // On foot there is time to read, so each place opens as you get to it.
  function passBy() {
    const r = hike(); if (trail?.id !== r.id) trail = { id: r.id, route: readRoute(r.points) };
    const s = passing(r, me, snap(trail.route, me), data.life.landmarks.reachMetres); if (!s || !$('sheet').hidden) return;
    s.reached = true; G.save(); draw(); panel(); sfx('whistle', { vary: 0 }); navigator.vibrate?.([300, 120, 300]);
    sheet(s.name, [...about(s), h('div', { class: 'row' }, btn('Go in', () => { closeSheet(); play(s, r.id); }, { class: 'go' }), btn('Walk on', closeSheet))]);
  }
  const about = (s) => [s.fact ? h('p', {}, s.fact) : null, s.credit ? h('p', { class: 'dim' }, s.credit) : null, s.page ? h('p', {}, h('a', { href: s.page, target: '_blank', rel: 'noopener' }, 'Read more about it')) : null].filter(Boolean);
  function steer() {
    guideBox.hidden = view !== 'bike'; if (guideBox.hidden) { note.hidden = true; return; }
    const r = ride(), big = (arrow, dist, words, cls = '') => { guideBox.className = `guide ${cls}`; guideBox.replaceChildren(...[arrow, h('div', {}, h('b', {}, dist), h('span', {}, words))].filter(Boolean)); };
    note.hidden = !(flash && performance.now() < flash.until); if (!note.hidden) note.textContent = flash.text;   // below the directions, never over them
    if (!r || !route) { big(null, far(trip().metres), 'Free ride'); return; }
    if (!me) { big(null, 'Finding you…', r.name); return; }
    const g = guide(route, me, done, { offMetres: cfg.bike.offRouteMetres }), facing = track.dir ?? g.ahead ?? 0;
    if (g.along !== done) { const jump = done === null || Math.abs(g.along - done) > 15; if (jump) { done = g.along; draw(); } }
    if (g.state === 'end') big(null, 'You are there', 'End of the route', 'good');
    else if (g.state === 'off') big(needle(((g.towards - facing + 540) % 360) - 180), far(g.off), 'Back to your route', 'off');
    else if (!g.turn) big(arrowFor(0), far(g.left), 'Straight on to the end');
    else {
      const name = g.turn.street ??= M.streetNear(along(route, Math.min(route.length, g.turn.at + 25)), g.turn.out), soon = g.toTurn < 25, act = { 'turn back': 'Turn back', straight: 'Straight on', 'slight left': 'Bear left', 'slight right': 'Bear right', 'sharp left': 'Sharp left', 'sharp right': 'Sharp right' }[g.turn.name] ?? cap(g.turn.name);
      if (g.toTurn > 400) big(arrowFor(0), far(g.toTurn), `Straight on, then ${act.toLowerCase()}`); else big(arrowFor(g.turn.angle), soon ? 'Now' : far(g.toTurn), `${act}${name ? ` onto ${name}` : ''}`, soon ? 'now' : '');
    }
  }
  function setRoute(r) { T().riding = r ? r.id : 'free'; route = r ? readRoute(r.points) : null; done = null; picked = null; G.save(); draw(); steer(); panel(); }
  function startBike(r = null) {
    T().trip = { metres: 0, got: {} }; track = tracker(); music(null); flash = null; setRoute(r); show('bike'); if (watch === null && !HERE) locate(); awake(true);
    if (r && !real && HERE) { const p = r.points[0]; M.setMe({ ...p }); M.map.jumpTo({ center: [p.lon, p.lat] }); }
    steer(); if (me) fix({ ...me, speed: 0, heading: track.dir });
  }
  function endRide(then = 'walk') {
    const g = T(), r = ride(), was = trip(), ready = r?.stops.filter((s) => s.reached && !s.done) ?? []; clearInterval(pretend);
    g.riding = null; g.trip = null; route = null; done = null; guideBox.hidden = note.hidden = true; music('camp'); G.save(); show(then);
    const got = Object.entries(was.got);
    sheet('Ride over', [h('p', { class: 'tall' }, far(was.metres)), h('h3', {}, 'Picked up on the way'), got.length ? h('ul', { class: 'haul' }, got.map(([k, n]) => h('li', {}, h('b', {}, String(n)), ` ${k}`))) : h('p', { class: 'dim' }, 'Nothing this time.'), was.full ? h('p', {}, 'Your pack was full, so some of it had to stay behind.') : null,
      was.flips?.length ? [h('h3', {}, 'Places you passed'), h('ul', { class: 'flips' }, was.flips.map((f) => h('li', {}, h('span', {}, f.name), h('b', { class: f.heads ? 'good' : 'dim' }, f.heads ? 'Heads' : 'Tails'))))] : null,
      ready.length ? [h('h3', {}, 'Where you have been'), ready.map((s) => h('div', { class: 'seen' }, s.name ? h('b', {}, s.name) : null, s.name ? about(s) : null, btn(s.name ? 'Go in' : `Play stop ${r.stops.indexOf(s) + 1}`, () => { closeSheet(); play(s, r.id); }, { class: 'go' })))] : null]);
  }

  // ---- the scan
  async function scan(centre) {
    if (scanning) return; scanning = { n: 0 }; sweep.hidden = false; picked = null; panel();
    try {
      const { spots, areas } = await M.survey(centre, cfg.scan.withinMetres), g = T(), gone = new Set(g.removed ?? []);
      const found = findLandmarks({ spots, areas, centre, within: cfg.scan.withinMetres, kinds: cfg.kinds, keepOut: cfg.scan.keepOut, closed: cfg.closed, nameFor: (k) => cfg.kinds[k].name }).filter((l) => !gone.has(l.id)), fresh = mergeLandmarks(g, found);
      g.scanned = [...(g.scanned ?? []), { lat: +centre.lat.toFixed(4), lon: +centre.lon.toFixed(4), found: fresh.length }]; G.save(); sfx('arrival', { vary: 0 });
      const count = {}; for (const l of fresh) count[l.type] = (count[l.type] ?? 0) + 1;
      scanning = null; sweep.hidden = true; draw(); panel();
      sheet(fresh.length ? `${fresh.length} landmarks found` : 'Nothing new here', [h('p', {}, fresh.length ? 'They are on your map now, each where it really stands.' : 'Every landmark around here is already on your map.'), fresh.length ? h('ul', { class: 'haul' }, Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, n]) => h('li', {}, h('b', {}, String(n)), ` ${cfg.kinds[k].name}`))) : null, h('div', { class: 'row' }, btn('Look around', closeSheet, { class: 'go' }))]);
    } catch (e) { console.error(e); toast('The scan did not finish. Check your connection and try again.'); } finally { scanning = null; sweep.hidden = true; if (open) panel(); }
  }

  // ---- words and buttons
  function tools() {
    const g = T(); side.hidden = Boolean(scanning) || book.open; bikeCredit.hidden = !(bikeMap && view === 'plan'); spotBtn.classList.toggle('away', M ? !M.following && view !== 'plan' : false);
    side.replaceChildren(dial, spotBtn, ...(view === 'bike' ? [] : [btn('+', () => M.map.zoomIn(), { 'aria-label': 'Zoom in' }), btn('−', () => M.map.zoomOut(), { 'aria-label': 'Zoom out' })]), ...(view === 'plan' ? [btn('Bike map', () => { bikeMap = !bikeMap; M.setBikeMap(bikeMap); if (bikeMap) toast('Bike paths drawn by CyclOSM. OpenStreetMap France serves it, so it can see the area you look at.'); tools(); }, { class: 'words', 'aria-pressed': String(bikeMap) })] : []));
    const trips = g.home ? btn('Rides and hikes', openBook) : null;
    put('bar', book.open || drawing || scanning || view === 'bike' || picked?.tour ? [] : view === 'plan' ? [g.home ? btn('Back', () => show('walk')) : btn(homeName(), () => G.go('camp')), btn('Find me', () => { locate(); if (me) M.lookAt(me, 16); }), g.home ? btn('Scan', () => scan(M.focus())) : null, g.home ? btn('Add', addSheet) : null, trips]
      : [btn(homeName(), () => G.go('camp')), btn('Map', () => show('plan')), trips, watch === null && !real ? btn('Find me', recentre) : null]);
    document.body.classList.toggle('nobar', !$('bar').children.length);
  }
  const swap = () => h('div', { class: 'swap', role: 'group', 'aria-label': 'How you are travelling' }, [['walk', 'Walk'], ['bike', 'Bike']].map(([v, name]) => btn(name, () => { if (view === v) return; if (v === 'bike') startBike(picked?.stops ? picked : null); else if (T().riding) endRide(); else show('walk'); }, { 'aria-pressed': String(view === v) })));
  function panel() {
    if (!open || !M) return; const g = T();
    if (book.open) { put('top'); put('panel'); tools(); return; }
    put('top', g.home && !drawing && !scanning && !picked?.tour ? swap() : null, view === 'bike' ? null : btn('Menu', G.menu, { class: 'right' })); tools();
    if (scanning) { put('panel', h('h2', {}, 'Scanning the area'), h('p', { class: 'dim' }, 'Looking through the open map for real places near you.')); return; }
    if (drawing) {
      const len = drawing.slice(1).reduce((s, p, i) => s + L.metres(drawing[i], p), 0);
      put('panel', h('h2', {}, 'Draw a ride'), h('p', { class: 'dim' }, `Tap along roads and paths you already know are good to ride. Green dashes are marked bike routes. ${far(len)} so far.`), h('div', { class: 'row' }, btn('Undo', () => { drawing.pop(); draw(); panel(); }, { disabled: !drawing.length }), btn('Cancel', () => { drawing = null; draw(); panel(); }), btn('Finish', () => nameSheet('Name this ride', (name) => addRide(name, drawing)), { class: 'go', disabled: drawing.length < 2 }))); return;
    }
    if (view === 'bike') { steer(); put('panel', h('div', { class: 'row riding' }, btn(ride() ? 'Change route' : 'Choose a route', routeSheet), HERE && ride() ? btn('Pretend to ride', pretendRide) : null, btn('End ride', () => endRide(), { class: 'alarm' }))); return; }
    if (!g.home) { put('panel', h('h2', {}, `Where is your ${homeName().toLowerCase()}?`), h('p', {}, 'Tap Find me, or move the map until the cross is where you want it.'), h('p', { class: 'dim' }, 'Your position stays on this device. The map comes from OpenFreeMap and the hills from Mapterhorn, so both can see which area you look at.'), h('div', { class: 'row' }, btn(`Put your ${homeName().toLowerCase()} here`, () => { if (M.map.getZoom() < 12) { toast('Zoom in closer first.'); return; } g.home = M.focus(); G.save(); show('walk', { centre: g.home }); }, { class: 'go' }))); return; }
    if (!g.scanned && !picked) { put('panel', h('h2', {}, 'What is out there?'), h('p', {}, `Scan the streets around your ${homeName().toLowerCase()} for real places: monuments, parks, old stores. Each one goes on your map.`), h('div', { class: 'row' }, btn('Scan the area', () => scan(spot()), { class: 'go' }))); return; }
    if (picked?.tour && !g.rides.includes(picked)) { tripPanel(picked); return; }
    if (view === 'walk' && hike() && !picked) { hikePanel(hike()); return; }
    const p = picked?.id && (g.landmarks.find((l) => l.id === picked.id) ?? g.rides.find((r) => r.id === picked.id));
    if (!p) { put('panel'); return; }
    if (p.stops) {
      const reached = L.reachedStop(p);
      put('panel', h('h2', {}, p.name), h('p', { class: 'dim' }, `${far(p.length)}, ${p.stops.filter((s) => s.done).length} of ${p.stops.length} stops cleared.`), h('div', { class: 'row' }, p.kind === 'hike' ? btn('Walk it', () => { picked = null; T().hiking = p.id; G.save(); show('walk'); }, { class: 'go' }) : btn('Ride it', () => startBike(p), { class: 'go' }), reached ? btn('Play the stop you reached', () => play(reached, p.id), { class: 'go' }) : null, btn('Remove', () => remove(p)))); return;
    }
    const d = real ? L.metres(me, p) : null, near = d !== null && d <= data.life.landmarks.reachMetres, any = data.life.landmarks.playFromAnywhere, e = L.encounterAt(data, G.game, p), kind = cfg.kinds[p.type]?.name;
    put('panel', h('h2', {}, p.name), h('p', { class: 'dim' }, `${kind && kind !== p.name ? `${kind}. ` : ''}${t(e.id)}.${d === null ? '' : ` ${far(d)} away.`}`), about(p), near || any ? null : h('p', {}, 'Get closer to go in.'), canFlip(cfg.flip, g.flips, p) ? h('p', {}, 'In a hurry? Swipe its icon to flip it for a share of the loot.') : h('p', { class: 'dim' }, `You can flip it again in ${waitLeft(cfg.flip, g.flips, p)} min.`), h('div', { class: 'row' }, btn('Go in', () => play(p), { class: 'go', disabled: !near && !any }), btn('Flip it', () => swiped(p.id), { disabled: !near || !canFlip(cfg.flip, g.flips, p) }), btn('Remove', () => remove(p)), btn('Close', () => { picked = null; draw(); panel(); })));
  }
  // ---- rides and hikes that come with the game
  const openBook = () => { picked = null; draw(); book.show().catch((e) => { console.error(e); book.hide(); toast('The list would not open. Check your connection.'); panel(); }); panel(); };
  function pickTrip(r) { book.hide(); picked = r; if (view !== 'plan') show('plan'); else { draw(); panel(); } M.fit(r.points, innerHeight * .46 + 40); }
  function tripPanel(r) {
    put('panel', h('h2', {}, r.name), h('p', { class: 'sum' }, `${r.kind === 'ride' ? 'Ride' : 'Hike'}, ${facts(r)}.${r.away === null ? '' : ` Starts ${far(r.away)} from you.`}`), h('p', { class: 'dim' }, care(r)),
      h('div', { class: 'row' }, btn(r.kind === 'ride' ? 'Start this ride' : 'Start this hike', () => begin(r), { class: 'go' }), btn('Back to the list', () => { picked = null; draw(); openBook(); })),
      h('ol', { class: 'stops' }, r.stops.map((s) => h('li', {}, h('b', {}, s.name), h('span', { class: 'sum' }, `${s.along < 30 ? 'At the start' : `${far(s.along)} along`}${s.off > 120 ? `, ${far(s.off)} off the path` : ''}`), s.fact ? h('span', {}, s.fact) : null, s.credit ? h('span', { class: 'dim' }, s.credit) : null))));
  }
  function begin(r) {                                          // it joins your own rides, with the real places as its stops
    const g = T(); let mine = g.rides.find((x) => x.tour === r.id);
    if (!mine) { mine = ask(() => L.addRide(data, G.game, { name: r.name, points: r.points })); if (!mine) return; }
    if (!mine.stops.some((s) => s.done || s.reached) || mine.stops.every((s) => s.reached || s.done)) Object.assign(mine, asRide(r));
    picked = null; G.save(); if (r.kind === 'ride') { startBike(mine); return; }
    g.hiking = mine.id; G.save(); if (watch === null && !HERE) locate(); awake(true); show('walk');
  }
  function hikePanel(r) {
    const s = r.stops.find((x) => !x.reached), from = spot();
    put('panel', h('h2', {}, s ? s.name : r.name), h('p', { class: 'sum' }, s ? `Next on ${r.name}${from ? `, ${far(L.metres(from, s))} away` : ''}.` : 'You have been to every place on this hike.'), h('div', { class: 'row' }, btn('See the whole hike', () => { picked = r; show('plan'); M.fit(r.points, 300); }), btn('End hike', () => { T().hiking = null; G.save(); awake(false); draw(); panel(); }, { class: 'alarm' })));
  }
  const play = (place, rideId = null) => { picked = null; G.fight((r) => r.visit(data, G.game, place, rideId)); };
  function remove(p) { sheet(`Remove ${p.name}?`, [h('p', {}, 'It comes off your map for good.'), h('div', { class: 'row' }, btn('Remove it', () => { const g = T(); if (p.source === 'osm') (g.removed ??= []).push(p.id); if (g.hiking === p.id) g.hiking = null; g.landmarks = g.landmarks.filter((l) => l !== p); g.rides = g.rides.filter((r) => r !== p); picked = null; G.save(); closeSheet(); draw(); panel(); }, { class: 'alarm' }))]); }
  function nameSheet(title, ok) {
    const name = h('input', { type: 'text', maxlength: '40', 'aria-label': 'Name' }), go = () => { const v = name.value.trim(); if (!v) { name.focus(); return; } closeSheet(); ok(v); };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); sheet(title, [name, h('div', { class: 'row' }, btn('Save', go, { class: 'go' }))]); name.focus();
  }
  function addRide(name, points) { const r = ask(() => L.addRide(data, G.game, { name, points })); if (!r) return; drawing = null; picked = r; G.save(); draw(); M.fit(r.points); panel(); }
  async function readGpx(file) {
    const doc = new DOMParser().parseFromString(await file.text(), 'application/xml'), all = [...doc.querySelectorAll('trkpt')], pts = (all.length ? all : [...doc.querySelectorAll('rtept')]).map((e) => ({ lat: Number(e.getAttribute('lat')), lon: Number(e.getAttribute('lon')) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 85 && Math.abs(p.lon) <= 180);
    if (doc.querySelector('parsererror') || pts.length < 2) { toast('That file has no route in it.'); return; }
    const gap = Math.ceil(pts.length / 1500), thin = pts.filter((_, i) => i % gap === 0 || i === pts.length - 1);   // enough to keep every turn, and keeps the save small
    if (view !== 'plan') show('plan'); nameSheet('Name this ride', (name) => addRide(name, thin));
  }
  const gpxButton = () => h('label', { class: 'file' }, 'Open a GPX file', h('input', { type: 'file', accept: '.gpx', onchange: (e) => { if (e.target.files[0]) { closeSheet(); readGpx(e.target.files[0]); } } }));
  const drawButton = () => btn('Draw it on the map', () => { closeSheet(); if (T().riding) { T().riding = null; T().trip = null; route = null; guideBox.hidden = true; } picked = null; drawing = []; show('plan', { centre: spot(), zoom: 15.5 }); });
  function routeSheet() {
    const list = T().rides.filter((r) => r.kind !== 'hike');
    sheet('Choose a route', [list.length ? h('div', { class: 'list' }, list.map((r) => h('button', { type: 'button', onclick: () => { closeSheet(); setRoute(r); } }, h('div', { class: 'item' }, h('b', {}, r.name), h('span', {}, far(r.length)))))) : h('p', { class: 'dim' }, 'No routes yet.'),
      h('div', { class: 'row' }, btn('See all rides and hikes', () => { closeSheet(); if (T().riding) { T().riding = null; T().trip = null; route = null; done = null; guideBox.hidden = note.hidden = true; } show('plan'); openBook(); })), ride() ? h('div', { class: 'row' }, btn('Ride without a route', () => { closeSheet(); setRoute(null); })) : null, h('h3', {}, 'Add one'), h('div', { class: 'row' }, gpxButton(), drawButton())]);
  }
  function addSheet() {
    sheet('Add to your map', [h('h3', {}, 'A landmark'), h('p', {}, 'A real place you can get to safely: a park, a bridge, a statue.'), h('div', { class: 'row' }, btn('Mark the cross on the map', () => { const c = M.focus(); nameSheet('What is this place called?', (name) => { picked = L.addLandmark(G.game, { ...c, name }); G.save(); draw(); panel(); }); }, { class: 'go' })),
      h('h3', {}, 'A bike route'), h('p', {}, 'Only use routes you already know. The game puts stops on them and never sends you anywhere else.'), h('div', { class: 'row' }, gpxButton(), drawButton())]);
  }
  function tap(e) {
    if (book.open || picked?.tour && !T().rides.includes(picked)) return;
    if (view === 'bike') { awakeUntil = performance.now() + 6000; quiet(); return; }
    if (scanning) return;
    if (drawing) { drawing.push({ lat: e.lat, lon: e.lon }); draw(); panel(); return; }
    const g = T(); if (e.id === 'camp') { G.go('camp'); return; }
    picked = e.id ? g.landmarks.find((l) => l.id === e.id) ?? null : null;
    if (!picked && view === 'plan' && !e.id) picked = g.rides.find((r) => r.points.some((p) => Math.hypot(...M.toScreen(p).map((v, i) => v - [e.x, e.y][i])) < 18)) ?? null;
    draw(); panel();
  }

  return {
    async enter() {
      open = true; $('town').hidden = false; $('world').hidden = true; picked = null; drawing = null; put('top'); put('bar'); put('panel', M ? null : h('p', {}, 'Unfolding the map…')); document.body.classList.add('nobar');
      const g = T(); music(g.riding ? null : 'camp');            // no music on the bike, so the road can be heard
      try { await (starting ??= build()); } catch (e) { console.error(e); starting = null; if (open) put('panel', h('h2', {}, 'The map would not open'), h('p', {}, 'Check your connection, then try again.'), h('div', { class: 'row' }, btn('Try again', () => this.enter(), { class: 'go' }), btn(homeName(), () => G.go('camp')))); return; }
      if (dropClosed(g, cfg.closed)) G.save();                    // pins from before a place was closed
      if (!open) return; M.start();
      if (g.riding) { const r = ride(); route = r ? readRoute(r.points) : null; show('bike'); locate(); awake(true); }
      else if (g.home) show('walk', me ? {} : { centre: g.home }); else show('plan', { zoom: cfg.opensAt.zoom, centre: cfg.opensAt });
      if (HERE && !real && !hinted && g.home) { hinted = true; toast('On this PC, the arrow keys move you.'); }
      if (watch === null && !g.riding && found) locate();        // already allowed this visit
      else if (watch === null && !g.riding) navigator.permissions?.query({ name: 'geolocation' }).then((s) => { if (s.state === 'granted' && open) locate(); }).catch(() => {});
    },
    leave() { open = false; book?.hide(); M?.stop(); $('town').hidden = true; $('world').hidden = false; document.body.classList.remove('nobar'); clearInterval(pretend); if (watch !== null) { navigator.geolocation.clearWatch(watch); watch = null; } awake(false); },
    tap() {},
  };
}
