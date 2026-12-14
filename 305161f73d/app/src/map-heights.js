// Measured heights and roof types for buildings whose height the open map does not know. One small file per zoom 14 square,
// made by app/town-build/heights.py. Where there is no file, the map's own value is used.
const N = 2 ** 14, squareOf = (lon, lat) => [(lon + 180) / 360 * N, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N], CELL = 64;
export function heightBook(base = new URL('./town-data/', import.meta.url).href, get = (u) => fetch(u).then((r) => (r.ok ? r.json() : null))) {
  let list = null; const squares = new Map();
  const load = async (k) => { list ??= get(`${base}heights.json`).then((l) => new Set(l ?? []), () => new Set()); if (!(await list).has(k)) return null; const d = await get(`${base}heights/${k}.json`).catch(() => null); if (!d) return null; const grid = new Map(); d.x.forEach((x, i) => { const c = `${x >> 6},${d.y[i] >> 6}`; if (!grid.has(c)) grid.set(c, []); grid.get(c).push(i); }); return { ...d, grid }; };
  return {
    // Makes sure the squares around a point are here. Says whether anything new arrived.
    async near({ lat, lon }) {
      const [x, y] = squareOf(lon, lat).map(Math.floor); let fresh = false;
      await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map(async (j) => { const k = `${x + i}-${y + j}`; if (squares.has(k)) return; squares.set(k, null); const d = await load(k); if (d) { squares.set(k, d); fresh = true; } })));
      return fresh;
    },
    // The tallest measured building standing inside this outline (a ring of [lon, lat]), as { h, roof: 'pitched' | 'flat' | 'complex' }.
    inside(ring) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; const r = ring.map(([lon, lat]) => { const p = squareOf(lon, lat); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); return p; });
      const sx = Math.floor((x0 + x1) / 2), sy = Math.floor((y0 + y1) / 2), d = squares.get(`${sx}-${sy}`); if (!d) return null;
      const to = (v, s) => (v - s) * 4096, q = r.map(([x, y]) => [to(x, sx), to(y, sy)]); let best = null;
      for (let cx = Math.floor(to(x0, sx) / CELL); cx <= Math.floor(to(x1, sx) / CELL); cx++) for (let cy = Math.floor(to(y0, sy) / CELL); cy <= Math.floor(to(y1, sy) / CELL); cy++) for (const i of d.grid.get(`${cx},${cy}`) ?? []) {
        if (best !== null && d.h[i] <= d.h[best]) continue; let k = false; const x = d.x[i], y = d.y[i];
        for (let a = 0, b = q.length - 1; a < q.length; b = a++) if (q[a][1] > y !== q[b][1] > y && x < ((q[b][0] - q[a][0]) * (y - q[a][1])) / (q[b][1] - q[a][1]) + q[a][0]) k = !k;
        if (k) best = i;
      }
      return best === null ? null : { h: d.h[best] / 10, roof: ['pitched', 'flat', 'complex'][d.roof[best]] };
    },
  };
}
