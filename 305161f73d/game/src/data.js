// The data files and the check that they fit together. Works in a browser and in Node: pass in how to read one file.
import { problems, readPieces } from './building.js';
import { housePieces } from './mapgen.js';
export const FILES = { settings: 'settings', units: 'units', weapons: 'weapons', behaviours: 'behaviours', junk: 'junk', startingLot: 'starting_lot', structures: 'structures', kit: 'kit', recipes: 'recipes', encounters: 'encounters', maps: 'maps', loot: 'loot', places: 'places', life: 'life', palettes: 'palettes', text: 'text' };

export async function loadData(readJson) {
  const data = {};
  for (const [key, file] of Object.entries(FILES)) data[key] = await readJson(file);
  const wrong = checkData(data);
  if (wrong.length) throw new Error(`Data files have ${wrong.length} problem(s):\n- ${wrong.join('\n- ')}`);
  return data;
}

export function checkData(d) {
  const out = [], say = (ok, text) => { if (!ok) out.push(text); }, num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const mats = new Set(Object.values(d.junk).flatMap((j) => Object.keys(j.yields)));
  for (const [id, u] of Object.entries(d.units)) {
    for (const k of ['radius', 'height', 'health', 'move', 'charge']) say(num(u[k]) && u[k] > 0, `units.${id}: ${k} must be a number above 0`);
    say(u.weapons?.length, `units.${id}: needs at least one weapon`);
    for (const w of u.weapons ?? []) { say(d.weapons[w], `units.${id}: no weapon called "${w}"`); if (d.weapons[w]) say(num(u.skills?.[d.weapons[w].skill]), `units.${id}: needs the skill "${d.weapons[w].skill}" to use ${w}`); }
    say(d.behaviours[u.behaviour], `units.${id}: no behaviour called "${u.behaviour}"`); say(d.text[id], `text: no name for ${id}`);
  }
  for (const [id, w] of Object.entries(d.weapons)) {
    say(['ranged', 'melee'].includes(w.kind), `weapons.${id}: kind must be ranged or melee`); say(num(w.damage), `weapons.${id}: damage must be a number`); say(d.text[id], `text: no name for ${id}`);
    say(['physical', 'energy', 'radiation'].includes(w.damageType), `weapons.${id}: damageType must be physical, energy or radiation`);
    if (w.kind === 'ranged') say(num(w.range?.short) && w.range.long >= w.range.short, `weapons.${id}: needs range short and long`);
    for (const x of w.extras ?? []) say(['damage', 'pierce'].includes(x.effect), `weapons.${id}: extra effect must be damage or pierce`);
  }
  const costs = { ...Object.fromEntries(Object.entries(d.structures).map(([k, v]) => [`structures.${k}`, v])), ...Object.fromEntries(Object.entries(d.kit.pieces).map(([k, v]) => [`kit.${k}`, v])), ...Object.fromEntries(Object.entries(d.recipes).map(([k, v]) => [`recipes.${k}`, v])) };
  for (const [id, t] of Object.entries(costs)) {
    for (const m of Object.keys(t.materials ?? {})) say(mats.has(m), `${id}: no junk gives "${m}"`);
    const st = t.needsStation ?? t.station; if (st) say(d.structures[st], `${id}: no structure called "${st}"`);
  }
  for (const [id, j] of Object.entries(d.startingLot.junk)) say(d.junk[id] && Number.isInteger(j), `starting_lot: no junk called "${id}"`);
  for (const [id, e] of Object.entries(d.encounters)) {
    say(d.places.kinds[e.kind], `encounters.${id}: no kind of place called "${e.kind}"`); say(d.text[id], `text: no name for ${id}`);
    for (const u of e.enemies) say(d.units[u], `encounters.${id}: no unit called "${u}"`);
  }
  for (const [id, s] of Object.entries(d.loot.spots)) for (const m of Object.keys(s.gives)) say(mats.has(m), `loot.${id}: no junk gives "${m}"`);
  for (const [id, p] of Object.entries(d.loot.places)) say(p.parts >= p.spots, `loot.${id}: needs at least one part per spot`);
  for (const [id, e] of Object.entries(d.encounters)) if (e.place) { say(d.loot.places[e.place.size], `encounters.${id}: no place size "${e.place.size}"`); for (const s of e.place.spots ?? []) say(d.loot.spots[s], `encounters.${id}: no search spot "${s}"`); }
  for (const [id, m] of Object.entries(d.maps)) for (const b of m.buildings ?? []) for (const p of problems(b.pieces, d.kit)) out.push(`maps.${id}: building piece ${JSON.stringify(p.piece)}: ${p.code}`);
  for (const id of Object.keys(d.places.houses)) for (const p of problems(housePieces(d, id), d.kit)) out.push(`places.${id}: ${JSON.stringify(p.piece)}: ${p.code}`);
  for (const [id, k] of Object.entries(d.places.kinds)) { for (const p of Object.keys(k.props)) say(d.places.props[p], `places.${id}: no prop called "${p}"`); for (const h of k.houses) say(d.places.houses[h], `places.${id}: no house called "${h}"`); }
  for (const l of [...Object.values(d.life.raids.groups), [d.life.arrivals.type]]) for (const u of l) say(d.units[u], `life: no unit called "${u}"`);
  for (const k of ['person', 'animal']) say(d.life.pack[k] === null || (Number.isInteger(d.life.pack[k]) && d.life.pack[k] >= 0), `life.pack.${k}: a whole number, or null while undecided`);
  for (const k of d.life.pack.rare) say(mats.has(k), `life.pack.rare: no junk gives "${k}"`); for (const k of d.life.pack.equipment) say(d.text[k], `text: no name for ${k}`);
  say(d.life.beacon.levels.length && d.life.beacon.levels.every((l, i) => d.text[l.stage] && (!i || (num(l.price) && num(l.widen) && Object.keys(l.materials).every((m) => mats.has(m))))), 'life.beacon: every level needs a stage with a name, and every upgrade a price, a width and materials that exist');
  for (const l of Object.values(d.life.landmarks.pools)) for (const e of l) say(d.encounters[e], `life: no encounter called "${e}"`);
  for (const id of [...Object.keys(d.structures), ...Object.keys(d.kit.pieces), ...Object.keys(d.junk), ...Object.keys(d.loot.spots)]) say(d.text[id], `text: no name for ${id}`);
  if (d.startingLot.ruin) for (const p of problems(readPieces(d.startingLot.ruin.rows, d.kit), d.kit)) out.push(`starting_lot.ruin: ${JSON.stringify(p.piece)}: ${p.code}`);
  return out;
}
