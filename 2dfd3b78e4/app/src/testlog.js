// The test report: what a real phone does on a real ride. Nothing is sent anywhere; the player saves or shares the file by hand (Menu, Test report).
// Positions are kept as metres from the first one of each visit, so the report shows the path and its wobble but not where in the world it is.
const KEY = 'wasteland-log-', PER = 400, MOST = 60;             // lines in one stored piece; pieces kept, about 24 000 lines
export const version = import.meta.url.match(/\/([0-9a-f]{10})\//)?.[1] ?? 'project';
const t0 = Date.now(), at = () => Math.round((Date.now() - t0) / 100) / 10;
const pieces = () => Object.keys(localStorage).filter((k) => k.startsWith(KEY)).map((k) => +k.slice(KEY.length)).sort((a, b) => a - b);
let n = 0, lines = [], dirty = false, screen_ = 'start';

export function log(kind, ...what) {
  lines.push([at(), kind, ...what]); dirty = true;
  if (lines.length >= PER) { store(); n++; lines = []; }
}
function store() {
  if (!dirty) return; dirty = false;
  try { localStorage.setItem(KEY + n, JSON.stringify(lines)); for (const old of pieces().slice(0, -MOST)) localStorage.removeItem(KEY + old); } catch { /* the save matters more than the report */ drop(5); }
}
const drop = (count) => { for (const k of pieces().slice(0, count)) localStorage.removeItem(KEY + k); };
export const onScreen = (name) => { screen_ = name; log('screen', name); };

export function startLog() {
  try { n = (pieces().at(-1) ?? -1) + 1; } catch { return; }    // no storage in this browser: no report
  const say = (e) => String(e?.stack ?? e?.message ?? e).slice(0, 600), old = console.error;
  log('visit', { version, when: new Date().toISOString(), browser: navigator.userAgent, screen: [innerWidth, innerHeight, devicePixelRatio], cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory ?? null, installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true });
  addEventListener('error', (e) => log('error', say(e.error ?? e.message))); addEventListener('unhandledrejection', (e) => log('error', say(e.reason)));
  console.error = (...a) => { log('error', a.map(say).join(' ')); old(...a); };
  document.addEventListener('visibilitychange', () => { log(document.hidden ? 'hidden' : 'shown'); store(); }); addEventListener('pagehide', store);
  setInterval(store, 10000);
  frames(); position(); screenLock(); battery();
}
function frames() {                                             // every 15 seconds: screen, pictures a second, the slowest tenth and the longest wait in ms
  let last = performance.now(), gaps = [], from = last;
  const step = (now) => {
    if (document.hidden || now - last > 2000) gaps = [], from = now; else gaps.push(now - last);
    last = now;
    if (now - from > 15000) { if (gaps.length > 5) { gaps.sort((a, b) => a - b); log('speed', screen_, Math.round(gaps.length / (now - from) * 1000), Math.round(gaps[Math.floor(gaps.length * .9)]), Math.round(gaps.at(-1))); } gaps = []; from = now; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function position() {                                           // listens in on what the game already asks for; it never asks by itself
  const g = navigator.geolocation; if (!g) { log('no position in this browser'); return; }
  const ask = g.watchPosition.bind(g); let first = null; const r1 = (v, k = 10) => v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * k) / k;
  g.watchPosition = (ok, bad, how) => { log('position', 'asked', how ?? null); return ask((p) => {
    try { const c = p.coords; first ??= { lat: c.latitude, lon: c.longitude }; log('at', r1((c.longitude - first.lon) * 111320 * Math.cos(first.lat * Math.PI / 180)), r1((c.latitude - first.lat) * 110540), r1(c.accuracy), r1(c.speed), r1(c.heading, 1), r1((Date.now() - p.timestamp) / 1000)); } catch { /* the game comes first */ }
    ok(p);
  }, (e) => { log('position', 'failed', e.code, e.message); bad?.(e); }, how); };
}
function screenLock() {                                        // whether the phone lets the game keep the screen on
  const w = navigator.wakeLock; if (!w) { log('stay awake', 'not in this browser'); return; }
  const ask = w.request.bind(w);
  w.request = (kind) => ask(kind).then((l) => { log('stay awake', 'on'); l.addEventListener('release', () => log('stay awake', 'off')); return l; }, (e) => { log('stay awake', 'refused', say1(e)); throw e; });
}
const say1 = (e) => `${e?.name ?? ''} ${e?.message ?? e}`.slice(0, 200);
async function battery() {                                      // Chrome on Android only; iPhones do not tell
  try { const b = await navigator.getBattery?.(); if (!b) return; const tell = () => log('battery', Math.round(b.level * 100), b.charging ? 'charging' : ''); tell(); b.addEventListener('levelchange', tell); } catch { /* not told */ }
}

export async function report() {                                 // gives back a function that makes the file at once, because sharing has to start right at the tap
  store(); const room = await navigator.storage?.estimate?.().catch(() => null), kept = await navigator.storage?.persisted?.().catch(() => null);
  const out = [`Storage used ${Math.round((room?.usage ?? 0) / 1e6)} MB, safe from clearing: ${kept ?? 'unknown'}`,
    'at = metres east, metres north (from the first position of that visit), accuracy m, speed m/s, heading, age s. speed = screen, pictures a second, slowest tenth ms, longest ms.', ''];
  for (const k of pieces()) for (const l of JSON.parse(localStorage.getItem(KEY + k) ?? '[]')) out.push(JSON.stringify(l));
  return (note) => new File([['Wasteland game test report', `Made ${new Date().toISOString()}, version ${version}`, `Note: ${note || '-'}`, ...out].join('\n')], `wasteland-report-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`, { type: 'text/plain' });
}
export const size = () => pieces().reduce((s, k) => s + (localStorage.getItem(KEY + k)?.length ?? 0), 0);
export function clearLog() { for (const k of pieces()) localStorage.removeItem(KEY + k); lines = []; n = 0; log('cleared', version); }
