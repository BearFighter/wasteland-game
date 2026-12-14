// The "Rides and hikes" page: every built-in trip with how far away it starts, how long it is, the climb, and what you will see.
import { $, btn, h } from './ui.js';
import { arrange, unpack } from './map-routes.js';

const svg = (tag, props, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) e.setAttribute(k, v); e.append(...kids); return e; };
export const far = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
export const facts = (r) => [far(r.metres) + (r.loop ? ' loop' : ' one way'), r.up >= 15 ? `${r.up} m up` : 'flat', r.steep ? 'steep' : null].filter(Boolean).join(', ');
export const care = (r) => (r.kind === 'ride' ? 'Follow the signs on the road, not the game. Paths can be closed.' : r.top > 500 ? 'High ground. Check for snow, weather and closures before you go.' : 'Check the trail is open before you go.');

function shape(r) {                                            // the line of the trip, north up
  const k = Math.cos(r.points[0].lat * Math.PI / 180), P = r.points.map((p) => [p.lon * k, -p.lat]), xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, hh = Math.max(...ys) - y0, s = 52 / Math.max(w, hh, 1e-9);
  const at = ([x, y]) => [(6 + (52 - w * s) / 2 + (x - x0) * s).toFixed(1), (6 + (52 - hh * s) / 2 + (y - y0) * s).toFixed(1)], a = at(P[0]);
  return svg('svg', { viewBox: '0 0 64 64', class: 'shape', 'aria-hidden': 'true' }, svg('path', { d: `M${P.map((p) => at(p).join(' ')).join('L')}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), svg('circle', { cx: a[0], cy: a[1], r: 4.5, fill: '#fff3df', stroke: '#14110d', 'stroke-width': 1.5 }));
}

const AREAS = ['routes.json', 'routes-victoria.json'];         // one file for each area, made by app/town-build/routes.py
const load = (name) => fetch(new URL(`./town-data/${name}`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); });
export function routeBook(host, { from, onPick, onClose }) {
  let all = null, kind = 'all', sort = 'near'; const page = h('div', { class: 'book', hidden: true }); host.append(page);
  const choose = (label, now, list, set) => h('div', { class: 'swap', role: 'group', 'aria-label': label }, list.map(([v, name]) => btn(name, () => { set(v); draw(); }, { 'aria-pressed': String(v === now) })));
  function draw() {
    const here = from(), list = arrange(all ?? [], { from: here, kind, sort }), top = page.scrollTop;
    page.replaceChildren(h('div', { class: 'head' }, h('h2', {}, 'Rides and hikes'), btn('Close', onClose)),
      h('div', { class: 'row' }, choose('Show', kind, [['all', 'All'], ['ride', 'Rides'], ['hike', 'Hikes']], (v) => { kind = v; }), choose('Order', sort, [['near', 'Nearest'], ['short', 'Shortest'], ['sights', 'Best sights']], (v) => { sort = v; })),
      all ? h('div', { class: 'trips' }, list.map((r) => h('button', { type: 'button', class: `trip ${r.kind}`, onclick: () => onPick(r) }, shape(r), h('div', {},
        h('b', {}, r.name), h('span', { class: 'sum' }, `${r.kind === 'ride' ? 'Ride' : 'Hike'}, ${facts(r)}`), r.away === null ? null : h('span', { class: 'sum' }, `Starts ${far(r.away)} from you`),
        h('span', { class: 'see' }, r.stops.slice(0, 3).map((s) => s.name).join(', ') + (r.stops.length > 3 ? ` and ${r.stops.length - 3} more` : '')))))) : h('p', { class: 'dim' }, 'Opening the list…'),
      h('p', { class: 'dim small' }, 'Distances to the start are in a straight line. Paths from OpenStreetMap, places from Wikidata, hills from Mapterhorn.'));
    page.scrollTop = top;
  }
  return {
    get open() { return !page.hidden; },
    async show() {
      page.hidden = false; draw();
      if (!all) { all = unpack((await Promise.all(AREAS.map(load))).flat()); if (!page.hidden) draw(); }
      page.querySelector('button')?.focus({ preventScroll: true });
    },
    hide() { page.hidden = true; },
  };
}
