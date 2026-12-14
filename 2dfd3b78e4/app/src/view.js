// The shared picture of the world: art sprites, stand-in shapes, coloured ground markings and the camera.
// The sprite drawing (hiding by depth, received shadows) is the art pipeline's own method from art/web/main.js; art/README.md lists its sources.
import * as THREE from 'three';

export async function createView(host, base = new URL('../../art/web/data/', import.meta.url).href) {
  const get = (f) => fetch(base + f).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); });
  const man = await get('manifest.json');
  const S = man.sprites, W = man.world_to_screen;
  const screen = (x, y, z = 0) => [x * W.x[0] + y * W.x[1], x * W.y[0] + y * W.y[1] + z * W.y[2]];
  const L = man.light, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], whole = (v) => Math.floor(v + .5);
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.autoClear = false;
  host.prepend(renderer.domElement);
  // Colours are already graded for the screen, so textures are passed through untouched (no colour-space conversion).
  const loader = new THREE.TextureLoader();
  // colour: filtered with smaller copies for zooming out. exact: numbers split over two channels, so never filtered,
  // never premultiplied (the files have no alpha) and never colour-converted (three.js does that for NoColorSpace).
  const KIND = { objects: ['colour'], ground: ['colour'], shadows: ['grey'], mask: ['colour'], shade: ['grey'], depth: ['exact', THREE.RGFormat], sun: ['exact', THREE.RGBAFormat] };
  const load = async (a, [kind, format]) => {
    const t = await loader.loadAsync(base + a.file);
    t.colorSpace = THREE.NoColorSpace;
    t.premultiplyAlpha = kind === 'colour';
    t.flipY = false;
    t.format = kind === 'grey' ? THREE.RedFormat : format ?? THREE.RGBAFormat;
    t.minFilter = kind === 'exact' ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
    if (kind === 'exact') { t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
    return t;
  };
  // Pictures come in sets: the base set (ground, buildings, things) and one per figure, loaded when somebody of that kind turns up.
  // Page numbers count inside a set, so every sprite remembers its set, and every set is drawn with its own batches.
  const sets = [], pending = new Map();
  async function loadSet(name, { atlases, sprites }) {
    const tex = {}, set = { name, atlases, tex };
    await Promise.all(Object.keys(atlases).map(async (g) => { tex[g] = await Promise.all(atlases[g].map((a) => load(a, KIND[g]))); }));
    for (const s of Object.values(sprites)) s.set = set;
    return set;
  }

  // ---- a batch = many sprites in one draw call, in the order given. Up to 4 atlas pages.
  // A set with colour masks has at most 3: every browser has 16 texture units, and 3 x (colour, depth, shade, mask) + the sun map fit, 4 x do not.
  const pages = (name, group, { tex }, most = 4) => {
    if (tex[group].length > most) throw new Error(`more than ${most} atlas pages in one group`);
    return Object.fromEntries(Array.from({ length: most }, (_, i) => [name + i, { value: tex[group][i] ?? tex[group][0] }]));
  };
  const pick = (name, get, most = 4) => `(vPage < .5 ? ${get(name + 0)} : vPage < 1.5 ? ${get(name + 1)} : ${most < 4 ? get(name + 2) : `vPage < 2.5 ? ${get(name + 2)} : ${get(name + 3)}`})`;
  const smoothly = (t) => `textureGrad(${t}, vUv, dx, dy)`, exactly = (t) => `texelFetch(${t}, at, 0)`;
  const OVER = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  const FLAT = { depthTest: false, depthWrite: false };
  const vertex = `attribute float page; varying vec2 vUv; varying float vPage;
    void main() { vUv = uv; vPage = page; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;

  // group: which atlas rectangles to use. extra: numbers per corner, { name: size }. corner(): where it goes and the extra numbers.
  function quads(set, group, extra, corner) {
    const g = new THREE.BufferGeometry(), sizes = { position: 3, uv: 2, page: 1, ...extra };
    let cap = 0;
    const fill = (list) => {
      if (list.length > cap || !cap) {
        cap = list.length + 16;
        for (const [n, k] of Object.entries(sizes)) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(cap * 4 * k), k).setUsage(THREE.DynamicDrawUsage));
        const idx = new Uint16Array(cap * 6);
        for (let i = 0; i < cap; i++) idx.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
        g.setIndex(new THREE.BufferAttribute(idx, 1));
      }
      const A = g.attributes;
      list.forEach(([id, x, y, z = 0, note, extra2], i) => {             // note: the sprite's number in this picture, or its tint
        const r = group === 'objects' || group === 'ground' ? S[id] : S[id][group === 'sun' ? 'sun' : 'shadow'];
        const a = set.atlases[group][r.atlas[1]], [rx, ry, w, h] = r.rect;
        const place = corner(S[id], r, [x, y, z], note, extra2);
        for (let c = 0; c < 4; c++) {
          const u = c & 1, v = c >> 1, n = i * 4 + c, put = place(u * w, v * h);
          A.position.setXYZ(n, put.x, put.y, 0);
          A.uv.setXY(n, (rx + u * w) / a.w, (ry + v * h) / a.h);
          A.page.setX(n, r.atlas[1]);
          for (const k in extra) A[k].set(put[k], n * extra[k]);
        }
      });
      for (const n in sizes) A[n].needsUpdate = true;
      g.setDrawRange(0, list.length * 6);
    };
    return { g, fill };
  }
  const only = (g, mat) => { const m = new THREE.Mesh(g, mat), s = new THREE.Scene(); m.frustumCulled = false; s.add(m); return s; };

  function plain(set, group, shadow) {
    const q = quads(set, group, {}, (s, r, p) => {
      const k = r.scale ?? 1, f = shadow ? p[2] / L.sun[2] : 0;             // raised things throw their shadow further along
      const [sx, sy] = screen(p[0] - L.sun[0] * f, p[1] - L.sun[1] * f, shadow ? 0 : p[2]);
      return (u, v) => ({ x: whole(sx) + (u - r.anchor[0]) * k, y: whole(sy) + (v - r.anchor[1]) * k });
    });
    const mat = new THREE.ShaderMaterial({
      uniforms: pages('t', group, set), vertexShader: vertex,
      fragmentShader: `uniform sampler2D t0, t1, t2, t3; varying vec2 vUv; varying float vPage;
        void main() { vec2 dx = dFdx(vUv), dy = dFdy(vUv); vec4 c = ${pick('t', smoothly)}; gl_FragColor = ${shadow ? 'vec4(c.r)' : 'c'}; }`,
      ...OVER, ...FLAT, side: THREE.DoubleSide,
      ...(shadow ? { blendEquation: THREE.MaxEquation, blendDst: THREE.OneFactor } : {}),   // overlapping shadows: the darker one wins
    });
    return { scene: only(q.g, mat), fill: q.fill };
  }

  // ---- shadow map: the scene seen from the sun. Per 4 cm: distance, which sprite, how solid. Whole numbers, so never blended.
  const MOST = 2048, STEP = .002, REACH = 14, half = Math.tan(L.sun_angle_deg / 2 * Math.PI / 180);
  const sunMap = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RGBAIntegerFormat, type: THREE.UnsignedShortType, internalFormat: 'RGBA16UI',
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true });
  const U = { sunO: { value: new THREE.Vector2() }, sunSize: { value: new THREE.Vector2(4, 4) }, sunTexel: { value: L.sun_texel_m }, sunMid: { value: 0 }, viewMid: { value: 0 }, sunMap: { value: sunMap.texture } };
  const V = (a) => `vec3(${a.map((v) => v.toFixed(7)).join(', ')})`;
  const castersOf = (set) => quads(set, 'sun', { far: 1, who: 1 }, (s, r, p, number) => {
    const t = L.sun_texel_m, X = whole(dot(p, L.sun_right) / t) - r.anchor[0], Y = whole(dot(p, L.sun_up) / t) + r.anchor[1], far = [dot(p, L.sun)], who = [number];
    return (u, v) => ({ x: X + u, y: Y - v, far, who });
  });
  const castMat = (set) => new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: { ...pages('t', 'sun', set), ...U }, blending: THREE.NoBlending, side: THREE.DoubleSide,
    vertexShader: `uniform vec2 sunO, sunSize; uniform float sunTexel; in float page, far, who; out vec2 vUv; flat out float vPage, vFar, vWho;
      void main() { vUv = uv; vPage = page; vFar = far; vWho = who;
        gl_Position = vec4((position.xy * ${L.sun_texel_m} / sunTexel - sunO) / sunSize * 2.0 - 1.0, 0.0, 1.0); }`,
    fragmentShader: `uniform sampler2D t0, t1, t2, t3; uniform float sunMid; in vec2 vUv; flat in float vPage, vFar, vWho;
      layout(location = 0) out highp uvec4 hit;
      void main() {
        ivec2 at = ivec2(vUv * vec2(textureSize(t0, 0)));
        ${[1, 2, 3].map((i) => `if (vPage > ${i}.0 - .5) at = ivec2(vUv * vec2(textureSize(t${i}, 0)));`).join(' ')}
        vec3 c = floor(${pick('t', exactly)}.rgb * 255.0 + .5);
        float v = c.r * 256.0 + c.g;
        if (v < .5 || c.b < 5.5) discard;
        float d = vFar + (v - 32768.0) / 100.0 - sunMid;
        gl_FragDepth = .5 - d / 400.0;
        hit = uvec4(uint(clamp(d / ${STEP} + 32768.5, 1.0, 65535.0)), uint(vWho), uint(c.b), 0u);
      }`,
  });

  // ---- objects. First every solid pixel, writing depth; then the soft edges, only testing it.
  // dye: how much to multiply the three channels of the mask by (brick, wood, finish), three numbers each. See palettes.json and draw.js.
  const PLAIN = Array(9).fill(1);
  const bodyOf = (set) => quads(set, 'objects', { local: 2, base: 4, nudge: 1, top: 1, ...(set.tex.mask ? { dyeR: 3, dyeG: 3, dyeB: 3 } : {}) }, (s, r, p, number, dye = PLAIN) => {
    const [sx, sy] = screen(...p), ax = r.anchor[0], ay = r.anchor[1], base = [...p, number], nudge = [s.kind === 'unit' ? L.unit_nudge_m : 0], top = [s.kind === 'unit' ? -99 : p[2] + s.height_m], dyeR = dye.slice(0, 3), dyeG = dye.slice(3, 6), dyeB = dye.slice(6);
    return (u, v) => ({ x: whole(sx) + u - ax, y: whole(sy) + v - ay, local: [(u - ax) / L.ppm, (ay - v) / L.ppm], base, nudge, top, dyeR, dyeG, dyeB });
  });
  // ---- windows: a round hole in whatever stands between the camera and somebody worth watching, so the building keeps its shape round it.
  // Only what is really in front of them is cut (not the wall behind: sstyles93.github.io/projects/alchemisteddy_bg3_wall), and the edge gets a
  // rim, because a bare hole is hard to read (gamedeveloper.com/programming/the-crop-circle-effect-in-bombernauts). Where nothing is in front, nothing shows.
  const HOLES = 2, WIDE = 1.3, KEEP = .14;                                 // how many at once; radius in metres; how much of the foot of a wall stays
  const hole = { at: { value: Array.from({ length: HOLES }, () => new THREE.Vector4()) }, size: { value: Array.from({ length: HOLES }, () => new THREE.Vector4(0, 0, 0, 0)) }, rim: { value: 2 } };   // at: x, y, z, height. size: middle on the picture x, y, radius
  const HOLE = `uniform vec4 hole[${HOLES}], holeSize[${HOLES}]; uniform float holeRim; varying vec2 vAt; flat varying float vTop;
      float window(vec3 P) {                                                  // 0 outside, 1 on the rim, 2 cut away
        for (int i = 0; i < ${HOLES}; i++) {
          vec4 a = hole[i], s = holeSize[i];
          if (s.z < 1.0 || vTop < a.z + a.w * .8 || P.z < a.z + ${KEEP} || dot(P.xy - a.xy, vec2(.70711, -.70711)) < .3) continue;
          float r = distance(vAt, s.xy);
          if (r < s.z) return 2.0; if (r < s.z + holeRim) return 1.0;
        }
        return 0.0;
      }`;
  const points = (n) => `vec2[${n}](${Array.from({ length: n }, (_, k) => { const r = Math.sqrt((k + .5) / n), a = k * 2.39996323; return `vec2(${(r * Math.cos(a)).toFixed(6)}, ${(r * Math.sin(a)).toFixed(6)})`; }).join(', ')})`;
  // The mask is painted on with the usual sum: base * (1 - r - g - b) + base * (r * first + g * second + b * third).
  // https://discussions.unity.com/t/rgb-channel-tint-mask-w-transparency/505689
  const objectMat = (set, soft, dyed = Boolean(set.tex.mask), most = dyed ? 3 : 4, names = (n) => Array.from({ length: most }, (_, i) => n + i).join(', ')) => new THREE.ShaderMaterial({
    uniforms: { ...pages('t', 'objects', set, most), ...pages('d', 'depth', set, most), ...pages('l', 'shade', set, most), ...(dyed ? pages('m', 'mask', set, most) : {}), ...U, hole: hole.at, holeSize: hole.size, holeRim: hole.rim },
    ...(soft ? OVER : { blending: THREE.NoBlending }), depthTest: true, depthWrite: !soft, side: THREE.DoubleSide,
    vertexShader: `attribute float page, nudge, top; attribute vec2 local; attribute vec4 base; varying vec2 vAt; flat varying float vTop;
      varying vec2 vUv, vLocal; varying float vPage; flat varying vec4 vBase; flat varying float vNudge;
      ${dyed ? 'attribute vec3 dyeR, dyeG, dyeB; flat varying vec3 vR, vG, vB;' : ''}
      void main() { ${dyed ? 'vR = dyeR; vG = dyeG; vB = dyeB;' : ''} vUv = uv; vPage = page; vLocal = local; vBase = base; vNudge = nudge; vAt = position.xy; vTop = top; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `precision highp usampler2D;
      ${HOLE}
      uniform sampler2D ${names('t')}, ${names('d')}, ${names('l')}${dyed ? `, ${names('m')}` : ''}; uniform usampler2D sunMap;
      ${dyed ? 'flat varying vec3 vR, vG, vB;' : ''}
      uniform vec2 sunO, sunSize; uniform float sunTexel, sunMid, viewMid;
      varying vec2 vUv, vLocal; varying float vPage; flat varying vec4 vBase; flat varying float vNudge;
      const vec2 FIND[16] = ${points(16)}; const vec2 SOFTEN[24] = ${points(24)};
      vec2 u; float mine;                                                     // this point as the sun sees it
      bool look(vec2 off, out float above, out float solid) {
        ivec2 c = ivec2(floor(u + off));
        above = 0.0; solid = 0.0;
        if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, ivec2(sunSize)))) return false;
        uvec4 s = texelFetch(sunMap, c, 0);
        above = (float(s.r) - 32768.0) * ${STEP} - mine;
        solid = float(s.b) / 255.0;
        return s.r > 0u && s.g != uint(vBase.w + .5) && above > .03 + 1.1 * sunTexel * length(off);   // level ground rises towards the sun
      }
      float blocked() {                                                       // percentage-closer soft shadows, 0..1
        float sum = 0.0, n = 0.0, above, solid;
        for (int i = 0; i < 16; i++) if (look(FIND[i] * ${(REACH * half).toFixed(6)} / sunTexel, above, solid)) { sum += above; n += 1.0; }
        if (n < .5) return 0.0;
        float r = max(sum / n * ${half.toFixed(7)} / sunTexel, .75), dark = 0.0;
        for (int i = 0; i < 24; i++) if (look(SOFTEN[i] * r, above, solid)) dark += solid;
        return dark / 24.0;
      }
      void main() {
        vec2 dx = dFdx(vUv), dy = dFdy(vUv);
        vec4 c = ${pick('t', smoothly, most)};
        if (${soft ? 'c.a <= .004 || c.a >= .95' : 'c.a < .95'}) discard;
        ivec2 at = ivec2(vUv * vec2(textureSize(t0, 0)));
        ${[1, 2, 3].slice(0, most - 1).map((i) => `if (vPage > ${i}.0 - .5) at = ivec2(vUv * vec2(textureSize(t${i}, 0)));`).join(' ')}
        vec2 q = floor(${pick('d', exactly, most)}.rg * 255.0 + .5);
        float v = q.r * 256.0 + q.g;
        if (v < .5) discard;
        float d = (v - 32768.0) / 100.0;
        vec3 P = vBase.xyz + ${V(L.right)} * vLocal.x + ${V(L.up)} * vLocal.y + ${V(L.back)} * d;
        float seen = window(P); if (seen > 1.5) discard;
        ${dyed ? `vec3 w = ${pick('m', smoothly, most)}.rgb; c.rgb = min(c.rgb * (max(1.0 - w.r - w.g - w.b, 0.0) + w.r * vR + w.g * vG + w.b * vB), vec3(c.a));` : ''}
        gl_FragDepth = .5 - (dot(vBase.xyz, ${V(L.back)}) + d + vNudge - viewMid) / 400.0;
        float left = ${pick('l', smoothly, most)}.r;                                // brightness left without the sun
        if (left < .97) {
          u = vec2(dot(P, ${V(L.sun_right)}), dot(P, ${V(L.sun_up)})) / sunTexel - sunO;
          mine = dot(P, ${V(L.sun)}) - sunMid;
          float k = pow(mix(1.0, pow(left, 2.2), blocked()), 1.0 / 2.2);      // mixed in linear light, like the render did
          c.rgb *= pow(vec3(k), ${V(L.shade_tint)});
        }
        if (seen > .5) c.rgb = mix(c.rgb, vec3(.94, .79, .53) * c.a, .85);
        gl_FragColor = ${soft ? 'c' : 'vec4(c.rgb / c.a, 1.0)'};
      }`,
  });
  let tall = 4;
  function aimSun(x0, y0, x1, y1) {                                           // the part of the sun's view that the screen can see
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [-1, tall]) {
      const r = x / L.ppm, u = -y / L.ppm, t = (z - L.up[2] * u) / L.back[2], P = [0, 1, 2].map((i) => L.right[i] * r + L.up[i] * u + L.back[i] * t);
      const m = dot(P, L.sun_right), n = dot(P, L.sun_up);
      a = Math.min(a, m); b = Math.max(b, m); c = Math.min(c, n); d = Math.max(d, n);
      if (x === x1 && y === y1 && z === -1) { U.sunMid.value = dot(P, L.sun); U.viewMid.value = dot(P, L.back); }
    }
    // 4 cm per map pixel at full zoom, coarser in whole steps when zoomed out, and only as big as the screen needs
    const pad = REACH * half + .1, wide = b - a + 2 * pad, high = d - c + 2 * pad;
    const k = Math.max(1, Math.floor(1 / view.zoom + .05), Math.ceil(Math.max(wide, high) / L.sun_texel_m / (MOST - 2))), t = k * L.sun_texel_m;
    const size = [wide, high].map((v) => Math.min(MOST, Math.ceil((v / t + 2) / 128) * 128));
    if (size[0] !== sunMap.width || size[1] !== sunMap.height) { sunMap.setSize(...size); U.sunSize.value.set(...size); }
    U.sunTexel.value = t;
    U.sunO.value.set(Math.floor((a - pad) / t), Math.floor((c - pad) / t));   // whole map pixels, so shadows do not crawl while panning
  }
  // ---- back-to-front order from the footprints, for blending soft edges. The camera looks from +X -Y.
  function boxes([id, x, y, z]) {
    const f = S[id].footprint_m, [sx, sy] = screen(x, y, z), [ax, ay] = S[id].anchor, [, , w, h] = S[id].rect;
    const F = [x + f[0], y + f[1], x + f[2], y + f[3]];
    return { F, z: [z, z + S[id].height_m], R: [sx - ax, sy - ay, sx - ax + w, sy - ay + h], near: (F[0] + F[2]) / 2 - (F[1] + F[3]) / 2 };
  }
  function behind(a, b) {                                                  // true: a goes first. null: they never touch on screen
    if (a.R[2] <= b.R[0] || b.R[2] <= a.R[0] || a.R[3] <= b.R[1] || b.R[3] <= a.R[1]) return null;
    const e = 1e-3;
    const ab = a.F[2] <= b.F[0] + e || a.F[1] >= b.F[3] - e, ba = b.F[2] <= a.F[0] + e || b.F[1] >= a.F[3] - e;
    if (ab !== ba) return ab;
    if (a.z[1] <= b.z[0] + .1 || b.z[1] <= a.z[0] + .1) return a.z[0] < b.z[0];   // one stands on top of the other: lower storey first
    return a.near < b.near;
  }
  function order(list) {
    const B = list.map(boxes), n = B.length, before = B.map(() => []);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const k = behind(B[i], B[j]);
      if (k !== null) (k ? before[j] : before[i]).push(k ? i : j);
    }
    const done = new Uint8Array(n), out = [], by = (p, q) => B[p].near - B[q].near;
    const visit = (i) => { if (done[i]) return; done[i] = 1; before[i].sort(by).forEach(visit); out.push(list[i]); };
    B.map((_, i) => i).sort(by).forEach(visit);
    return out;
  }

  const target = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), overlay = new THREE.Scene();
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { t: { value: target.texture }, c: { value: new THREE.Vector3(.11, .10, .118) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D t; uniform vec3 c; varying vec2 vUv; void main() { float a = texture2D(t, vUv).r; gl_FragColor = vec4(c * a, a); }',
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  veil.frustumCulled = false;                                               // it covers the screen wherever the camera is
  overlay.add(veil);

  // ---- fighters hidden behind something: the same picture again where it is covered, as a faint flat colour
  const hiddenOf = (set) => quads(set, 'objects', { local: 2, base: 4, nudge: 1, tint: 3 }, (s, r, p, tint) => {
    const [sx, sy] = screen(...p), base = [...p, 0];
    return (u, v) => ({ x: whole(sx) + u - r.anchor[0], y: whole(sy) + v - r.anchor[1], local: [0, 0], base, nudge: [L.unit_nudge_m], tint });
  });
  const hiddenMat = (set) => new THREE.ShaderMaterial({
    uniforms: { ...pages('t', 'objects', set), ...pages('d', 'depth', set), ...U }, ...OVER, depthTest: true, depthWrite: false, depthFunc: THREE.GreaterDepth, side: THREE.DoubleSide,
    vertexShader: `attribute float page, nudge; attribute vec4 base; attribute vec3 tint; varying vec2 vUv; varying float vPage; flat varying vec4 vBase; flat varying float vNudge; varying vec3 vTint;
      void main() { vUv = uv; vPage = page; vBase = base; vNudge = nudge; vTint = tint; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D t0, t1, t2, t3, d0, d1, d2, d3; uniform float viewMid; varying vec2 vUv; varying float vPage; flat varying vec4 vBase; flat varying float vNudge; varying vec3 vTint;
      void main() {
        vec2 dx = dFdx(vUv), dy = dFdy(vUv); vec4 c = ${pick('t', smoothly)};
        if (c.a < .5) discard;
        ivec2 at = ivec2(vUv * vec2(textureSize(t0, 0)));
        ${[1, 2, 3].map((i) => `if (vPage > ${i}.0 - .5) at = ivec2(vUv * vec2(textureSize(t${i}, 0)));`).join(' ')}
        vec2 q = floor(${pick('d', exactly)}.rg * 255.0 + .5); float v = q.r * 256.0 + q.g;
        if (v < .5) discard;
        gl_FragDepth = .5 - (dot(vBase.xyz, ${V(L.back)}) + (v - 32768.0) / 100.0 + vNudge + .3 - viewMid) / 400.0;
        float light = dot(c.rgb, vec3(.3, .6, .1)); vec3 col = vTint * (.55 + light); gl_FragColor = vec4(col, 1.0) * .5;
      }`,
  });

  // ---- joining a loaded set to the picture
  function join(set, sprites) {
    const body = bodyOf(set), casters = castersOf(set), hidden = hiddenOf(set), shadows = plain(set, 'shadows', true);
    Object.assign(set, { body, casters, hidden, shadows, solidScene: only(body.g, objectMat(set, false)), softScene: only(body.g, objectMat(set, true)), castScene: only(casters.g, castMat(set)), hiddenScene: only(hidden.g, hiddenMat(set)), count: 0, ghosts: 0 });
    for (const q of [body, casters, hidden, shadows]) q.fill([]);
    Object.assign(S, sprites); sets.push(set);
    tall = Math.max(tall, ...Object.values(sprites).map((s) => s.height_m + 4));
  }
  const inSet = (list, set) => list.filter(([id]) => S[id].set === set);
  join(await loadSet('base', { atlases: man.atlases, sprites: S }), S);
  const ground = plain(sets[0], 'ground', false);

  // Makes sure these figures can be drawn. One that fails to load is left to its stand-in, and tried again next time.
  function need(names) {
    return Promise.all([...new Set(names)].filter((n) => man.figures?.[n] && !sets.some((s) => s.name === n)).map((n) => {
      if (!pending.has(n)) pending.set(n, get(man.figures[n].set).then(async (f) => { join(await loadSet(n, f), f.sprites); api.onSprites?.(Object.keys(f.sprites)); dirty = true; }).catch((e) => console.error('figure', n, e)).finally(() => pending.delete(n)));
      return pending.get(n);
    }));
  }

  // ---- shapes given in metres: stand-ins for art that is not drawn yet, and markings on the ground. They share depth with the sprites.
  function shapes(see, behind = false) {
    const g = new THREE.BufferGeometry(), mat = new THREE.ShaderMaterial({
      uniforms: { viewMid: U.viewMid, lift: { value: behind ? .3 : see ? .12 : 0 } }, side: THREE.DoubleSide, depthTest: true, depthWrite: !see, ...(behind ? { depthFunc: THREE.GreaterDepth } : {}), ...(see ? OVER : { blending: THREE.NoBlending }),
      vertexShader: `attribute vec4 color; varying vec4 vCol; uniform float viewMid, lift;
        void main() { vCol = color; vec3 P = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(${W.x[0].toFixed(4)} * P.x + ${W.x[1].toFixed(4)} * P.y, ${W.y[0].toFixed(4)} * P.x + (${W.y[1].toFixed(4)}) * P.y + (${W.y[2].toFixed(4)}) * P.z, 0.0, 1.0);
          gl_Position.z = (.5 - (dot(P, ${V(L.back)}) + lift - viewMid) / 400.0) * 2.0 - 1.0; }`,
      fragmentShader: 'varying vec4 vCol; void main() { gl_FragColor = vec4(vCol.rgb * vCol.a, vCol.a); }',
    });
    return { scene: only(g, mat), fill(tris) {                // tris: [{ p: [[x,y,z] x3], c: [r,g,b,a] }]
      const P = new Float32Array(tris.length * 9), C = new Float32Array(tris.length * 12);
      tris.forEach((t, i) => { t.p.forEach((q, k) => P.set(q, i * 9 + k * 3)); for (let k = 0; k < 3; k++) C.set(t.c, i * 12 + k * 4); });
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 4)); g.setDrawRange(0, tris.length * 3);
    } };
  }
  const solids = shapes(false), marks = shapes(true), hiddenSolids = shapes(true, true);

  // ---- camera: 1 unit = 1 sprite pixel; zoom 1 = one sprite pixel per screen (CSS) pixel
  const cam = new THREE.OrthographicCamera(-1, 1, -1, 1, 0, 10);          // top < bottom, so y points down
  cam.position.z = 5;
  const view = { x: 0, y: 0, zoom: 1, box: [-500, -500, 500, 500] }, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const size = () => [host.clientWidth || innerWidth, host.clientHeight || innerHeight];
  let dirty = true, background = new THREE.Color('#4a4034');
  const fitZoom = () => { const [w, h] = size(), [a, b, c, d] = view.box; return Math.min(w / (c - a), h / (d - b)); };
  function apply() {
    const [w, h] = size(), pr = renderer.getPixelRatio();
    view.zoom = clamp(view.zoom, Math.min(fitZoom(), .35), 2);
    view.x = clamp(view.x, view.box[0], view.box[2]); view.y = clamp(view.y, view.box[1], view.box[3]);
    const snap = (v) => Math.round(v * view.zoom * pr) / (view.zoom * pr);  // whole screen pixels keep sprites crisp
    const x = snap(view.x - w / 2 / view.zoom), y = snap(view.y - h / 2 / view.zoom);
    cam.left = x; cam.right = x + w / view.zoom; cam.top = y; cam.bottom = y + h / view.zoom;
    cam.updateProjectionMatrix(); aimSun(cam.left, cam.top, cam.right, cam.bottom);
    dirty = true; api.onCamera?.();
  }
  function resize() {
    const [w, h] = size(), pr = renderer.getPixelRatio();
    renderer.setSize(w, h); target.setSize(Math.ceil(w * pr / 2), Math.ceil(h * pr / 2)); apply();
  }
  function zoomAt(f, cx, cy) {
    const z = view.zoom, [w, h] = size();
    view.zoom = clamp(z * f, Math.min(fitZoom(), .35), 2);
    view.x += (cx - w / 2) * (1 / z - 1 / view.zoom); view.y += (cy - h / 2) * (1 / z - 1 / view.zoom); apply();
  }
  const el = renderer.domElement, ptr = new Map();
  let travelled = 0;
  const at = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); if (!ptr.size) travelled = 0; else travelled = 99; ptr.set(e.pointerId, at(e)); });
  el.addEventListener('pointerup', (e) => { const tap = ptr.size === 1 && travelled < 9; ptr.delete(e.pointerId); if (tap) api.onTap?.(...at(e)); });
  el.addEventListener('pointercancel', (e) => ptr.delete(e.pointerId));
  el.addEventListener('pointermove', (e) => {
    const p = ptr.get(e.pointerId), q = at(e);
    if (!p) return;
    if (ptr.size === 1) { travelled += Math.hypot(q[0] - p[0], q[1] - p[1]); if (travelled < 9) { ptr.set(e.pointerId, q); return; } view.x -= (q[0] - p[0]) / view.zoom; view.y -= (q[1] - p[1]) / view.zoom; apply(); }
    if (ptr.size === 2) { const o = [...ptr].find(([id]) => id !== e.pointerId)[1], d = (a) => Math.hypot(a[0] - o[0], a[1] - o[1]); zoomAt(d(q) / Math.max(d(p), 1), (q[0] + o[0]) / 2, (q[1] + o[1]) / 2); }
    ptr.set(e.pointerId, q);
  });
  el.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * .0015), ...at(e)); }, { passive: false });
  new ResizeObserver(resize).observe(host);

  // Windows open and close by growing and shrinking. who: [{ key, x, y, z, height }], the first HOLES of them.
  let watched = [];
  function openWindows() {
    const least = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : .22;
    for (let i = 0; i < HOLES; i++) {
      const w = watched[i], a = hole.at.value[i], s = hole.size.value[i], want = w ? WIDE * L.ppm : 0;
      if (w) { if (s.w !== w.key) { s.z = 0; s.w = w.key; } const [x, y] = there(w.x, w.y), [sx, sy] = screen(x, y, w.z + w.height / 2); if (a.x !== x || a.y !== y || a.z !== w.z) dirty = true; a.set(x, y, w.z, w.height); s.x = sx; s.y = sy; }
      if (s.z !== want) { s.z = Math.abs(want - s.z) < 1 ? want : s.z + (want - s.z) * least; dirty = true; }
    }
    hole.rim.value = 2.2 / view.zoom;
  }
  function draw() {
    openWindows();
    if (!dirty) return;
    dirty = false;
    renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.clear(); for (const s of sets) if (s.count) renderer.render(s.shadows.scene, cam);
    renderer.setRenderTarget(sunMap); renderer.clear(); for (const s of sets) if (s.count) renderer.render(s.castScene, cam);
    renderer.setRenderTarget(null); renderer.setClearColor(background, 1); renderer.clear();
    renderer.render(ground.scene, cam); renderer.render(overlay, cam);
    renderer.render(solids.scene, cam);
    for (const s of sets) if (s.count) renderer.render(s.solidScene, cam);   // every solid pixel of every set first, so the soft edges meet finished depth
    for (const s of sets) if (s.count) renderer.render(s.softScene, cam);
    renderer.render(marks.scene, cam); for (const s of sets) if (s.ghosts) renderer.render(s.hiddenScene, cam); renderer.render(hiddenSolids.scene, cam);
  }
  renderer.setAnimationLoop(() => { api.onFrame?.(performance.now()); draw(); });

  // ---- looking from another side. The camera and the sun never move: the world is turned under them in quarter turns, anticlockwise
  // seen from above, and everything that comes in or goes out of this file in world metres passes through here. Which picture shows a
  // thing from its other side is up to draw.js. The sun therefore always falls the same way on the screen.
  let turn = 0, edges = null;
  const there = (x, y) => [[x, y], [-y, x], [-x, -y], [y, -x]][turn], back = (x, y) => [[x, y], [y, -x], [-x, -y], [-y, x]][turn];
  const placed = (list) => (turn ? list.map(([id, x, y, ...more]) => [id, ...there(x, y), ...more]) : list);
  const turned = (tris) => (turn ? tris.map((t) => ({ ...t, p: t.p.map(([x, y, z]) => [...there(x, y), z]) })) : tris);
  const at3 = (x, y, z) => screen(...there(x, y), z);

  const api = {
    sprites: S, view, apply, renderer, need, figures: man.figures ?? {},
    has: (id) => Boolean(S[id]),
    setGround(list) { ground.fill(placed(list)); dirty = true; },
    get turn() { return turn; },
    // The caller shows the scene again afterwards. The middle of the screen stays the middle.
    setTurn(n) { const [w, h] = size(), m = api.toWorld(w / 2, h / 2); turn = ((n % 4) + 4) % 4; if (edges) api.setBox(...edges); api.lookAt(m.x, m.y); },
    setObjects(list) { const o = order(placed(list).map(([i, x, y, z = 0, dye]) => [i, x, y, z, dye])).map(([i, x, y, z, dye], n) => [i, x, y, z, n + 1, dye]); for (const s of sets) { const mine = inSet(o, s); if (mine.length || s.count) { s.body.fill(mine); s.casters.fill(mine); s.shadows.fill(mine); } s.count = mine.length; } dirty = true; },
    setHidden(list, tris = []) { const o = placed(list.map((g) => [...g.at.slice(0, 3), g.at[3] ?? 0, g.tint])); for (const s of sets) { const mine = inSet(o, s); if (mine.length || s.ghosts) s.hidden.fill(mine); s.ghosts = mine.length; } hiddenSolids.fill(turned(tris)); dirty = true; },   // [{ at: [id, x, y, z], tint: [r, g, b] }]
    setWindows(list) { watched = list; },
    setSolids(tris) { solids.fill(turned(tris)); dirty = true; },
    setMarks(tris) { marks.fill(turned(tris)); dirty = true; },
    setBox(x0, y0, x1, y1) { edges = [x0, y0, x1, y1]; const c = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => at3(x, y, 0)); view.box = [Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])) - 120, Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))]; },
    lookAt(x, y, z = 0, zoom = view.zoom) { [view.x, view.y] = at3(x, y, z); view.zoom = zoom; apply(); },
    fit() { view.zoom = fitZoom() * .98; view.x = (view.box[0] + view.box[2]) / 2; view.y = (view.box[1] + view.box[3]) / 2; apply(); },
    zoomBy(f) { const [w, h] = size(); zoomAt(f, w / 2, h / 2); },
    toScreen(x, y, z = 0) { const [a, b] = at3(x, y, z); return [(a - cam.left) * view.zoom, (b - cam.top) * view.zoom]; },
    toWorld(px, py, z = 0) { const a = (cam.left + px / view.zoom) / W.x[0], b = (cam.top + py / view.zoom - z * W.y[2]) / W.y[0]; const [x, y] = back((a + b) / 2, (a - b) / 2); return { x, y, z }; },
  };
  resize();
  return api;
}
