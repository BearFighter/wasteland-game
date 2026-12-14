// Every texture on the town map is painted here in code at start-up: dirt, weeds, broken asphalt, walls, roofs and signs.
// Same seed, same picture. All of them repeat without a seam.
export function dice(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function noise(w, h, cell, rnd) {                              // smooth noise that wraps at the edges
  const nx = Math.max(1, Math.round(w / cell)), ny = Math.max(1, Math.round(h / cell)), g = Float32Array.from({ length: nx * ny }, rnd), s = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / w * nx, fy = y / h * ny, i = Math.floor(fx), j = Math.floor(fy), u = s(fx - i), v = s(fy - j), at = (a, b) => g[((b % ny) + ny) % ny * nx + ((a % nx) + nx) % nx];
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };

function ground(w, h, seed, from, to, { grain = 14, cells = [64, 24, 8], weights = [.5, .3, .2], push = 1 } = {}) {
  const rnd = dice(seed), [c, g] = canvas(w, h), im = g.createImageData(w, h), n = cells.map((k) => noise(w, h, k, rnd)), a = rgb(from), b = rgb(to);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    let t = n.reduce((s, f, i) => s + f(x, y) * weights[i], 0); t = Math.max(0, Math.min(1, (t - .5) * 2 * push + .5));
    const k = mix(a, b, t), d = (rnd() - .5) * grain; im.data[o] = k[0] + d; im.data[o + 1] = k[1] + d; im.data[o + 2] = k[2] + d; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); return [c, g, rnd];
}
// draws something at x,y and again at the opposite edge, so the pattern still repeats
const around = (w, h, x, y, r, f) => { for (const dx of [0, -w, w]) for (const dy of [0, -h, h]) if (x + dx > -r && x + dx < w + r && y + dy > -r && y + dy < h + r) f(x + dx, y + dy); };
function cracks(g, w, h, rnd, n, color, width = 1) {
  g.strokeStyle = color; g.lineCap = 'round';
  for (let i = 0; i < n; i++) { const pts = [[0, 0]]; let a = rnd() * 7; for (let k = 0; k < 5 + rnd() * 8; k++) { a += (rnd() - .5) * 1.3; const p = pts.at(-1), l = 3 + rnd() * 9; pts.push([p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l]); } const x = rnd() * w, y = rnd() * h; g.lineWidth = width * (.5 + rnd()); around(w, h, x, y, 110, (X, Y) => { g.beginPath(); pts.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](X + p[0], Y + p[1])); g.stroke(); }); }
}
function stones(g, w, h, rnd, n, colors, most = 2.4) { for (let i = 0; i < n; i++) { const r = .5 + rnd() * most, x = rnd() * w, y = rnd() * h, c = colors[Math.floor(rnd() * colors.length)]; around(w, h, x, y, 6, (X, Y) => { g.fillStyle = '#0005'; g.fillRect(X + r * .4, Y + r * .4, r, r * .8); g.fillStyle = c; g.fillRect(X, Y, r, r * .8); }); } }
function tufts(g, w, h, rnd, n, colors) { for (let i = 0; i < n; i++) { const x = rnd() * w, y = rnd() * h, c = colors[Math.floor(rnd() * colors.length)], b = Array.from({ length: 4 }, () => [(rnd() - .5) * 6, -2 - rnd() * 5]); around(w, h, x, y, 10, (X, Y) => { g.strokeStyle = c; g.lineWidth = 1; for (const [dx, dy] of b) { g.beginPath(); g.moveTo(X, Y); g.lineTo(X + dx, Y + dy); g.stroke(); } }); } }

export function groundTextures(L) {                            // for the map's own layers
  const out = {}, keep = (id, [c, g]) => { out[id] = g.getImageData(0, 0, c.width, c.height); };
  const S = 256;
  { const t = ground(S, S, 11, L.dirtDark, L.dirt, { push: 1.5 }); stones(t[1], S, S, t[2], 260, ['#a08e74', '#7b6a54', '#b5a487']); cracks(t[1], S, S, t[2], 9, '#3c30224d'); tufts(t[1], S, S, t[2], 22, ['#7a7448', '#66633d']); keep('dirt', t); }
  { const t = ground(S, S, 12, L.dirtDark, L.yard, { push: 1.2 }); stones(t[1], S, S, t[2], 340, ['#a3937c', '#6d5f4d', '#8b5f45']); cracks(t[1], S, S, t[2], 6, '#3c302240'); tufts(t[1], S, S, t[2], 40, ['#777249', '#68653f']); keep('yard', t); }
  { const t = ground(S, S, 13, L.dirtDark, L.weeds, { push: 1.9 }); tufts(t[1], S, S, t[2], 620, ['#8a8551', '#6b6f43', '#545a37', '#9b8f5c']); stones(t[1], S, S, t[2], 60, ['#988770']); keep('weeds', t); }
  { const t = ground(S, S, 14, L.dirtDark, L.scrub, { push: 1.9 }); tufts(t[1], S, S, t[2], 1100, ['#5c6039', '#45492c', '#777346', '#3b3f27']); keep('scrub', t); }
  { const t = ground(S, S, 15, L.dirt, L.sand); stones(t[1], S, S, t[2], 120, ['#c2ad86', '#86745a']); keep('sand', t); }
  { const t = ground(S, S, 16, L.waterDark, L.marsh, { push: 1.6 }); tufts(t[1], S, S, t[2], 380, ['#77764c', '#4d5238']); keep('marsh', t); }
  { const t = ground(S, S, 17, '#67604f', L.paving, { push: .8 }); cracks(t[1], S, S, t[2], 20, '#2f282066', 1.2); t[1].strokeStyle = '#3a322840'; t[1].lineWidth = 1; for (let i = 0; i < 4; i++) { t[1].strokeRect(i * 64 + .5, -1, 64, S + 2); t[1].strokeRect(-1, i * 64 + .5, S + 2, 64); } stones(t[1], S, S, t[2], 120, ['#978b78', '#5b5143']); keep('paving', t); }
  { const t = ground(S, S, 18, L.waterDark, L.water, { grain: 5, cells: [90, 34, 12], push: 1.5 }); t[1].strokeStyle = '#8d9a7c24'; for (let i = 0; i < 46; i++) { const x = t[2]() * S, y = t[2]() * S, l = 8 + t[2]() * 26; around(S, S, x, y, 40, (X, Y) => { t[1].beginPath(); t[1].moveTo(X, Y); t[1].quadraticCurveTo(X + l / 2, Y - 3, X + l, Y); t[1].stroke(); }); } keep('water', t); }
  // Roads: the picture runs along the road, and its height is stretched to the road's real width.
  const road = (id, seed, w, h, marks) => { const t = ground(w, h, seed, L.asphaltDark, L.asphalt, { push: 1.1, cells: [48, 16, 6] }), [, g, rnd] = t; cracks(g, w, h, rnd, Math.round(w * h / 1500), '#221d1899', 1.1);
    for (let i = 0; i < w / 40; i++) { const x = rnd() * w, y = h * (.15 + rnd() * .7), r = 3 + rnd() * h * .12; around(w, h, x, 1e4, r * 2, () => {}); for (const dx of [0, -w, w]) { g.fillStyle = rnd() < .5 ? '#2b261f80' : '#8472586b'; g.beginPath(); g.ellipse(x + dx, y, r * 1.5, r, rnd() * 3, 0, 7); g.fill(); } }
    const line = (y, size, dash, color) => { for (let x = 0; x < w; x += dash ? 64 : 4) for (let k = 0; k < (dash ? 34 : 4); k += 2) if (rnd() < .68) { g.fillStyle = color; g.fillRect(x + k, y + (rnd() - .5), 2, size * (.6 + rnd() * .5)); } };
    marks(line, h); const edge = g.createLinearGradient(0, 0, 0, h); edge.addColorStop(0, '#8472589c'); edge.addColorStop(.09, '#84725800'); edge.addColorStop(.91, '#84725800'); edge.addColorStop(1, '#8472589c'); g.fillStyle = edge; g.fillRect(0, 0, w, h); keep(id, t); };
  road('road-big', 21, 256, 96, (l, h) => { l(h / 2 - 3, 2, false, L.paint); l(h / 2 + 2, 2, false, L.paint); l(h * .26, 1.6, true, '#b9b09c'); l(h * .74, 1.6, true, '#b9b09c'); });
  road('road-mid', 22, 256, 64, (l, h) => l(h / 2 - 1, 2, true, L.paint));
  road('road-small', 23, 256, 48, () => {});
  return out;
}

// ---- walls and roofs for the ruins. One picture is 6 m wide and one storey high.
export function ruinTextures() {
  const out = {};
  const grime = (g, w, h, rnd, n = 26) => { for (let i = 0; i < n; i++) { const x = rnd() * w, y = rnd() * h * .7, l = 10 + rnd() * h * .5, t = 1 + rnd() * 5; const s = g.createLinearGradient(0, y, 0, y + l); s.addColorStop(0, `rgba(48,33,20,${.1 + rnd() * .28})`); s.addColorStop(1, 'rgba(48,33,20,0)'); g.fillStyle = s; for (const dx of [0, -w, w]) g.fillRect(x + dx, y, t, l); } };
  const hole = (g, x, y, w, h, rnd, boards) => {                // a dead window: dark, a frame, sometimes boards or a jag of glass
    g.fillStyle = '#b3a68c'; g.fillRect(x - 4, y - 4, w + 8, h + 8); g.fillStyle = '#1c1712'; g.fillRect(x, y, w, h);
    const d = g.createLinearGradient(0, y, 0, y + h); d.addColorStop(0, '#0009'); d.addColorStop(1, '#4b3b2a66'); g.fillStyle = d; g.fillRect(x, y, w, h);
    if (boards) for (let i = 0; i < 3; i++) { g.save(); g.translate(x + w / 2, y + h * (.2 + i * .3)); g.rotate((rnd() - .5) * .35); g.fillStyle = ['#7d6546', '#6b553b', '#8a7252'][i]; g.fillRect(-w * .62, -5, w * 1.24, 10); g.restore(); }
    else { g.fillStyle = '#7f94904d'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * rnd()); g.lineTo(x + w * rnd(), y + h * .6); g.lineTo(x + w, y + h); g.fill(); }
    g.fillStyle = '#857660'; g.fillRect(x - 6, y + h + 2, w + 12, 4);
  };
  const W = 256, H = 128;
  { const [c, g, r] = ground(W, H, 31, '#8d8069', '#b7a88b', { grain: 10 }); for (let y = 0; y < H; y += 8) { g.fillStyle = '#4a3c2c80'; g.fillRect(0, y, W, 1.6); g.fillStyle = '#fff2d01c'; g.fillRect(0, y + 2, W, 1.5); } for (let i = 0; i < 18; i++) { g.fillStyle = r() < .6 ? '#5b4a368c' : '#2a2119b0'; g.fillRect(Math.floor(r() * W), Math.floor(r() * 16) * 8 + 2, 10 + r() * 40, 6); } hole(g, 42, 36, 46, 48, r, true); hole(g, 168, 36, 46, 48, r, false); grime(g, W, H, r); out.siding = c; }
  { const [c, g, r] = ground(W, H, 32, '#74503c', '#93684d', { grain: 12 }); for (let y = 0, k = 0; y < H; y += 6, k++) { g.fillStyle = '#b09a7d59'; g.fillRect(0, y, W, 1); for (let x = (k % 2) * 8; x < W; x += 16) g.fillRect(x, y, 1, 6); } for (let i = 0; i < 90; i++) { g.fillStyle = r() < .5 ? '#4d342780' : '#a97d5f70'; g.fillRect(Math.floor(r() * 16) * 16, Math.floor(r() * 21) * 6 + 1, 15, 5); } for (const x of [22, 106, 190]) hole(g, x, 32, 42, 62, r, r() < .4); grime(g, W, H, r); out.brick = c; }
  { const [c, g, r] = ground(W, H, 33, '#77705f', '#9d927c', { grain: 9 }); g.fillStyle = '#4f483c'; g.fillRect(0, 0, W, 9); g.fillStyle = '#b1a58c66'; g.fillRect(0, 9, W, 2); for (const x of [8, 72, 136, 200]) hole(g, x, 30, 48, 66, r, r() < .2); for (let i = 0; i < 5; i++) { g.fillStyle = '#6d3f2459'; g.fillRect(r() * W, 0, 3 + r() * 5, H); } cracks(g, W, H, r, 8, '#2f282080', 1.4); grime(g, W, H, r); out.concrete = c; }
  { const [c, g, r] = ground(W, H, 34, '#86583c', '#a89a88', { grain: 8, push: 1.8 }); for (let x = 0; x < W; x += 8) { g.fillStyle = '#2d221966'; g.fillRect(x, 0, 2, H); g.fillStyle = '#e9dcc21f'; g.fillRect(x + 4, 0, 2, H); } for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(116,70,42,${.08 + r() * .2})`; g.beginPath(); g.ellipse(r() * W, r() * H, 4 + r() * 16, 6 + r() * 24, 0, 0, 7); g.fill(); } grime(g, W, H, r); out.metal = c; }
  { const [c, g, r] = ground(W, H, 35, '#3c4a4a', '#6d7f7c', { grain: 6, push: 1.5 }); for (let x = 0; x < W; x += 32) for (const y of [4, 66]) { const d = r(); g.fillStyle = d < .34 ? '#17130fe6' : d < .5 ? '#a8b7aa59' : '#25302f66'; g.fillRect(x + 3, y, 27, 56); if (d > .5 && d < .72) { g.strokeStyle = '#c5d0c03d'; g.beginPath(); g.moveTo(x + 4, y + 50 * r()); g.lineTo(x + 29, y + 50 * r()); g.stroke(); } } g.fillStyle = '#8d8069'; for (let x = 0; x < W; x += 32) g.fillRect(x, 0, 3, H); g.fillRect(0, 0, W, 4); g.fillRect(0, 62, W, 3); grime(g, W, H, r, 34); out.glass = c; }
  const R = 256;
  { const [c, g, r] = ground(R, R, 41, '#6b5c4d', '#93806a', { grain: 10 }); for (let y = 0, k = 0; y < R; y += 12, k++) { g.fillStyle = '#1f191480'; g.fillRect(0, y, R, 2); for (let x = (k % 2) * 8; x < R; x += 16) { g.fillStyle = `rgba(${r() < .5 ? '20,15,10' : '170,140,105'},${r() * .22})`; g.fillRect(x, y + 2, 15, 10); } } for (let i = 0; i < 18; i++) { g.fillStyle = r() < .4 ? '#2b221ac0' : '#a98a64b0'; g.fillRect(Math.floor(r() * 16) * 16, Math.floor(r() * 21) * 12 + 2, 16 * Math.ceil(r() * 3), 10 * Math.ceil(r() * 2)); } out.shingle = c; }
  { const [c, g, r] = ground(R, R, 42, '#6f6754', '#968a75', { grain: 14, push: 1.3 }); cracks(g, R, R, r, 16, '#2a231c99', 1.5); for (let i = 0; i < 12; i++) { const x = r() * R, y = r() * R, s = 8 + r() * 26; around(R, R, x, y, 60, (X, Y) => { g.fillStyle = '#332c2459'; g.beginPath(); g.ellipse(X, Y, s * 1.4, s, 0, 0, 7); g.fill(); }); } stones(g, R, R, r, 300, ['#9a8f7a', '#4b4337', '#8a5a3e']); out.tar = c; }
  { const [c, g, r] = ground(R, R, 43, '#54483a', '#7d6d59', { grain: 20, push: 1.6 }); stones(g, R, R, r, 900, ['#8f8270', '#6d5f4d', '#8b5f45', '#4e4437'], 9); for (let i = 0; i < 16; i++) { g.save(); g.translate(r() * R, r() * R); g.rotate(r() * 7); g.fillStyle = r() < .5 ? '#7d6546' : '#574732'; g.fillRect(-22, -2, 30 + r() * 24, 4); g.restore(); } out.rubble = c; }
  return out;
}

// ---- signs. Plain shapes on a 24 x 24 grid.
export const GLYPHS = {
  monument: 'M10 19 10.6 6 12 3 13.4 6 14 19ZM6 19h12v2.5H6Z', artwork: 'M12 2.5 14.6 9l7 .4-5.4 4.4 1.8 6.8L12 16.8l-6 3.8 1.8-6.8L2.4 9.4l7-.4Z', viewpoint: 'M12 5C7 5 3 9 1.5 12 3 15 7 19 12 19s9-4 10.5-7C21 9 17 5 12 5Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Z',
  attraction: 'M5 21V4l14 4.5L7.5 13v8Z', ruins: 'M3 21V8l3 2V5l3 3 1 13ZM13 21v-9l3-3v4l3-6 2 4v10Z', park: 'M12 2 18 10h-3l4.5 6H13.5v5.5h-3V16H4.5L9 10H6Z', fountain: 'M11 4h2v9h-2ZM4 13h16l-2 4H6ZM8 18h8v3H8ZM6 9c0-4 4-4 5-1-2-1-3 0-3 2ZM18 9c0-4-4-4-5-1 2-1 3 0 3 2Z',
  museum: 'M12 3 21 8v2H3V8ZM5 11h2.5v7H5ZM10.8 11h2.4v7h-2.4ZM16.500 11H19v7h-2.500ZM3 19h18v2.500H3Z', theatre: 'M4 4h16v8c0 5-4 9-8 9s-8-4-8-9Zm3 4v2.500h3.500V8Zm6.500 0v2.500H17V8ZM8 14c1 3 7 3 8 0Z', library: 'M3 5c4-1.500 7-1 8.300.8V20c-2-1.500-5-1.800-8.300-1ZM21 5c-4-1.500-7-1-8.300.8V20c2-1.500 5-1.800 8.300-1Z',
  hall: 'M4 21V10h16v11h-5.500v-6h-5v6ZM11.200 2h7v4h-5.500v3h-1.500Z', sports: 'M2 9h3V6h3v5h8V6h3v3h3v6h-3v3h-3v-5H8v5H5v-3H2Z', station: 'M6 3h12a2 2 0 0 1 2 2v11l-3 3 1.500 2.500H16L14.800 19H9.200L8 21.500H5.500L7 19l-3-3V5a2 2 0 0 1 2-2Zm1 3v5h10V6Zm1 7v2.500h2.500V13Zm5.500 0v2.500H16V13Z',
  harbour: 'M10.800 7.500a3 3 0 1 1 2.400 0V10H17v2.300h-3.800v6.200c2.600-.5 4-2 4.300-4.500h2.500c-.5 5-4 7.500-8 7.500s-7.500-2.500-8-7.500h2.500c.3 2.500 1.700 4 4.300 4.500v-6.200H7V10h3.800Z', store: 'M4 8h16l-1.500 13h-13ZM8 8c0-7 8-7 8 0h-2c0-4-4-4-4 0Z', fuel: 'M4 21V4h10v7h2.500v6.500c0 1 1.500 1 1.500 0V9l-2.500-2.500L17 5l3.500 3.500v9.500c0 3-5.500 3-5.500 0v-4H14v7Zm2.500-14.500v4h5v-4Z',
  own: 'M6 22V3h12l-3 4.500 3 4.500H8.500v10Z', camp: 'M12 3 22 20h-7l-3-6-3 6H2Z',
};
export function sign(glyph, { face = '#3a3229', edge = '#d9763f', ink = '#f3e9d6', text = null } = {}) {   // a sheet-metal sign on a post
  const w = 88, h = 116, [c, g] = canvas(w, h), r = dice(glyph.length * 97 + (text ? text.charCodeAt(0) : 0));
  g.fillStyle = '#0006'; g.beginPath(); g.ellipse(48, 111, 20, 4.500, 0, 0, 7); g.fill();
  g.fillStyle = '#2b231b'; g.fillRect(40, 70, 8, 42); g.fillStyle = '#6b563f'; g.fillRect(40, 70, 4, 42);
  g.save(); g.translate(44, 42); g.rotate(-.03); g.shadowColor = '#000a'; g.shadowBlur = 6; g.shadowOffsetY = 3; g.fillStyle = edge; g.beginPath(); g.roundRect(-38, -38, 76, 76, 11); g.fill(); g.shadowColor = 'transparent';
  g.fillStyle = face; g.beginPath(); g.roundRect(-33, -33, 66, 66, 7); g.fill(); g.save(); g.clip(); for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(${r() < .5 ? '190,96,48' : '12,9,6'},${.08 + r() * .2})`; g.beginPath(); g.ellipse((r() - .5) * 70, (r() < .5 ? -1 : 1) * (18 + r() * 16), 2 + r() * 10, 2 + r() * 6, 0, 0, 7); g.fill(); } g.restore();
  g.fillStyle = ink; if (text) { g.font = '700 44px Bahnschrift, "Roboto Condensed", "Arial Narrow", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, 3); } else { g.translate(-25, -25); g.scale(50 / 24, 50 / 24); g.fill(new Path2D(GLYPHS[glyph]), 'evenodd'); }
  g.restore(); return g.getImageData(0, 0, w, h);
}
export function chevron(color) { const [c, g] = canvas(48, 48); g.strokeStyle = color; g.lineWidth = 9; g.lineJoin = g.lineCap = 'round'; g.beginPath(); g.moveTo(15, 10); g.lineTo(32, 24); g.lineTo(15, 38); g.stroke(); return g.getImageData(0, 0, c.width, c.height); }
