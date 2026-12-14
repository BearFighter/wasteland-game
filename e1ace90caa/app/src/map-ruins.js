// The standing part of the map, on foot: ruins raised from the real building outlines and heights, with the player, wrecks,
// trees and loot among them. A MapLibre custom layer (docs: CustomLayerInterface) drawn with three.js in the map's own canvas.
// One unit is one metre: x east, y north, z up, measured from `origin`. The sun and camera angle are the ones the art was made with.
import * as THREE from 'three';
import { dice, ruinTextures } from './map-textures.js';

const REACH = 260, BOOK = 64, RAD = Math.PI / 180;                       // how far around the player ruins are raised, in metres
const merc = ({ lat, lon }) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2];
const hash = (x, y) => { const s = Math.imul(Math.round(x * 2e6), 73856093) ^ Math.imul(Math.round(y * 2e6), 19349663); return s >>> 0; };
const WALLS = ['siding', 'brick', 'concrete', 'metal'], ROOFS = ['shingle', 'tar', 'metal', 'rubble'];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ---- building one ruin
function sheets() {                                            // collects triangles per texture
  const of = {};
  const S = { of, id: 0, foot: 0 }, tri = (name, pts, uvs, cols) => { const s = (of[name] ??= { p: [], u: [], c: [], b: [] }); for (let i = 0; i < 3; i++) { s.p.push(pts[i][0], pts[i][1], pts[i][2] + S.foot); s.u.push(...uvs[i]); s.c.push(...cols[i]); s.b.push(S.id, S.foot); } };   // foot: how high the ground is here
  const quad = (name, a, b, c, d, ua, ub, uc, ud, ca, cb, cc = cb, cd = ca) => { tri(name, [a, b, c], [ua, ub, uc], [ca, cb, cc]); tri(name, [a, c, d], [ua, uc, ud], [ca, cc, cd]); };
  return Object.assign(S, { tri, quad });
}
const area = (r) => r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0) / 2;
function tidy(ring) {                                          // drops the closing point, doubles, and points on a straight wall
  let r = ring.filter((p, i) => Math.hypot(p[0] - ring[(i + 1) % ring.length][0], p[1] - ring[(i + 1) % ring.length][1]) > .35);
  r = r.filter((p, i) => { const a = r[(i + r.length - 1) % r.length], b = r[(i + 1) % r.length], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]]; return Math.abs(u[0] * v[1] - u[1] * v[0]) > .05 * Math.hypot(...u) * Math.hypot(...v); });
  return r;
}
const inside = ([x, y], r) => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k; return k; };
function cut(poly, nx, ny, d) {                                // the part of a polygon where nx*x + ny*y >= d
  const out = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = p[0] * nx + p[1] * ny - d, b = q[0] * nx + q[1] * ny - d; if (a >= 0) out.push(p); if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); return out;
}

function raise(S, b, look) {
  const { outer, holes, seed, mark } = b, rnd = dice(seed), size = Math.abs(area(outer)), f = rnd(), state = mark ? 'standing' : f < look.collapsed ? 'collapsed' : f < look.collapsed + look.broken ? 'broken' : 'standing';
  const house = size < 340 && b.h <= 12 && b.roof !== 'flat', small = size < 340 && b.h <= 12, tall = b.h > 14, shed = !house && b.h < 9 && size > 900;
  const wall = small ? (rnd() < .78 ? 'siding' : 'brick') : b.h > 42 ? (rnd() < .7 ? 'glass' : 'concrete') : shed ? (rnd() < .6 ? 'metal' : 'concrete') : tall ? 'concrete' : rnd() < .65 ? 'brick' : 'concrete';
  const warm = [[1.04, .98, .88], [.9, .86, .78], [.78, .86, .8], [1.06, .84, .7], [.74, .74, .74], [.96, .84, .62], [.72, .8, .86], [1, .74, .64]][Math.floor(rnd() * 8)], tint = mark ? [1.22, 1, .74] : shade(warm, .8 + rnd() * .36), dark = shade(tint, .62);
  const h = state === 'collapsed' ? Math.min(b.h * .3, 2.6) : b.h;
  // A house gets a pitched roof: the ridge runs along its longest wall, through the middle.
  let ridge = null;
  if (house) {
    let best = 0, a = 0; outer.forEach((p, i) => { const q = outer[(i + 1) % outer.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; a = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
    const n = [-Math.sin(a), Math.cos(a)], ds = outer.map((p) => p[0] * n[0] + p[1] * n[1]), lo = Math.min(...ds), hi = Math.max(...ds), half = (hi - lo) / 2, rise = Math.min(half * .72, 3.4);
    ridge = { n, d: (lo + hi) / 2, half, rise, eave: Math.max(2.5, h - rise * .55) };
  }
  const roofZ = (p) => (ridge ? ridge.eave + ridge.rise * (1 - Math.min(1, Math.abs(p[0] * ridge.n[0] + p[1] * ridge.n[1] - ridge.d) / ridge.half)) : h);
  const jag = state === 'standing' ? 0 : state === 'collapsed' ? 1 : .35 + rnd() * .55, most = ridge ? ridge.eave * .8 : Math.min(h * .65, 7);
  const bite = rnd() * 6.28, bites = (p, k) => { const c = Math.max(0, Math.cos(Math.atan2(p[1] - b.c[1], p[0] - b.c[0]) - bite) * .9 + .25); return most * jag * Math.min(1, c * (.5 + rnd() * .75)) + (jag ? rnd() * .5 : 0) * k; };   // one side took the worst of it
  for (const ring of [outer, ...holes]) {
    const ccw = area(ring) > 0 === (ring === outer), R = ccw ? ring : [...ring].reverse(); let run = 0;
    const first = []; R.forEach((p, i) => {
      const q = R[(i + 1) % R.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]), at = [0];
      const step = jag ? 1.5 : len; for (let k = 1; k < Math.round(len / step); k++) at.push(k / Math.round(len / step));
      if (ridge && state !== 'collapsed') { const a = p[0] * ridge.n[0] + p[1] * ridge.n[1] - ridge.d, c = q[0] * ridge.n[0] + q[1] * ridge.n[1] - ridge.d; if (a * c < 0) at.push(a / (a - c)); }
      at.push(1); at.sort((x, y) => x - y);
      for (let k = 1; k < at.length; k++) {
        const A = [p[0] + (q[0] - p[0]) * at[k - 1], p[1] + (q[1] - p[1]) * at[k - 1]], B = [p[0] + (q[0] - p[0]) * at[k], p[1] + (q[1] - p[1]) * at[k]], mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        const drop = jag ? bites(mid, 1) : 0, za = Math.max(.3, (state === 'collapsed' ? h : roofZ(A)) - drop - (jag ? rnd() * .35 : 0)), zb = Math.max(.3, (state === 'collapsed' ? h : roofZ(B)) - drop - (jag ? rnd() * .35 : 0));
        const u0 = (run + len * at[k - 1]) / 6, u1 = (run + len * at[k]) / 6, v = (z) => z / 3.1, top = (z) => shade(tint, jag && drop > .6 ? .78 : 1);
        S.quad(wall, [...A, 0], [...B, 0], [...B, zb], [...A, za], [u0, 0], [u1, 0], [u1, v(zb)], [u0, v(za)], dark, dark, top(zb), top(za));
      }
      run += len; first.push(p);
    });
  }
  const flat = (poly, inner, z, name, col, scale = 6) => { if (poly.length < 3) return; const pts = [poly, ...inner].flat(); let idx; try { idx = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(...p)), inner.map((r) => r.map((p) => new THREE.Vector2(...p)))); } catch { return; } for (const t of idx) { let g = t.map((i) => pts[i]); if (area(g) < 0) g = [g[0], g[2], g[1]]; S.tri(name, g.map((p) => [...p, typeof z === 'function' ? z(p) : z]), g.map((p) => [p[0] / scale, p[1] / scale]), [col, col, col]); } };
  const outerCcw = area(outer) > 0 ? outer : [...outer].reverse();
  if (state === 'collapsed') { flat(outerCcw, holes, .35, 'rubble', [.9, .86, .8]); heap(S, b.c, Math.min(4, Math.sqrt(size) * .22), 1.4, rnd); return; }
  if (ridge) {
    if (state === 'broken') {
      flat(outerCcw, holes, .25, 'rubble', [.72, .68, .62]);
      const keep = rnd() < .5 ? 1 : -1; if (jag < .62) flat(cut(outerCcw, ridge.n[0] * keep, ridge.n[1] * keep, ridge.d * keep), [], roofZ, 'shingle', shade(warm, .95));   // half the roof still hangs on
      const t = [ridge.n[1], -ridge.n[0]], ts = outer.map((p) => p[0] * t[0] + p[1] * t[1]), a = Math.min(...ts) + .6, z = Math.max(...ts) - .6, at = (d, s, h2) => [ridge.n[0] * d + t[0] * s, ridge.n[1] * d + t[1] * s, h2];
      for (let s = a; s <= z; s += 1.7) for (const side of [-1, 1]) { const m = [ridge.n[0] * ridge.d + t[0] * s, ridge.n[1] * ridge.d + t[1] * s]; if (rnd() < .3 || !inside(m, outer)) continue; beam(S, at(ridge.d, s, ridge.eave + ridge.rise), at(ridge.d + side * ridge.half * (.45 + rnd() * .5), s, ridge.eave + ridge.rise * .3), .16); }
    } else for (const s of [1, -1]) flat(cut(outerCcw, ridge.n[0] * s, ridge.n[1] * s, ridge.d * s), [], roofZ, rnd() < .86 ? 'shingle' : 'metal', shade(warm, mark ? 1.15 : .9 + rnd() * .18), 5);
  } else {
    const low = state === 'broken' ? Math.max(.4, Math.floor(Math.max(0, h - most * .8) / 3.1) * 3.1) : h - Math.min(.8, h * .12);
    flat(outerCcw, holes, low, state === 'broken' ? 'rubble' : shed && rnd() < .3 ? 'metal' : 'tar', shade([1, .96, .9], state === 'broken' ? .8 : mark ? 1.15 : 1));
    for (let i = 0; i < Math.min(8, size / 160); i++) { const p = [b.c[0] + (rnd() - .5) * Math.sqrt(size), b.c[1] + (rnd() - .5) * Math.sqrt(size)]; if (!inside(p, outer)) continue; if (state === 'broken') heap(S, p, 1 + rnd() * 2, .8 + rnd(), rnd, low); else box(S, p, 1 + rnd() * 1.6, .8 + rnd() * 1.2, low, rnd() * .3 + b.turn, 'metal', [.8, .76, .7]); }
  }
}
function box(S, [x, y], w, h, z, a, name, c) {
  const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * Math.cos(a) - j * Math.sin(a)) * w / 2, y + (i * Math.sin(a) + j * Math.cos(a)) * w / 2]);
  k.forEach((p, i) => { const q = k[(i + 1) % 4]; S.quad(name, [...p, z], [...q, z], [...q, z + h], [...p, z + h], [0, 0], [w / 6, 0], [w / 6, h / 3], [0, h / 3], shade(c, .7), shade(c, .7), c, c); });
  S.quad(name, [...k[0], z + h], [...k[1], z + h], [...k[2], z + h], [...k[3], z + h], [0, 0], [.2, 0], [.2, .2], [0, .2], c, c);
}
function beam(S, a, b, w) { const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1, n = [-d[1] / l * w, d[0] / l * w], c = [.62, .5, .36], up = (p) => [p[0], p[1], p[2] + w * 1.5]; S.quad('rubble', [a[0] - n[0], a[1] - n[1], a[2] + w], [b[0] - n[0], b[1] - n[1], b[2] + w], [b[0] + n[0], b[1] + n[1], b[2] + w], [a[0] + n[0], a[1] + n[1], a[2] + w], [0, 0], [.05, 0], [.05, .02], [0, .02], c, c); for (const s of [1, -1]) { const A = [a[0] + n[0] * s, a[1] + n[1] * s, a[2] - w], B = [b[0] + n[0] * s, b[1] + n[1] * s, b[2] - w]; S.quad('rubble', A, B, up(B), up(A), [0, 0], [.05, 0], [.05, .02], [0, .02], shade(c, .6), shade(c, .6)); } }
function heap(S, [x, y], r, h, rnd, z = 0) { const n = 9, ring = Array.from({ length: n }, (_, i) => { const a = i / n * 6.283, k = r * (.7 + rnd() * .5); return [x + Math.cos(a) * k, y + Math.sin(a) * k, z + .05]; }), top = [x + (rnd() - .5) * r * .4, y + (rnd() - .5) * r * .4, z + h]; ring.forEach((p, i) => { const q = ring[(i + 1) % n]; S.tri('rubble', [p, q, top], [p, q, top].map((v) => [v[0] / 4, v[1] / 4]), [[.6, .56, .5], [.6, .56, .5], [1, .95, .88]]); }); }

// ---- the layer itself
export function ruinsLayer({ look, art, light }) {
  const scene = new THREE.Scene(), camera = new THREE.Camera(), root = new THREE.Group(), things = new THREE.Group(), people = new THREE.Group();
  let items = [], stood = null, fades, now = new Float32Array(BOOK * BOOK).fill(1), blockedAt = null, hidden = new Set(), clock = 0;
  let map, renderer, origin = null, m0, unit, ground, sun, built = null, mats = {}, figure, behind, ring;
  const toLocal = (p) => { const [x, y] = merc(p); return [(x - m0[0]) / unit, -(y - m0[1]) / unit]; };
  // The height of the real ground, from the map's hills (docs: queryTerrainElevation). Zero until they have loaded.
  const high = ([x, y]) => map?.queryTerrainElevation([(m0[0] + x * unit) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (m0[1] - y * unit)))) / RAD]) ?? 0;
  const setOrigin = (p) => { origin = p; m0 = merc(p); unit = 1 / (40075016.686 * Math.cos(p.lat * RAD)); built = null; };
  // A flat picture standing up towards the camera, as the art was drawn. `size` makes it larger than life.
  const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3(), sunAt = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  // The art was made looking north-west. When the map is turned, the pictures, the line of sight and the sun turn with it.
  function face(bearing) { const a = -(bearing + 45) * RAD; for (const [v, from] of [[right, light.right], [up, light.up], [back, light.back], [sunAt, light.sun]]) v.set(...from).applyAxisAngle(Z, a); const l = Math.hypot(back.x, back.y); away = [back.x / l, back.y / l]; rise = back.z / l; }
  let away, rise; face(-45);
  function stand(mesh, id, [x, y], size, n = 0) {
    const z = high([x, y]);
    const s = art.sprites[id], k = size / light.ppm, [, , w, h] = s.rect, [ax, ay] = s.anchor, v = mesh.geometry.attributes, c = [[0, 0], [w, 0], [0, h], [w, h]];
    c.forEach(([px, py], i) => { const q = right.clone().multiplyScalar((px - ax) * k).addScaledVector(up, (ay - py) * k).addScaledVector(back, .8 * size * .25); v.position.setXYZ(n + i, x + q.x, y + q.y, z + q.z); v.uv.setXY(n + i, (s.at[0] + (px ? s.at[2] : 0)) / art.size, (s.at[1] + (py ? s.at[3] : 0)) / art.size); });
    v.position.needsUpdate = v.uv.needsUpdate = true;
  }
  const card = (mat, n = 1) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * n), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8 * n), 2)); g.setIndex(Array.from({ length: n }, (_, i) => [0, 2, 1, 1, 2, 3].map((k) => k + i * 4)).flat()); const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return m; };

  // Which buildings stand between the camera and the player: follow the line of sight from several points of the body.
  function block(at, size) {
    if (blockedAt && Math.hypot(at[0] - blockedAt[0], at[1] - blockedAt[1]) < .4) return; blockedAt = at; hidden.clear();
    const floor = high(at), body = [-.45, 0, .45].flatMap((s) => [.1, .9, 1.7].map((z) => [at[0] - away[1] * s * size, at[1] + away[0] * s * size, floor + z * size]));
    for (const b of items) {
      const dx = b.c[0] - at[0], dy = b.c[1] - at[1]; if (Math.hypot(dx, dy) > b.r + Math.max(0, b.top - floor) / rise + size * 2 || dx * away[0] + dy * away[1] < -b.r - size) continue;
      if (body.some(([x, y, z]) => { if (z > b.top) return false; if (inside([x, y], b.outer)) return true; const far = (b.top - z) / rise; return b.outer.some((p, i) => { const q = b.outer[(i + 1) % b.outer.length], ex = q[0] - p[0], ey = q[1] - p[1], k = away[0] * ey - away[1] * ex; if (Math.abs(k) < 1e-6) return false; const s = ((p[0] - x) * ey - (p[1] - y) * ex) / k, t = ((p[0] - x) * away[1] - (p[1] - y) * away[0]) / k; return s > 0 && s < far && t >= 0 && t <= 1; }); })) hidden.add(b.id);
    }
  }
  function ease() {                                            // fades in and out over about a third of a second
    const t = performance.now(), step = Math.min(.1, (t - clock) / 1000) * 3; clock = t; let busy = false;
    for (const b of items) { const to = hidden.has(b.id) ? .07 : 1, v = now[b.id]; if (v === to) continue; now[b.id] = v < to ? Math.min(to, v + step) : Math.max(to, v - step); fades.image.data[b.id] = Math.round(now[b.id] * 255); busy = true; }
    if (busy) { fades.needsUpdate = true; map.triggerRepaint(); }
  }

  const layer = {
    id: 'ruins', type: 'custom', renderingMode: '3d', figureAt: null,
    onAdd(m, gl) {
      map = m; THREE.ColorManagement.enabled = false;
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
      fades = new THREE.DataTexture(new Uint8Array(BOOK * BOOK).fill(255), BOOK, BOOK, THREE.RedFormat); fades.unpackAlignment = 1; fades.needsUpdate = true;
      // Each building has a place in `fades`: 255 is solid, lower lets more through. Its foot stays solid, so the street keeps its shape.
      const seeThrough = (s) => {
        s.uniforms.fades = { value: fades };
        s.vertexShader = `attribute vec2 bid; uniform sampler2D fades; varying float vFade, vTall;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\nint n = int(bid.x + .5); vFade = texelFetch(fades, ivec2(n % ${BOOK}, n / ${BOOK}), 0).r; vTall = position.z - bid.y;`);
        s.fragmentShader = `varying float vFade, vTall;\n${s.fragmentShader}`.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (vFade < .99) { float dots = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); if (dots > mix(1.0, vFade, smoothstep(.6, 1.8, vTall))) discard; }`);
      };
      const tex = ruinTextures(); for (const [k, c] of Object.entries(tex)) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; mats[k] = new THREE.MeshLambertMaterial({ map: t, vertexColors: true, side: THREE.DoubleSide }); mats[k].onBeforeCompile = seeThrough; }
      const at = new THREE.CanvasTexture(art.canvas); at.colorSpace = THREE.NoColorSpace; at.flipY = false; at.premultiplyAlpha = false; at.minFilter = THREE.LinearMipmapLinearFilter; at.anisotropy = 4;
      mats.art = new THREE.MeshBasicMaterial({ map: at, alphaTest: .35, premultipliedAlpha: true, transparent: true, side: THREE.DoubleSide });
      mats.ghost = new THREE.MeshBasicMaterial({ map: at, color: '#e7a25f', alphaTest: .2, opacity: .5, transparent: true, depthFunc: THREE.GreaterDepth, depthWrite: false, side: THREE.DoubleSide });
      scene.add(new THREE.AmbientLight('#cfc8bd', 2)); sun = new THREE.DirectionalLight('#ffe0b0', 3.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0012; sun.shadow.normalBias = .12; sun.shadow.radius = 3;
      const s = sun.shadow.camera; s.left = s.bottom = -REACH * .72; s.right = s.top = REACH * .72; s.near = 1; s.far = 1400; scene.add(sun, sun.target);
      ground = new THREE.Mesh(new THREE.PlaneGeometry(REACH * 2.4, REACH * 2.4, 72, 72), new THREE.ShadowMaterial({ color: '#150e07', opacity: .52, depthWrite: false, depthTest: false, transparent: false, blending: THREE.CustomBlending })); ground.receiveShadow = true; ground.frustumCulled = false; ground.renderOrder = -1;   // lies on the hills, and is painted first, so whatever stands there covers it
      ring = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.7, 40), new THREE.MeshBasicMaterial({ color: look.rust, transparent: true, opacity: .85, depthWrite: false })); ring.position.z = .06;
      behind = card(mats.ghost); behind.renderOrder = 8; figure = card(mats.art); figure.renderOrder = 9; people.add(ring, figure, behind); people.visible = false; scene.add(ground, root, things, people);
    },
    render(gl, args) {
      if (!origin) return;
      const M = args.defaultProjectionData.mainMatrix, s = unit, [x, y] = m0, o = new Float64Array(16);
      for (let i = 0; i < 4; i++) { o[i] = M[i] * s; o[4 + i] = -M[4 + i] * s; o[8 + i] = M[8 + i] * s; o[12 + i] = M[i] * x + M[4 + i] * y + M[12 + i]; }
      camera.projectionMatrix.fromArray(o); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      ease(); renderer.resetState(); renderer.setViewport(0, 0, gl.drawingBufferWidth / renderer.getPixelRatio(), gl.drawingBufferHeight / renderer.getPixelRatio()); renderer.render(scene, camera); renderer.resetState();
    },
    // about: what stands around a building (map-around.js); each one gets its answer as `b.about`.
    // Raises everything within reach of `centre`. features: building outlines. marks: landmarks, whose buildings stay whole.
    build(centre, features, marks = [], props = [], heights = null, bearing = -45, about = null) {
      face(bearing);
      items = []; hidden.clear(); now.fill(1); blockedAt = null; fades.image.data.fill(255); fades.needsUpdate = true;
      if (!origin || Math.hypot(...toLocal(centre)) > 3000) setOrigin(centre);
      const c = toLocal(centre), S = sheets(), done = new Set(), spots = marks.map(toLocal); let n = 0;
      for (const f of features) {
        if (f.properties.hide_3d) continue; const known = f.properties.render_height ?? 5;
        for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []) {
          const p0 = toLocal({ lon: poly[0][0][0], lat: poly[0][0][1] }); if (Math.hypot(p0[0] - c[0], p0[1] - c[1]) > REACH + 60) continue;
          const outer = tidy(poly[0].map(([lon, lat]) => toLocal({ lon, lat }))); if (outer.length < 3 || Math.abs(area(outer)) < 12) continue;
          const mid = [0, 1].map((k) => outer.reduce((t, p) => t + p[k], 0) / outer.length), ll = poly[0].reduce((t, p) => [t[0] + p[0] / poly[0].length, t[1] + p[1] / poly[0].length], [0, 0]), key = `${Math.round(mid[0])},${Math.round(mid[1])}`;
          if (done.has(key)) continue; done.add(key);
          const real = heights?.(poly[0]), h = Math.max(2.6, known !== 5 && known >= (real?.h ?? 0) * .6 ? known : real?.h ?? known), size = Math.abs(area(outer)), shape = size < 340 ? outer.map((p) => { const d = Math.hypot(p[0] - mid[0], p[1] - mid[1]) || 1; return [p[0] - (p[0] - mid[0]) / d * .6, p[1] - (p[1] - mid[1]) / d * .6]; }) : outer;   // houses stand a little apart, so a row reads as a row
          S.id = Math.min(BOOK * BOOK - 1, items.length + 1); S.foot = Math.min(...outer.map(high)); items.push({ outer: shape, top: S.foot + h, id: S.id, c: mid, r: Math.max(...outer.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]))) });
          const q = outer[1], turn = Math.atan2(q[1] - outer[0][1], q[0] - outer[0][0]);
          raise(S, { outer: shape, about: about?.(poly[0]) ?? null, roof: real?.roof, holes: poly.slice(1).map((r) => tidy(r.map(([lon, lat]) => toLocal({ lon, lat })))).filter((r) => r.length > 2), h, c: mid, seed: hash(...ll), turn, mark: spots.some((s) => inside(s, outer)) }, look); n++;
        }
      }
      for (const g of [root, things]) { for (const m of g.children) m.geometry.dispose(); g.clear(); }
      for (const [name, s] of Object.entries(S.of)) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(s.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(s.c, 3)); g.setAttribute('bid', new THREE.Float32BufferAttribute(s.b, 2)); g.computeVertexNormals(); const m = new THREE.Mesh(g, mats[name]); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; root.add(m); }
      if (props.length) { const m = card(mats.art, props.length); props.map((p) => [toLocal(p), p]).sort(([a], [b]) => (a[0] - b[0]) * away[0] + (a[1] - b[1]) * away[1]).forEach(([at, p], i) => stand(m, p.id, at, p.size ?? 1, i * 4)); things.add(m); }   // one draw for all of them, far to near
      const z = high(c), land = ground.geometry.attributes.position; for (let i = 0; i < land.count; i++) land.setZ(i, high([c[0] + land.getX(i), c[1] + land.getY(i)])); land.needsUpdate = true;
      ground.position.set(c[0], c[1], .03); sun.target.position.set(c[0], c[1], z); sun.position.set(c[0] + sunAt.x * 600, c[1] + sunAt.y * 600, z + sunAt.z * 600);
      renderer.shadowMap.needsUpdate = true; built = { ...centre }; if (stood) layer.setFigure(stood.p, stood.id, stood.size); map.triggerRepaint(); return n;
    },
    get built() { return built; },
    setFigure(p, id, size) {                                   // the player: where, which picture, how many times life size
      people.visible = Boolean(p); stood = p && { p: { ...p }, id, size }; if (!p) return; if (!origin) setOrigin(p);
      const at = toLocal(p); for (const m of [figure, behind]) stand(m, id, at, size); const z = high(at), e = high([at[0] + 3, at[1]]), n = high([at[0], at[1] + 3]); ring.position.set(at[0], at[1], z + .15); ring.quaternion.setFromUnitVectors(Z, new THREE.Vector3((z - e) / 3, (z - n) / 3, 1).normalize()); block(at, size); map.triggerRepaint();
    },
    remove() { renderer?.dispose(); },
  };
  return layer;
}

// The pictures this map needs, shrunk and packed into one small sheet. Anything new the art pipeline adds under these names is picked up.
export async function loadArt(wanted, base = new URL('../../art/web/data/', import.meta.url).href) {
  const man = await fetch(`${base}manifest.json`).then((r) => r.json()), ids = Object.keys(man.sprites).filter(wanted), pages = new Map();
  for (const id of ids) { const n = man.sprites[id].atlas[1]; if (!pages.has(n)) pages.set(n, fetch(base + man.atlases.objects[n].file).then((r) => r.blob()).then(createImageBitmap)); }
  const size = 2048, canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const g = canvas.getContext('2d'); g.imageSmoothingQuality = 'high';
  const sprites = {}; let x = 4, y = 4, row = 0;
  for (const id of ids.sort((a, b) => man.sprites[b].rect[3] - man.sprites[a].rect[3])) {
    const s = man.sprites[id], k = Math.min(1, 260 / s.rect[3], 400 / s.rect[2]), w = Math.ceil(s.rect[2] * k), h = Math.ceil(s.rect[3] * k); if (x + w + 4 > size) { x = 4; y += row + 6; row = 0; } if (y + h > size) { console.warn('map art sheet is full at', id); break; }
    g.drawImage(await pages.get(s.atlas[1]), ...s.rect, x, y, w, h); sprites[id] = { rect: s.rect, anchor: s.anchor, at: [x, y, w, h], loop: s.loop_length_m, height: s.height_m }; x += w + 6; row = Math.max(row, h);
  }
  for (const p of pages.values()) (await p).close();
  return { art: { canvas, size, sprites }, light: man.light };
}
