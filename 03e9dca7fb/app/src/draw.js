// Which pictures stand for which things in the game. Anything without a picture yet gets a plain stand-in shape, and picks
// its picture up by itself once the art pipeline adds one with the right name.
import { kitSprites } from '../../art/web/kit.js';
import { rectPoly } from '../../game/src/geometry.js';
import { animal, box, rgb } from './shapes.js';

const FIGURES = { wanderer: ['scavenger_pistol', 'scavenger'], raider_gunner: ['raider_rifle'], raider_brawler: ['raider_brawler'], bandit: ['bandit', 'raider_marksman'] };   // others: a sprite with the unit's own name
const ANIMALS = { dog: '#8a7150', mountain_lion: '#b08b58', radiation_rat: '#7d7f55', radiation_hound: '#75624f' };
const COLORS = { timber_heap: '#8a6f4d', tyre_pile: '#3b3834', rag_pile: '#8d6b5f', scrap_sheets: '#8b6a52', dead_fridge: '#a9a491', wrecked_car: '#7d5a45', bottle_crates: '#6f7d5c', rubble_heap: '#8c8478', rubbish_bags: '#4a4d4a',
  storage_shed: '#7c5f45', rain_catcher: '#66808a', planter_bed: '#6b7a45', small_generator: '#8f5b3a', cook_stove: '#5c5751', first_aid_post: '#a9a08c', scrap_barricade: '#80644a', lookout_post: '#7a6148' };
export const tint = { player: rgb('#b9cf86'), enemy: rgb('#e0715a') };

export const facingTo = (from, to) => ((Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + 90) / 45) % 8) + 8) % 8;

export function painter(view, data) {
  const S = view.sprites, clips = new Map();                    // "raider_rifle_walk 3" -> its frames in order
  const index = (ids) => { for (const id of ids) { const s = S[id]; if (s.frame === undefined || s.facing === undefined) continue; const k = `${s.name} ${s.facing}`; if (!clips.has(k)) clips.set(k, []); clips.get(k)[s.frame] = id; } };
  index(Object.keys(S)); view.onSprites = index;
  // Each figure's pictures are a download of their own. Call this, and wait for it, before showing these kinds of people.
  const need = (types) => view.need([...new Set(types)].map((type) => (FIGURES[type] ?? [type]).map((n) => n.replace(/_pistol$/, '')).find((n) => view.figures[n])).filter(Boolean));
  const first = (...ids) => ids.find((id) => S[id]);
  const names = (u) => (FIGURES[u.type] ?? [u.type]).filter((n) => u.side || !n.endsWith('_pistol'));   // weapons out only in a fight
  const clip = (u, name) => names(u).map((n) => clips.get(`${n}_${name} ${u.facing ?? 1}`)).find((c) => c?.every(Boolean)) ?? null;

  // u: { type, x, y, z, facing, side, walked, pose: { clip, k } } -> a sprite, or triangles
  function figure(u) {
    const base = names(u).find((n) => S[`${n}_0`]), f = u.facing ?? 1, pose = u.pose && clip(u, u.pose.clip), w = u.walked !== undefined ? clip(u, 'walk') : null;
    if (!base) return { tris: ANIMALS[u.type] ? animal(u.x, u.y, u.z ?? 0, data.units[u.type], (f * 45 - 90) * Math.PI / 180, ANIMALS[u.type]) : box(rectPoly(u.x, u.y, .5, .5), u.z ?? 0, (u.z ?? 0) + data.units[u.type].height, '#8c7b66') };
    const id = pose ? pose[Math.min(pose.length - 1, Math.floor(u.pose.k * pose.length))] : w ? w[Math.floor(u.walked / (S[w[0]].loop_length_m ?? 1.4) * w.length) % w.length] : `${base}_${f}`;
    return { sprite: [id, u.x, u.y, u.z ?? 0] };
  }
  const solid = (type, t, x, y, turn) => ({ tris: box(rectPoly(x, y, t.size[0] * .94, t.size[1] * .94, turn), 0, Math.max(.1, t.height), COLORS[type] ?? '#84725c') });
  const junk = (j) => { const id = first(j.type, `${j.type}_a`); return id ? { sprite: [id, j.x, j.y, 0] } : solid(j.type, data.junk[j.type], j.x, j.y, j.turn); };
  const structure = (e) => { const id = first(`${e.type}_${String(((e.turn % 360) + 360) % 360).padStart(3, '0')}`, e.type); return id ? { sprite: [id, e.x, e.y, 0] } : solid(e.type, data.structures[e.type], e.x, e.y, e.turn); };
  // Broken panels are drawn as pieces of their own, as a low wall until there is a picture for them.
  const kit = { ...data.kit, pieces: { ...data.kit.pieces } }, worn = {};
  for (const [id, p] of Object.entries(data.kit.pieces)) if (p.shape === 'edge') { worn[id] = S[`kit_${id}_broken_000`] ? `${id}_broken` : 'half_wall'; kit.pieces[`${id}_broken`] = { ...p, height: worn[id] === 'half_wall' ? data.kit.broken.low : undefined }; }   // with a picture, the corner posts still stand
  const building = (b, cut = 9) => kitSprites({ ...b, pieces: b.pieces.map((p) => (p.broken ? { ...p, type: worn[p.type] } : p)) }, kit).filter((s) => s[3] < (cut + 1) * data.kit.storey - .2);

  // Shows one whole scene. units may carry a side, so they stay visible as a faint shape behind walls.
  function show({ things = [], sprites = [], units = [] }) {
    const list = [...sprites], tris = [], ghosts = [], faint = [];
    for (const t of things) if (t.sprite) list.push(t.sprite); else tris.push(...t.tris);
    for (const u of units) { const f = figure(u); if (f.sprite) { list.push(f.sprite); if (u.side && !u.gone) ghosts.push({ at: f.sprite, tint: tint[u.side] }); } else { tris.push(...f.tris); if (u.side) faint.push(...f.tris.map((q) => ({ p: q.p, c: [...tint[u.side].map((v) => v * .8), .3] }))); } }
    view.setObjects(list); view.setSolids(tris); view.setHidden(ghosts, faint);
  }
  return { figure, junk, structure, building, show, clip, need };
}
