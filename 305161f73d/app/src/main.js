// Starts the game, keeps the save, and switches between the title, camp, town and fight screens.
import { loadData } from '../../game/src/data.js';
import * as R from '../../game/src/game.js';
import { RuleError } from '../../game/src/errors.js';
import { groundTiles } from '../../game/src/mapgen.js';
import { Rng } from '../../game/src/rng.js';
import { createView } from './view.js';
import { painter } from './draw.js';
import { campScreen } from './camp.js';
import { fightScreen } from './fight.js';
import { townScreen } from './town.js';
import { visitScreen } from './visit.js';
import { sfx, sound } from './sound.js';
import { $, bag, btn, closeSheet, h, put, sheet, toast, deny, words } from './ui.js';

const SLOT = 'wasteland-save';
const G = { game: null, battle: null };
let screens, now = null, warned = false;

G.save = () => { try { localStorage.setItem(SLOT, R.save(G.game)); } catch { if (!warned) { warned = true; toast('This browser would not store the save. Use Menu, Save to a file.'); } } };
G.go = (name, ...arg) => { closeSheet(); now?.leave?.(); $('title')?.remove(); now = screens[name]; now.enter(...arg); };
// Waits for the pictures of everyone in the next scene, but never for long: whoever is late is drawn as a plain shape until they arrive.
const ready = (then, types) => { let slow = setTimeout(() => toast('Getting everyone ready…'), 500); return Promise.race([G.paint.need(types, G.battle?.state.map.draw?.buildings ?? []), new Promise((r) => setTimeout(r, 12000))]).finally(() => clearTimeout(slow)).then(then); };
const fighters = () => G.battle.state.units.map((u) => u.type), campers = () => [...G.game.party, ...G.game.settlers].map((p) => p.type);
G.fight = (start) => { try { G.battle = start(R); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(G.t(e.code)); return; } G.from = G.game.battle.raid ? 'camp' : 'town'; G.save(); const b = G.battle; return ready(() => { if (G.battle === b) G.go('fight', b); }, fighters()); };
// The same ground however far the camp has grown: made once, large enough for the widest, and moved along with everything on the lot.
G.campTiles = (lot = G.game.settlement.lot) => { const L = G.data.startingLot, most = G.data.life.beacon.levels.reduce((n, l) => n + (l.widen ?? 0), 0), d = lot.grown ?? 0; return groundTiles(new Rng(7), L.width, L.depth, { weeds: 9, edge: 28 + most }).map(([id, x, y]) => [id, x + d, y + d]); };

G.fightOver = () => {
  const { t } = G, raid = G.game.battle.raid, searched = G.game.battle.place && G.battle.state.over.winner === 'player', r = R.endEncounter(G.data, G.game), everyone = [...G.game.party, ...G.game.settlers], back = () => G.go(G.game.raid || raid ? 'camp' : G.from);
  G.battle = null; G.save(); if (!searched) sfx(r.won ? 'win' : 'lose', { vary: 0 }); r.news.forEach((n, i) => setTimeout(() => sfx(n.kind === 'raid' ? 'raid' : 'arrival', { vary: 0 }), 1400 + i * 900));
  const news = r.news.map((n) => h('p', { class: n.kind === 'raid' ? 'bad' : 'good' }, n.kind === 'raid' ? 'Smoke on the horizon. Raiders are heading for your camp.' : `${n.name} heard about your camp and has moved in.`));
  const say = [r.won ? h('p', {}, raid ? 'The camp is safe.' : 'The place is yours.') : h('p', {}, raid ? 'They drove you off. The camp is still standing.' : 'You had to fall back.'), r.down.length ? h('p', { class: 'dim' }, `Went down: ${r.down.map((id) => { const p = everyone.find((q) => q.id === id); return p?.name ?? t(p?.type); }).join(', ')}. Everyone is back on their feet.`) : null, news];
  const found = Object.values(r.found).some(Boolean) ? h('p', { class: 'good' }, `You brought back ${bag(Object.fromEntries(Object.entries(r.found).map(([k, n]) => [t(k).toLowerCase(), n])))}.`) : null;
  sheet(r.won ? 'You won' : 'You lost', [say, found, h('div', { class: 'row' }, btn('Head back', () => closeSheet(), { class: 'go' }))], back);
};

// ---- menu, title and saves
function saveFile() { const a = h('a', { href: URL.createObjectURL(new Blob([R.save(G.game)], { type: 'application/json' })), download: 'wasteland-save.json' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function openSave(text) { const got = R.load(G.data, text); G.game = got.game; G.battle = got.battle; return resume(); }
function resume() { const b = G.battle; if (b) G.from = G.game.battle.raid ? 'camp' : 'town'; return ready(() => { if (G.battle !== b) return; if (b) G.go('fight', b); else G.go(G.game.town.riding ? 'town' : 'camp'); }, [...campers(), ...(b ? fighters() : [])]); }
const opener = () => h('label', { class: 'file' }, 'Open a save file', h('input', { type: 'file', accept: '.json', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { await openSave(await f.text()); G.save(); } catch (err) { console.error(err); toast('That is not a save from this game.'); } } }));
G.menu = () => sheet('Menu', [h('p', { class: 'dim' }, 'The game saves by itself in this browser. Save to a file to move it to another device.'), h('div', { class: 'row' }, btn('Save to a file', saveFile, { class: 'go' }), opener()), h('div', { class: 'row' }, ['sounds', 'music'].map((k) => btn(`${k === 'music' ? 'Music' : 'Sounds'}: ${sound[k] ? 'on' : 'off'}`, () => { sound.toggle(k); G.menu(); }, { 'aria-pressed': String(sound[k]) }))), h('div', { class: 'row' }, btn('Start again', () => sheet('Start again?', [h('p', {}, 'This wipes the camp, the people and the map saved in this browser.'), h('div', { class: 'row' }, btn('Wipe it and start again', () => { localStorage.removeItem(SLOT); closeSheet(); now?.leave?.(); now = null; title(); }, { class: 'alarm' }))])))]);

async function title() {
  await ready(() => {}, ['wanderer', 'dog']);
  put('top'); put('bar'); put('panel'); $('title')?.remove();
  const demo = R.newGame(G.data, { companion: 'dog', seed: 12 }), c = screens.camp; G.game = demo; c.enter(); put('top'); put('bar'); put('panel');
  const start = (companion) => { G.game = R.newGame(G.data, { companion, seed: crypto.getRandomValues(new Uint32Array(1))[0], name: null }); G.battle = null; G.save(); ready(() => G.go('camp'), campers()); };
  document.body.append(h('section', { id: 'title' }, h('div', {}, h('h1', {}, 'Half a house, and it is yours'), h('p', {}, 'You have a scrap pistol, a pipe wrench and one good friend. Who came with you?'), h('div', { class: 'two' }, btn(G.t('dog'), () => start('dog'), { class: 'go' }), btn(G.t('mountain_lion'), () => start('mountain_lion'), { class: 'go' })), opener())));
}

try {
  G.data = await loadData((f) => fetch(new URL(`../../game/data/${f}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`${f}.json: ${r.status}`); return r.json(); }));
  G.t = words(G.data); G.view = await createView($('world')); G.paint = painter(G.view, G.data);
  screens = { camp: campScreen(G), fight: fightScreen(G), town: townScreen(G), visit: visitScreen(G) };
  G.view.onTap = (x, y) => { if (!$('title')) now?.tap(x, y); }; G.view.onFrame = (ms) => now?.frame?.(ms); G.view.onCamera = () => now?.camera?.();
  const kept = localStorage.getItem(SLOT);
  if (kept) { try { await openSave(kept); } catch (e) { console.error(e); localStorage.setItem(`${SLOT}-old`, kept); await title(); toast("The old save does not fit this version. A copy was kept."); } } else await title();
  $('boot').remove();
  if (location.hash === '#debug') { window.G = G; G.sound = sound; }                  // for testing from the browser console
} catch (e) { console.error(e); $('boot').textContent = 'The game could not start. Reload the page, or check that the server is running.'; }
