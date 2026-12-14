// The camp: clear junk, place structures, put buildings together piece by piece, look after people. All rules are the engine's.
import * as S from '../../game/src/settlement.js';
import * as L from '../../game/src/life.js';
import { canCarry, unpack } from '../../game/src/sharing.js';
import { buildingShapes } from '../../game/src/building.js';
import { pointInPoly, rectPoly } from '../../game/src/geometry.js';
import { Ground } from '../../game/src/paths.js';
import { RuleError } from '../../game/src/errors.js';
import { area, outline, ring } from './shapes.js';
import { facingTo } from './draw.js';
import { music, sfx } from './sound.js';
import { bagWords, beaconWords, chestSheet } from './store.js';
import { $, bag, btn, closeSheet, dial, floater, h, put, sheet, toast, deny } from './ui.js';

const SIDES = ['s', 'e', 'n', 'w'], GOOD = '#b9cf86', BAD = '#e0715a';

export function campScreen(G) {
  const { data, view, paint, t } = G;
  let mode = null, picked = null, folk = new Map(), ground = null, walking = null, work = null;
  const s = () => G.game.settlement;
  const ask = (f) => { try { return f(); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); return null; } };
  const why = (f) => { const keep = G.game.settlement; G.game.settlement = structuredClone(keep); try { f(G.game.settlement); return null; } catch (e) { if (!(e instanceof RuleError)) throw e; return e.code; } finally { G.game.settlement = keep; } };

  // ---- where everyone stands: near the fire, never inside anything
  function settle(all = false) {
    ground = new Ground(S.settlementMap(data, s()));
    const mesh = ground.mesh(0.4), fire = s().structures.find((e) => e.type === 'camp_fire') ?? s().structures[0] ?? { x: s().lot.width / 2, y: s().lot.depth / 2 }, now = new Set(L.people(G.game).map((p) => p.id));
    for (const id of folk.keys()) if (!now.has(id)) folk.delete(id);
    for (const p of L.people(G.game)) {
      const f = folk.get(p.id);
      if (f && !all && ground.index(f) >= 0 && !mesh[ground.index(f)]) continue;
      for (let k = 6; k < 900; k++) {
        const a = k * 2.399963, r = 0.45 * Math.sqrt(k) + .6, q = { x: fire.x + Math.cos(a) * r, y: fire.y + Math.sin(a) * r, z: 0 };
        if (ground.index(q) < 0 || mesh[ground.index(q)] || [...folk].some(([id, o]) => id !== p.id && Math.hypot(o.x - q.x, o.y - q.y) < 1.3)) continue;
        folk.set(p.id, { ...q, facing: facingTo(q, fire) }); break;
      }
    }
  }

  // ---- placing things
  const cost = (type) => (data.structures[type] ?? data.kit.pieces[type]);
  function nearestBay(x, y, z) {                                // the building, and the bay of its own frame, under a point
    let best = null;
    for (const b of s().buildings) {
      const r = -(b.turn ?? 0) * Math.PI / 180, dx = x - b.x, dy = y - b.y, u = (dx * Math.cos(r) - dy * Math.sin(r)) / data.kit.bay, v = (dx * Math.sin(r) + dy * Math.cos(r)) / data.kit.bay;
      const d = Math.min(...b.pieces.filter((p) => data.kit.pieces[p.type].shape === 'bay' && p.storey <= z).map((p) => Math.hypot(p.x - u, p.y - v)));
      if (!best || d < best.d) best = { b, u, v, d };
    }
    return best && best.d < 1.6 ? best : null;
  }
  function plan(px, py) {                                       // what would be built at this point of the screen
    const m = mode;
    if (data.structures[m.type]) { const w = view.toWorld(px, py); m.at = { x: Math.round(w.x * 10) / 10, y: Math.round(w.y * 10) / 10 }; return; }
    const shape = data.kit.pieces[m.type].shape, w = view.toWorld(px, py, m.storey * data.kit.storey), near = nearestBay(w.x, w.y, m.storey);
    if (!near) { m.at = shape === 'bay' && !m.storey ? { fresh: true, x: Math.round(w.x * 10) / 10, y: Math.round(w.y * 10) / 10 } : null; if (!m.at) deny(t('needs_a_floor')); return; }
    const { b, u, v } = near, x = Math.round(u), y = Math.round(v);
    const piece = { type: m.type, x, y, storey: m.storey };
    if (shape === 'edge') { const dx = u - x, dy = v - y; piece.side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 'n' : 's'; }
    if (shape === 'stairs') piece.dir = SIDES[((m.turn / 90) % 4 + 4) % 4];
    m.at = { building: b.id, piece };
  }
  function build(st, m, how) {
    if (data.structures[m.type]) return m.moving ? S.moveStructure(data, st, m.moving, { ...m.at, turn: m.turn }) : S.addStructure(data, st, m.type, { ...m.at, turn: m.turn }, how);
    if (m.at.fresh) return S.startBuilding(data, st, { x: m.at.x, y: m.at.y, turn: 0 }, how, m.type);
    return S.addPiece(data, st, m.at.building, m.at.piece, how);
  }
  function place(how) {
    const cleared = ask(() => build(s(), mode, how));
    if (!cleared) { redraw(); return; }
    sfx(data.kit.pieces[mode.type] ? 'knock' : 'place'); if (how === 'money') sfx('coins');
    const again = data.kit.pieces[mode.type] && !mode.moving, founded = mode.type === 'radio_beacon' && !mode.moving;
    G.save(); settle();
    if (again) { mode.at = null; } else mode = null;
    redraw(); if (founded) { sfx('win', { vary: 0 }); toast(`The camp is a ${t(S.stage(data, s())).toLowerCase()} now.`); }
  }
  function ghost() {                                            // the thing about to be built: its picture, and a green or red outline
    const m = mode, out = { things: [], sprites: [], marks: [] };
    if (!m?.at) return out;
    const problem = why((st) => { st.money = 1e9; build(st, m, 'money'); }), color = problem ? BAD : GOOD;
    m.problem = problem;
    if (data.structures[m.type]) {
      out.things.push(paint.structure({ type: m.type, ...m.at, turn: m.turn }));
      const poly = rectPoly(m.at.x, m.at.y, ...data.structures[m.type].size, m.turn); out.marks.push(...area(poly, .02, color, .3), ...outline(poly, .03, .07, color));
      return out;
    }
    const host = m.at.fresh ? { x: m.at.x, y: m.at.y, turn: 0, pieces: [] } : s().buildings.find((b) => b.id === m.at.building), piece = m.at.fresh ? { type: m.type, x: 0, y: 0, storey: 0 } : m.at.piece;
    const lone = buildingShapes({ ...host, pieces: [piece] }, data.kit), z = piece.storey * data.kit.storey + .06;
    if (!problem) out.sprites.push(...paint.building({ ...host, pieces: [piece] }, 9));
    for (const poly of [...lone.floors.map((f) => f.poly), ...lone.walls.map((w) => w.poly)]) out.marks.push(...area(poly, z, color, .4), ...outline(poly, z + .01, .06, color));
    return out;
  }

  // ---- picture
  const cut = () => (mode?.removing || mode?.repairing || (mode && data.kit.pieces[mode.type]) ? mode.storey : 9);
  function redraw() {
    const st = s(), g = ghost(), marks = [...outline([[0, 0], [st.lot.width, 0], [st.lot.width, st.lot.depth], [0, st.lot.depth]], .02, .08, '#e8d7ae', .35), ...g.marks];
    const p = picked && find(picked);
    if (p) marks.push(...outline(p.poly, .03, .08, '#f0c987'));
    if (mode?.repairing) { const b = st.buildings.find((e) => e.id === mode.repairing); for (const q of b?.pieces ?? []) if (q.broken) { const mine = mode.piece === q; for (const w of buildingShapes({ ...b, pieces: [q] }, data.kit).walls) marks.push(...area(w.poly, data.kit.broken.low + .02, mine ? '#f0c987' : GOOD, mine ? .9 : .5), ...outline(w.poly, w.z0 + .04, .07, mine ? '#f0c987' : GOOD)); } }
    if (mode && data.kit.pieces[mode.type] && mode.storey) for (const b of st.buildings) for (const f of buildingShapes(b, data.kit).floors) if (Math.abs(f.z - mode.storey * data.kit.storey) < .1) marks.push(...outline(f.poly, f.z + .05, .04, '#f0c987', .5));
    paint.show({
      things: [...st.junk.map(paint.junk), ...st.structures.filter((e) => e.id !== mode?.moving).map(paint.structure), ...g.things],
      sprites: [...st.buildings.flatMap((b) => paint.building(b, cut())), ...g.sprites],
      units: L.people(G.game).filter((q) => folk.has(q.id)).map((q) => ({ type: q.type, ...folk.get(q.id) })),
    });
    for (const q of G.game.party) { const f = folk.get(q.id); if (f && q.id === 'p1') marks.push(...ring(f.x, f.y, .02, .34, .05, GOOD, .6)); }
    view.setMarks(marks);
    top(); panel(); bar();
  }
  function find({ kind, id }) {
    const st = s();
    if (kind === 'junk') { const j = st.junk.find((e) => e.id === id); return j && { ...j, poly: rectPoly(j.x, j.y, ...data.junk[j.type].size, j.turn), height: data.junk[j.type].height }; }
    if (kind === 'structure') { const e = st.structures.find((q) => q.id === id); return e && { ...e, poly: rectPoly(e.x, e.y, ...data.structures[e.type].size, e.turn), height: data.structures[e.type].height }; }
    const b = st.buildings.find((e) => e.id === id), g = b && buildingShapes(b, data.kit).ground;
    return b && { ...b, poly: g[0], polys: g, height: data.kit.storey * (1 + Math.max(...b.pieces.map((p) => p.storey))) };
  }
  function hit(px, py) {                                        // the front-most thing under a tap
    const st = s(), all = [...st.junk.map((e) => ['junk', e.id]), ...st.structures.map((e) => ['structure', e.id]), ...st.buildings.map((e) => ['building', e.id])].map(([kind, id]) => ({ kind, id, ...{ o: find({ kind, id }) } }));
    let best = null;
    for (const a of all) for (let z = 0; z <= Math.max(a.o.height, .3); z += .15) {
      const w = view.toWorld(px, py, z);
      if ((a.o.polys ?? [a.o.poly]).some((p) => pointInPoly(w, p)) && (!best || w.x - w.y > best.front)) best = { front: w.x - w.y, kind: a.kind, id: a.id };
    }
    return best;
  }
  function pieceAt(b, px, py) {
    const w = view.toWorld(px, py, mode.storey * data.kit.storey), near = nearestBay(w.x, w.y, mode.storey);
    if (!near || near.b.id !== b.id) return null;
    const x = Math.round(near.u), y = Math.round(near.v), dx = near.u - x, dy = near.v - y, here = b.pieces.filter((p) => p.storey === mode.storey);
    const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 'n' : 's', back = { e: 'w', w: 'e', n: 's', s: 'n' }[side], nx = x + (side === 'e') - (side === 'w'), ny = y + (side === 'n') - (side === 's');
    const edge = Math.max(Math.abs(dx), Math.abs(dy)) > .3 && here.find((p) => (p.side === side && p.x === x && p.y === y) || (p.side === back && p.x === nx && p.y === ny));
    return edge || here.find((p) => p.dir && p.x === x && p.y === y) || here.find((p) => !p.side && p.x === x && p.y === y) || null;
  }

  function nearestBroken(b, px, py) {                           // fingers are wide and broken panels are low, so go by distance on screen
    let best = null;
    for (const p of broken(b)) for (const w of buildingShapes({ ...b, pieces: [p] }, data.kit).walls) { const x = w.poly.reduce((n, c) => n + c[0], 0) / 4, y = w.poly.reduce((n, c) => n + c[1], 0) / 4, [a, c] = view.toScreen(x, y, (w.z0 + w.z1) / 2), d = Math.hypot(a - px, c - py); if (d < 46 && (!best || d < best.d)) best = { d, p }; }
    return best?.p ?? null;
  }

  // ---- words around the picture
  function top() {
    const st = s(), keys = Object.entries(st.materials).filter(([, n]) => n);
    put('top', h('span', { class: 'chip' }, h('b', {}, t(S.stage(data, st)))), h('span', { class: 'chip' }, 'Money ', h('b', {}, st.money)), keys.map(([k, n]) => h('span', { class: 'chip' }, `${t(k)} `, h('b', {}, n))), btn('Menu', G.menu, { class: 'right' }));
  }
  function bar() {
    if (mode || walking || work) { put('bar'); return; }
    put('bar', btn('Build', buildSheet), btn('People', peopleSheet), btn('Make', makeSheet), btn('Town map', () => G.go('town'), { class: 'go' }));
  }
  function costLine(c, how) { return how === 'money' ? `${c.price} money` : bag(c.materials ?? {}); }
  const broken = (b) => b.pieces.filter((p) => p.broken);
  function repair(how) {
    const b = s().buildings.find((e) => e.id === mode.repairing), p = mode.piece, poly = buildingShapes({ ...b, pieces: [p] }, data.kit).walls.map((w) => w.poly).sort((q, r) => span(r) - span(q))[0];
    const wide = Math.max(...poly.map((c) => c[0])) - Math.min(...poly.map((c) => c[0])) > .5;      // which way the panel runs; the camera looks from the south-east
    const at = { x: poly.reduce((n, c) => n + c[0], 0) / 4, y: poly.reduce((n, c) => n + c[1], 0) / 4 }, crew = L.people(G.game).filter((q) => folk.has(q.id) && data.units[q.type].group !== 'companion');
    const go = crew.map((q) => ({ who: q.id, way: approach(q.id, at, [.75, .95, 1.15, 1.35, 1.6], null, wide ? [0, -1] : [1, 0]) })).filter((e) => e.way).sort((q, r) => q.way.cost - r.way.cost)[0];
    if (!go) { deny('Nobody can get to that panel.'); return; }
    toWork({ ...go, at, clip: 'hammer', seconds: data.settings.settlement.repairSeconds, done: () => {
      if (ask(() => S.repairPiece(data, s(), b.id, p, how)) && how === 'money') sfx('coins');
      if (mode?.repairing === b.id) { mode.piece = null; if (!broken(b).length) { toast('Every panel is whole again.'); mode = null; } }
    } });
  }
  function panel() {
    if (walking || work) { put('panel', h('p', { class: 'dim' }, (walking ?? work).clip === 'hammer' ? (work ? 'Hammering it back together…' : 'On the way to fix it…') : work ? 'Clearing it…' : 'On the way…')); return; }
    if (mode?.repairing) {
      const p = mode.piece, c = p && S.repairCost(data, p), st = s();
      put('panel', h('h2', {}, p ? `Broken ${t(p.type).toLowerCase()}` : 'Repair panels'), h('p', { class: 'dim' }, p ? `You have ${bag(Object.fromEntries(Object.keys(c.materials).map((k) => [k, st.materials[k] ?? 0])))}.` : 'Tap one of the marked panels.'),
        h('div', { class: 'row' }, p ? [btn(`Repair: ${bag(c.materials)}`, () => repair('materials'), { class: 'go', disabled: !S.canPay(st.materials, c.materials) }), btn(`Pay: ${c.price} money`, () => repair('money'), { disabled: st.money < c.price })] : null, btn('Done', () => { mode = null; redraw(); })));
      return;
    }
    if (mode?.removing) {
      const b = s().buildings.find((e) => e.id === mode.removing);
      if (!b) { mode = null; panel(); bar(); return; }
      put('panel', h('h2', {}, 'Take pieces down'), h('p', { class: 'dim' }, 'Tap a piece. Half of what it cost comes back.'), storeyRow(), h('div', { class: 'row' }, btn('Done', () => { mode = null; redraw(); }, { class: 'go' })));
      return;
    }
    if (mode) {
      const c = cost(mode.type), st = s(), structure = Boolean(data.structures[mode.type]), turns = structure || data.kit.pieces[mode.type].shape === 'stairs', bad = mode.at && mode.problem;
      const short = !S.canPay(st.materials, c.materials ?? {}), noBench = c.needsStation && !st.structures.some((e) => e.type === c.needsStation);
      put('panel', h('h2', {}, mode.moving ? `Move the ${t(mode.type).toLowerCase()}` : t(mode.type)),
        h('p', { class: bad ? 'bad' : 'dim' }, bad ? t(bad) : !mode.at ? 'Tap where it should go.' : 'Looks good. Tap elsewhere to change your mind.'),
        structure ? null : storeyRow(),
        h('div', { class: 'row' }, turns ? btn('Turn', () => { mode.turn = (mode.turn + 90) % 360; if (mode.at?.piece?.dir) mode.at.piece.dir = SIDES[mode.turn / 90]; redraw(); }) : null,
          mode.moving ? btn('Put it here', () => place('materials'), { class: 'go', disabled: !mode.at || bad }) : [
            btn(`Build: ${costLine(c)}`, () => place('materials'), { class: 'go', disabled: !mode.at || bad || short || noBench }),
            btn(`Buy: ${costLine(c, 'money')}`, () => place('money'), { disabled: !mode.at || bad || st.money < c.price })],
          btn('Done', () => { mode = null; redraw(); })),
        !mode.moving && noBench ? h('p', { class: 'dim' }, t('needs_station')) : !mode.moving && short ? h('p', { class: 'dim' }, `You have ${bag(Object.fromEntries(Object.keys(c.materials).map((k) => [k, st.materials[k] ?? 0])))}.`) : null);
      return;
    }
    const o = picked && find(picked);
    if (!o) {
      const g = G.game;
      if (g.raid) put('panel', h('h2', { class: 'bad' }, 'Raiders are coming for the camp'), h('p', {}, 'They attack the camp exactly as you built it.'), h('div', { class: 'row' }, btn('Defend the camp', () => G.fight((r) => r.startRaid(data, g)), { class: 'alarm' })));
      else if (s().junk.length && !s().structures.length) put('panel', h('p', {}, 'One ruined house and a lot of junk. Tap a pile to clear it, then build a tent, a camp fire and a work bench. The house can be repaired, or knocked down.'));
      else put('panel');
      return;
    }
    if (picked.kind === 'junk') put('panel', h('h2', {}, t(o.type)), h('p', { class: 'dim' }, `Gives ${bag(data.junk[o.type].yields)}.`), h('div', { class: 'row' }, btn('Clear it', () => clear(o), { class: 'go' })));
    else if (o.type === 'radio_beacon' && picked.kind === 'structure') {
      const w = beaconWords(data, t, s()), c = w.next, st = s();
      put('panel', h('h2', {}, w.title), h('p', { class: 'dim' }, w.text), c ? h('p', { class: 'dim' }, `You have ${bag(Object.fromEntries(Object.keys(c.materials).map((k) => [k, st.materials[k] ?? 0])))}.`) : null,
        h('div', { class: 'row' }, c ? [btn(`Upgrade: ${bag(c.materials)}`, () => upgrade('materials'), { class: 'go', disabled: !S.canPay(st.materials, c.materials) }), btn(`Pay: ${c.price} money`, () => upgrade('money'), { disabled: st.money < c.price })] : null, ...ownRow(o)));
    } else if (picked.kind === 'structure') put('panel', h('h2', {}, t(o.type)), data.structures[o.type].gives ? h('p', { class: 'dim' }, `Gives ${bag(data.structures[o.type].gives)}.`) : null, h('div', { class: 'row' }, o.type === 'storage_chest' ? btn('Open it', () => chestSheet(G, s(), redraw), { class: 'go' }) : null, ...ownRow(o)));
    else put('panel', h('h2', {}, 'Your building'), h('p', { class: 'dim' }, broken(o).length ? `${o.pieces.length} pieces, ${broken(o).length} of them broken. Repair those, and fill the gaps with new walls.` : `${o.pieces.length} pieces.`), h('div', { class: 'row' }, broken(o).length ? btn('Repair panels', () => { mode = { repairing: o.id, storey: 9, piece: null }; picked = null; redraw(); }, { class: 'go' }) : null, btn('Add pieces', buildSheet, broken(o).length ? {} : { class: 'go' }), btn('Take pieces down', () => { mode = { removing: o.id, storey: Math.max(...o.pieces.map((p) => p.storey)) }; picked = null; redraw(); }), btn('Knock it all down', () => knockDown(o))));
  }
  const ownRow = (o) => [btn('Move', () => { mode = { type: o.type, turn: o.turn, at: { x: o.x, y: o.y }, moving: o.id }; picked = null; redraw(); }),
    o.type === 'radio_beacon' && S.beaconLevel(s()) > 1 ? null : btn('Take down', () => { const back = ask(() => S.removeStructure(data, s(), o.id)); if (back) { sfx('take_down'); toast(`Got back ${bag(back)}.`); picked = null; G.save(); settle(); redraw(); } })];
  function upgrade(how) {
    const was = S.stage(data, s()), d = ask(() => S.upgradeBeacon(data, s(), how)); if (d === null) return;
    for (const f of folk.values()) { f.x += d; f.y += d; }       // the land grew on every side, and the lot still starts at 0, 0
    const z = view.view.zoom, b = S.beaconOf(s()), now = S.stage(data, s()); G.save(); land(); settle(); view.lookAt(b.x, b.y, 1, z); redraw(); sfx('craft'); if (how === 'money') sfx('coins');
    if (now !== was) { sfx('win', { vary: 0 }); toast(`This place is a ${t(now).toLowerCase()} now.`); } else toast(`There is more land to build on.`);
  }
  const land = () => { const { lot } = s(); view.setGround(G.campTiles()); view.setBox(-3, -3, lot.width + 3, lot.depth + 3); };
  function knockDown(o) {
    sheet('Knock the whole building down?', [h('p', {}, 'You get back part of what it is made of.'), h('div', { class: 'row' }, btn('Knock it down', () => { closeSheet(); const back = ask(() => S.removeBuilding(data, s(), o.id)); if (!back) return; sfx('take_down'); sfx('clear'); toast(`Got back ${bag(back)}.`); picked = null; G.save(); settle(); redraw(); }, { class: 'alarm' }))]);
  }
  const storeyRow = () => h('div', { class: 'row' }, Array.from({ length: data.kit.storeys }, (_, i) => btn(i ? `Floor ${i + 1}` : 'Ground', () => { mode.storey = i; mode.at = null; redraw(); }, { 'aria-pressed': mode.storey === i ? 'true' : 'false' })));

  // ---- people at work: one of them walks over, faces the thing, and works on it for a while
  const span = (poly) => Math.max(Math.hypot(poly[1][0] - poly[0][0], poly[1][1] - poly[0][1]), Math.hypot(poly[2][0] - poly[1][0], poly[2][1] - poly[1][1]));
  function approach(who, at, reach, clearOf = null, front = null) {   // the shortest way to a spot beside a thing. front: the side of it the player can see, worth a detour
    const f = ground.reach({ pos: folk.get(who), radius: .35 });
    let way = null;
    for (let k = 0; k < 24; k++) { const a = k / 24 * 2 * Math.PI; for (const r of reach) { const p = { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r, z: 0 }; if (clearOf && pointInPoly(p, clearOf)) continue; const w = f.to(p); if (w) { const face = front ? Math.cos(a) * front[0] + Math.sin(a) * front[1] : 1, cost = w.length + (face < .3 ? 12 : 4 * (1 - face)); if (!way || cost < way.cost) way = { ...w, cost }; break; } } }
    return way;
  }
  function toWork(job) {
    const go = () => { work = { ...job, start: performance.now(), k: 0, beat: -1, x: job.at.x, y: job.at.y }; Object.assign(folk.get(job.who), { facing: facingTo(folk.get(job.who), job.at) }); redraw(); };
    picked = null;
    if (job.way && job.way.length > .2) { walking = { ...job, path: job.way.path, length: job.way.length, start: performance.now(), speed: Math.max(4.5, job.way.length / 2.5), then: go }; redraw(); } else go();
  }
  function clear(j) {
    const poly = rectPoly(j.x, j.y, ...data.junk[j.type].size, j.turn), way = approach('p1', j, Array.from({ length: 8 }, (_, i) => .8 + i * .4), poly, [.7, -.7]);
    toWork({ who: 'p1', way, at: { x: j.x, y: j.y }, clip: 'gather', seconds: S.clearSeconds(data, j.type), done: () => {
      const got = ask(() => S.clearJunk(data, s(), j.id)); if (!got) return;
      sfx('clear'); Object.entries(got).forEach(([k, n], i) => setTimeout(() => floater(view, `+${n} ${t(k)}`, j.x, j.y, .6, 'var(--leaf)'), i * 260));
    } });
  }
  const BEAT = { hammer: .97, gather: .9 };                     // seconds for one loop of the movement
  function step(now) {
    if (walking) {
      const w = walking, me = folk.get(w.who), d = (now - w.start) / 1000 * w.speed, p = along(w.path, d);
      if (Math.floor(d / 1.1) !== Math.floor((me.walked ?? 0) / 1.1)) sfx('step');
      Object.assign(me, { x: p.x, y: p.y, z: p.z, facing: p.facing, walked: d });
      if (d >= w.length) { delete me.walked; walking = null; w.then(); return; }
      redrawFolk(); return;
    }
    if (!work) return;
    const w = work, me = folk.get(w.who), sec = (now - w.start) / 1000, beats = Math.max(1, Math.round(w.seconds / BEAT[w.clip])), loops = Math.min(beats - 1e-6, sec / w.seconds * beats);
    w.k = Math.min(1, sec / w.seconds); me.pose = { clip: w.clip, k: loops % 1 };
    const beat = Math.floor(loops + .15);                       // the blow lands at the end of each loop
    if (beat !== w.beat) { if (w.clip === 'hammer' ? beat > 0 : beat > w.beat) sfx(w.clip === 'hammer' ? 'knock' : 'step', w.clip === 'hammer' ? {} : { gain: .5 }); w.beat = beat; }
    if (w.k >= 1) { delete me.pose; work = null; dial(view, null); if (w.clip === 'hammer') sfx('knock'); w.done(); G.save(); settle(); redraw(); return; }
    redrawFolk(); dial(view, w.k, w.at);
  }
  function redrawFolk() {
    const st = s();
    paint.show({ things: [...st.junk.map(paint.junk), ...st.structures.map(paint.structure)], sprites: st.buildings.flatMap((b) => paint.building(b)), units: L.people(G.game).filter((q) => folk.has(q.id)).map((q) => ({ type: q.type, ...folk.get(q.id) })) });
  }

  // ---- sheets
  const start = (type) => { mode = { type, turn: 0, at: null, storey: 0 }; picked = null; closeSheet(); redraw(); };
  function buildSheet() {
    const st = s(), item = (type) => { const c = cost(type); return h('button', { type: 'button', onclick: () => start(type) }, h('div', { class: 'item' }, h('b', {}, t(type)), h('span', { class: S.canPay(st.materials, c.materials ?? {}) ? 'good' : '' }, `${costLine(c)}, or ${costLine(c, 'money')}`), c.needsStation && !st.structures.some((e) => e.type === c.needsStation) ? h('span', {}, t('needs_station')) : null)); };
    sheet('Build', [h('h3', {}, 'For the camp'), h('div', { class: 'list' }, Object.keys(data.structures).map(item)), h('h3', {}, 'Your own building, piece by piece'), h('p', { class: 'dim' }, 'Start with a floor, then add walls, doorways, windows, stairs and more floors on top.'), h('div', { class: 'list' }, Object.keys(data.kit.pieces).map(item))]);
  }
  function makeSheet() {
    const st = s();
    sheet('Make', [h('div', { class: 'list' }, Object.entries(data.recipes).map(([id, r]) => h('button', { type: 'button', disabled: !S.canPay(st.materials, r.materials) || (r.station && !st.structures.some((e) => e.type === r.station)), onclick: () => { if (ask(() => S.craft(data, s(), id))) { sfx('craft'); toast(`Made a ${t(r.makes).toLowerCase()}.`); G.save(); redraw(); makeSheet(); } } }, h('div', { class: 'item' }, h('b', {}, t(r.makes)), h('span', {}, bag(r.materials)))))),
      st.structures.some((e) => e.type === 'work_bench') ? null : h('p', { class: 'dim' }, t('needs_station')), h('h3', {}, 'In the store'), h('p', {}, Object.entries(st.items).filter(([, n]) => n).map(([k, n]) => `${n} ${t(k).toLowerCase()}`).join(', ') || 'Nothing spare.')]);
  }
  function peopleSheet() {
    const g = G.game, act = (f) => () => { ask(f); G.save(); settle(); redraw(); peopleSheet(); };
    const card = (p, i) => {
      const u = data.units[p.type], spare = u.group === 'companion' ? [] : Object.entries(s().items).filter(([k, n]) => n && data.weapons[k] && u.skills[data.weapons[k].skill] !== undefined && !p.weapons.includes(k)).map(([k]) => k);
      return h('div', { class: 'card' }, h('b', {}, p.name ?? t(p.type)), h('p', { class: 'dim' }, p.weapons.map(t).join(', ')), h('div', { class: 'row' },
        i === undefined ? btn('Bring along', act(() => L.joinParty(data, g, p.id)), { disabled: g.party.length >= data.life.partyLimit }) : i > 1 ? btn('Stay at camp', act(() => L.leaveParty(g, p.id))) : null,
        spare.map((k) => btn(`Carry the ${t(k).toLowerCase()}`, act(() => L.equip(data, g, p.id, k))))));
    };
    sheet('People', [h('h3', {}, `Your party, ${g.party.length} of ${data.life.partyLimit}`), canCarry(data, g) === Infinity ? null : h('p', { class: 'dim' }, `Room in the pack: ${canCarry(data, g)}. Only equipment and rare things take any up, and everyone in the party adds to it.`), h('div', { class: 'list' }, g.party.map(card)), h('h3', {}, 'At the camp'), g.settlers.length ? h('div', { class: 'list' }, g.settlers.map((p) => card(p))) : h('p', { class: 'dim' }, 'Nobody yet.'),
      h('p', { class: 'dim' }, `Beds: ${L.beds(data, g)}. ${S.beaconOf(s()) ? 'The radio beacon brings new people in after a win, when there is a free bed.' : 'Nobody knows you are here. A settlement radio beacon would bring people in.'}`)]);
  }

  return {
    enter() {
      document.body.classList.remove('nobar'); $('world').hidden = false; music('camp');
      const got = unpack(G.game); if (got) { G.save(); toast(`Put away: ${bagWords(t, got)}.`); }
      land(); mode = picked = walking = work = null; dial(view, null); for (const f of folk.values()) { delete f.pose; delete f.walked; } settle(true);
      const me = folk.get('p1'); view.lookAt(me?.x ?? s().lot.width / 2, me?.y ?? s().lot.depth / 2, 0, Math.min(.8, Math.max(.5, innerWidth / 1500))); redraw();
    },
    leave() { mode = picked = walking = work = null; dial(view, null); view.setMarks([]); },
    frame: step, refresh: () => { if (!walking && !work) settle(); redraw(); },
    tap(px, py) {
      if (walking || work) return;
      if (mode?.removing) { const b = s().buildings.find((e) => e.id === mode.removing), p = b && pieceAt(b, px, py); if (p) { const back = ask(() => S.removePiece(data, s(), b.id, p)); if (back) { sfx('take_down'); toast(`Got back ${bag(back)}.`); G.save(); settle(); } redraw(); } return; }
      if (mode?.repairing) { const b = s().buildings.find((e) => e.id === mode.repairing), was = mode.storey; mode.storey = 0; let p = b && pieceAt(b, px, py); if (!p?.broken) p = b && nearestBroken(b, px, py); mode.storey = was; mode.piece = p?.broken ? p : null; redraw(); return; }
      if (mode) { plan(px, py); redraw(); return; }
      picked = hit(px, py); redraw();
    },
  };
}

// A point some metres along a path, and which way a walker there faces.
export function along(path, d) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], az = a.z ?? 0, bz = b.z ?? 0, len = Math.hypot(b.x - a.x, b.y - a.y, bz - az);
    if (d <= len || i === path.length - 1) { const k = len ? Math.min(1, d / len) : 1; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: az + (bz - az) * k, facing: facingTo(a, b) }; }
    d -= len;
  }
  return { ...path[0], facing: 1 };
}
