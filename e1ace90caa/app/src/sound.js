// Sound effects and music. Browsers only allow sound after the first tap, so everything waits for that.
// The files come from tools/build_audio.py. A name with _1, _2 ... has several takes, and one is picked each time.
const url = (n) => new URL(`../audio/${n}.m4a`, import.meta.url).href;
const TAKES = { pistol: 2, rifle: 2, swing: 2, melee: 3, bullet_hit: 2, blocked: 2, dog: 2, step: 3, knock: 3 };
const MUTED = new Set(['step']);                              // only a clothing pat stood in for footsteps and it sounded rough: silent until there are real ones
const ONCE = ['fall', 'lion', 'hound', 'rat', 'clear', 'search', 'place', 'take_down', 'coins', 'craft', 'click', 'deny', 'arrival', 'win', 'lose', 'raid', 'whistle'];
const SLOT = 'wasteland-sound';

const on = { sounds: true, music: true, ...read() };
let ctx = null, want = null, playing = null;
const clips = new Map(), last = new Map();
function read() { try { return JSON.parse(localStorage.getItem(SLOT)) ?? {}; } catch { return {}; } }

async function wake() {
  if (!ctx) {
    const Ctx = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctx) return;
    ctx = new Ctx();
    for (const n of [...ONCE, ...Object.entries(TAKES).flatMap(([k, c]) => Array.from({ length: c }, (_, i) => `${k}_${i + 1}`))])
      fetch(url(n)).then((r) => { if (!r.ok) throw new Error(`${n}: ${r.status}`); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b)).then((b) => clips.set(n, b)).catch((e) => console.error('sound', n, e));
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  music(want);
}
addEventListener('pointerup', wake); addEventListener('keydown', wake);
document.addEventListener('visibilitychange', () => { if (document.hidden) { playing?.el.pause(); ctx?.suspend(); } else if (ctx) wake(); });

export function sfx(name, { gain = 1, vary = .06 } = {}) {
  if (!on.sounds || MUTED.has(name) || !ctx || ctx.state !== 'running') return;
  let n = name;
  if (TAKES[name]) { let i = 1 + Math.floor(Math.random() * TAKES[name]); if (i === last.get(name)) i = i % TAKES[name] + 1; last.set(name, i); n = `${name}_${i}`; }
  const b = clips.get(n);
  if (!b) return;
  const s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = b; s.playbackRate.value = 1 + (Math.random() * 2 - 1) * vary; g.gain.value = gain;
  s.connect(g).connect(ctx.destination); s.start();
}

// name: camp, fight or raid, or null for silence. Fades between tracks; only the one in use is ever downloaded.
export function music(name) {
  want = name;
  if (!ctx) return;
  const go = on.music ? name : null;
  if (playing && playing.name === go) { if (playing.el.paused && !document.hidden) playing.el.play().catch(() => {}); return; }
  if (playing) { const old = playing; fade(old, 0, 900, () => { old.el.pause(); old.el.removeAttribute('src'); old.el.load(); }); playing = null; }
  if (!go) return;
  const el = new Audio(url(`music_${go}`));
  el.loop = true; el.volume = 0; playing = { name: go, el };
  el.play().catch(() => {}); fade(playing, 1, 1800);
}
function fade(t, to, ms, done) {
  clearInterval(t.timer); const from = t.el.volume, t0 = performance.now();
  t.timer = setInterval(() => { const k = Math.min(1, (performance.now() - t0) / ms); t.el.volume = from + (to - from) * k; if (k === 1) { clearInterval(t.timer); done?.(); } }, 40);
}

export const sound = {
  get sounds() { return on.sounds; }, get music() { return on.music; },
  toggle(k) { on[k] = !on[k]; try { localStorage.setItem(SLOT, JSON.stringify(on)); } catch { /* the choice just lasts for this visit */ } if (k === 'music') music(want); },
  state: () => ({ ready: ctx?.state ?? 'waiting for a tap', clips: clips.size, music: playing && { name: playing.name, at: playing.el.currentTime, paused: playing.el.paused } }),
};
// What each weapon sounds like. A weapon not listed uses its kind.
const WEAPONS = { scrap_pistol: 'pistol', homemade_rifle: 'rifle', dog_bite: 'dog', lion_claws: 'lion', rat_bite: 'rat', hound_bite: 'hound' };
export const weaponSound = (id, w) => WEAPONS[id] ?? (w.kind === 'ranged' ? 'pistol' : 'swing');
