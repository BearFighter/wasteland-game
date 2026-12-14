// A fight: tap one of your people, then the ground or a foe. The engine decides everything; this shows it and plays its event log back.
import { takeTurn } from '../../game/src/ai.js';
import { CELL } from '../../game/src/paths.js';
import { canSearch, searchSpot, toSearch } from '../../game/src/game.js';
import { besideSpot } from '../../game/src/mapgen.js';
import { fits } from '../../game/src/sharing.js';
import { clearSeconds } from '../../game/src/settlement.js';
import { pointInPoly } from '../../game/src/geometry.js';
import { RuleError } from '../../game/src/errors.js';
import { along } from './camp.js';
import { facingTo } from './draw.js';
import { music, sfx, weaponSound } from './sound.js';
import { cells, line, outline, rim, ring } from './shapes.js';
import { packWords } from './store.js';
import { $, btn, dial, floater, h, put, sleep, toast, deny } from './ui.js';

const LOOT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 8V6.5a3 3 0 0 1 6 0V8M5.5 10.5C5.5 9 6.5 8 8 8h8c1.500 0 2.500 1 2.500 2.500V18a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2zM5.500 13h13M10.500 13v2.500h3V13"/></svg>';
const MINE = '#b9cf86', FOE = '#e0715a', GOLD = '#f0c987';

export function fightScreen(G) {
  const { data, view, paint, t } = G;
  let b, shown, played, sel, spots, aim, target, busy, inside, effects, hunt = null, live = 0;   // hunt: the fight is won and the place is being searched
  const name = (u) => u.name ?? t(u.type), roofed = () => (b.state.map.draw?.buildings ?? []).some((h) => h.trim?.some((t) => t[3] > 0)), hasUpper = () => b.slabs.length > 0 || roofed();
  const player = () => b.state.side === 'player' && !b.state.over;

  // ---- picture
  function scenery() {
    const d = b.state.map.draw, cut = inside ? 0 : 9;
    if (d) return { things: [], sprites: [...d.props.map(paint.prop), ...d.buildings.flatMap((x) => paint.building(x, cut))] };
    const s = G.game.settlement;
    return { things: [...s.junk.map(paint.junk), ...s.structures.map(paint.structure)], sprites: s.buildings.flatMap((x) => paint.building(x, cut)) };
  }
  let backdrop;
  const floor = () => view.setGround((b.state.map.draw?.ground ?? G.campTiles()).map(paint.prop));
  const canTurn = () => paint.canTurn() || location.hash === '#debug';
  function turnView(way) { view.setTurn(view.turn + way); floor(); backdrop = scenery(); for (const e of $('floaters').querySelectorAll('b:not(.tag)')) e.remove(); people(); marks(); sfx('click'); }
  // Whoever is acting, and whoever they act on, is seen through a round window if something stands in front of them.
  let watch = null;
  function windows() {
    const ids = [...new Set(watch ?? [hunt?.who ?? sel])].filter((id) => id && shown.has(id) && !(shown.get(id).gone && !shown.get(id).pose) && !(inside && shown.get(id).z > 1));
    view.setWindows(ids.map((id) => { const u = shown.get(id); return { key: [...shown.keys()].indexOf(id) + 1, x: u.x, y: u.y, z: u.z, height: data.units[u.type].height }; }));
  }
  function people() { if (!b) return; windows(); paint.show({ ...backdrop, units: [...shown.values()].filter((u) => (!u.gone || u.pose) && !(inside && u.z > 1)) }); tags(); }
  function tags() {
    document.querySelectorAll('#floaters .tag').forEach((e) => e.remove());
    for (const [id, u] of shown) {
      if (u.gone) continue;
      const [x, y] = view.toScreen(u.x, u.y, u.z + data.units[u.type].height + .12), now = data.units[u.type].health;
      if (hunt) continue;
      $('floaters').append(h('b', { class: 'tag', style: `left:${x}px;top:${y}px;min-width:46px;--w:${Math.max(0, u.left / now) * 100}%;--c:${u.side === 'player' ? MINE : FOE}` }, id === sel || id === target ? u.label : '', h('i')));
    }
    icons();
  }
  function icons() {                                            // one over everything that can be searched; it fades once the thing is empty
    for (const e of document.querySelectorAll('#floaters .loot')) if (!hunt) e.remove();
    if (!hunt) return;
    for (const s of hunt.place) {
      if (inside && s.z > 1) { $(`loot-${s.id}`)?.remove(); continue; }
      const id = `loot-${s.id}`, e = $(id) ?? h('span', { id, class: 'loot', role: 'img' }), [x, y] = iconAt(s);
      if (!e.isConnected) { e.innerHTML = LOOT_ICON; $('floaters').append(e); }
      e.classList.toggle('empty', s.searched); e.classList.toggle('next', hunt.to === s.id); e.setAttribute('aria-label', `${called(s)}${s.searched ? ', empty' : ''}`);
      e.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }
  const tall = (s) => (s.z ?? 0) + (s.body ? .35 : data.loot.spots[s.type].height), called = (s) => (s.body ? `the ${t(s.type).toLowerCase()}'s body` : `the ${t(s.type).toLowerCase()}`);
  const iconAt = (s) => view.toScreen(s.x, s.y, tall(s) + .35);
  function marks() {
    if (!b) return;                                              // the fight was left in the middle of a movement
    const out = [...effects], W = b.state.map.width, H = b.state.map.height;
    out.push(...outline([[0, 0], [W, 0], [W, H], [0, H]], .02, .07, '#e8d7ae', .3));
    for (const u of shown.values()) if (u.gone && !u.pose) out.push(...line([u.x - .3, u.y - .3], [u.x + .3, u.y + .3], u.z + .03, .1, u.side === 'player' ? MINE : FOE, .8), ...line([u.x - .3, u.y + .3], [u.x + .3, u.y - .3], u.z + .03, .1, u.side === 'player' ? MINE : FOE, .8));
    if (hunt) { const u = shown.get(hunt.who); out.push(...ring(u.x, u.y, u.z + .03, .46, .1, GOLD)); }
    if (!busy && player()) {
      for (const u of b.waiting('player')) if (!b.state.active || b.state.active === u.id) out.push(...ring(u.pos.x, u.pos.y, u.pos.z + .03, u.radius + .06, u.id === sel ? .12 : .06, u.id === sel ? GOLD : MINE));
      if (spots) { const list = inside ? spots.filter((p) => p.z < 1) : spots, up = list.map((p) => ({ ...p, z: p.z + .04 })); out.push(...cells(up, CELL, '#8fb6c4', .16), ...rim(up, CELL, .07, '#b5d6e0', .85)); }
      if (aim) { out.push(...aim.way.path.slice(1).flatMap((p, i) => { const q = aim.way.path[i]; return line([q.x, q.y], [p.x, p.y], (q.z ?? 0) + .07, .09, GOLD, .9, (p.z ?? 0) + .07); }), ...ring(aim.pos.x, aim.pos.y, aim.pos.z + .07, .3, .1, GOLD)); }
      const foe = target && b.unit(target); if (foe) out.push(...ring(foe.pos.x, foe.pos.y, foe.pos.z + .05, foe.radius + .08, .13, FOE));
    }
    view.setMarks(out);
  }
  function redraw() { people(); marks(); top(); panel(); }

  function top() {
    const s = b.state;
    put('top', h('span', { class: 'chip' }, t(G.game.battle?.encounter ?? 'raid')), hunt ? h('span', { class: 'chip' }, 'Searched ', h('b', {}, `${hunt.place.filter((s) => s.searched).length} of ${hunt.place.length}`), packWords(data, G.game) ? [' Pack ', h('b', {}, packWords(data, G.game).trim())] : null) : h('span', { class: 'chip' }, 'Foes ', h('b', {}, b.standing('enemy').length)),
      hasUpper() ? btn(inside ? (b.slabs.length ? 'Show upstairs' : 'Show the roof') : 'Look inside', () => { inside = !inside; backdrop = scenery(); aim = null; redraw(); }, { 'aria-pressed': inside ? 'true' : 'false' }) : null, canTurn() ? h('div', { class: 'turns' }, btn('↺', () => turnView(-1), { 'aria-label': 'Turn the view left' }), btn('↻', () => turnView(1), { 'aria-label': 'Turn the view right' })) : null, btn('Menu', G.menu, { class: 'right' }));
  }
  function panel() {
    if (hunt) {
      const left = hunt.place.filter((s) => !s.searched).length;
      if (hunt.busy) { put('panel', h('p', { class: 'dim' }, hunt.busy)); return; }
      put('panel', h('h2', { class: 'good' }, left ? 'The place is yours' : 'Nothing left here'), h('p', {}, left ? 'Tap anything with a bag over it to go and search it.' : 'You have been through everything.'), h('div', { class: 'row' }, btn('Head back', leaveHunt, { class: left ? '' : 'go' })));
      return;
    }
    if (b.state.over) { put('panel'); return; }
    if (busy || !player()) { put('panel', h('p', { class: 'dim' }, busy === 'mine' ? '…' : 'Their move…')); return; }
    const u = sel && b.unit(sel);
    if (!u) { put('panel', h('p', {}, 'Tap one of your people to act.')); return; }
    const active = b.state.active === u.id, n = active ? u.actions : b.rules.actionsPerTurn, next = b.waiting('player').filter((v) => v.id !== u.id);
    const head = [h('h2', {}, name(u), ' ', h('span', { class: 'pips', 'aria-label': `${n} actions left` }, '●'.repeat(n)))];
    const foot = h('div', { class: 'row' }, !active && next.length ? btn('Someone else', () => select(next[(next.findIndex((v) => v.id > u.id) + next.length) % next.length].id)) : null, btn(active ? 'Stop here' : 'Stay put', () => act(() => { if (b.state.active !== u.id) b.begin(u.id); b.finish(); })));
    if (aim) {
      const at = { ...u, pos: aim.pos }, foes = b.standing('enemy').map((f) => b.look(f, at)), open = foes.filter((l) => l.seen && l.hidden < b.rules.cover[0].hiddenFrom).length, unseen = foes.filter((l) => !l.seen).length, covered = foes.length - open - unseen;
      const leaving = b.engagedWith(u).filter((f) => Math.hypot(f.pos.x - aim.pos.x, f.pos.y - aim.pos.y) > f.radius + u.radius + .06).length;
      put('panel', head, h('p', { class: open ? 'bad' : 'good' }, [open ? `In the open to ${open}` : '', covered ? `in cover from ${covered}` : '', unseen ? `out of sight of ${unseen}` : ''].filter(Boolean).join(', ') + '.'), leaving ? h('p', { class: 'bad' }, 'Breaking away lets them take a quick swing at you.') : null,
        h('div', { class: 'row' }, btn('Go there', go, { class: 'go' }), btn('Cancel', () => { aim = null; redraw(); })));
      return;
    }
    const foe = target && b.unit(target);
    if (foe && !foe.down) {
      const opts = u.weapons.map((w) => ({ w, p: b.preview(u.id, foe.id, w) })), can = opts.filter((o) => o.p.ok), melee = u.weapons.some((w) => data.weapons[w].kind === 'melee');
      const charge = melee && !b.touching(u, foe) && !b.engagedWith(u).length && b.look(u, foe).seen && b.chargeSpot(u, foe);
      put('panel', head, h('p', {}, `${name(foe)}, ${b.left(foe) >= foe.health ? 'unhurt' : b.left(foe) > foe.health / 2 ? 'hurt' : 'badly hurt'}.`),
        can.map(({ w, p }) => h('button', { type: 'button', class: 'attack go', onclick: () => act(() => { ready(u); b.attack(u.id, foe.id, w); }) }, h('span', { class: 'n' }, `${p.chance}%`), h('b', {}, `${t(w)}, ${p.damage} damage`), h('small', {}, p.reasons.map((r) => `${t(r.key)} ${r.value > 0 ? '+' : '−'}${Math.abs(r.value)}`).join(', ') || 'Clear shot'))),
        can.length ? null : h('p', { class: 'dim' }, t(opts.find((o) => data.weapons[o.w].kind === 'ranged')?.p.why ?? (charge ? 'not_touching' : opts[0].p.why))),
        charge ? h('div', { class: 'row' }, btn('Charge in', () => act(() => { ready(u); b.charge(u.id, foe.id); }), { class: can.length ? '' : 'go' })) : closer(u, foe) ? h('div', { class: 'row' }, btn('Get closer', () => { aim = closer(u, foe); target = null; redraw(); })) : null, foot);
      return;
    }
    put('panel', head, h('p', { class: 'dim' }, 'Tap the ground to move, or a foe to attack.'), foot);
  }

  // ---- choosing
  let near = null;                                              // the furthest this action takes them along the way to a foe; worked out once per choice
  function closer(u, foe) {
    const key = `${b.state.log.length} ${u.id} ${foe.id}`;
    if (near?.key === key) return near.aim;
    const far = b.field(u, Infinity, foe.pos), way = b.touching(u, foe) ? null : b.chargeSpot(u, foe, far)?.way, pos = way && way.length > .3 && b.stopShort(u, way.path, Math.min(way.length, b.type(u).move), spots.f), to = pos && spots.f.to(pos);
    near = { key, aim: to ? { pos: { z: 0, ...pos }, way: to } : null }; return near.aim;
  }
  const ready = (u) => { if (b.state.active !== u.id) b.begin(u.id); };
  function select(id) {
    sel = id; aim = target = null;
    const u = b.unit(id), f = b.field(u, b.type(u).move);
    spots = f.spots().filter((p) => f.standable(p)); spots.f = f; redraw();
  }
  function auto() { const w = b.waiting('player'); if (b.state.active) select(b.state.active); else if (w.length) select((w.find((u) => u.id === sel) ?? w[0]).id); }
  function go() { const u = b.unit(sel), pos = aim.pos; act(() => { ready(u); b.move(u.id, pos); }); }

  async function act(f) {
    if (busy) return;
    busy = 'mine'; aim = target = spots = null;
    const token = live;
    try { f(); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); }
    keep(); redraw();
    if (!await play(token)) return;
    await enemies(token);
  }
  const keep = () => { b.state.rng = b.rng.state; G.save(); };
  async function enemies(token) {
    while (!b.state.over && b.state.side === 'enemy') {
      busy = 'theirs'; panel(); marks(); await sleep(350); if (token !== live) return;
      takeTurn(b, b.rng.pick(b.waiting('enemy')).id); keep();
      if (!await play(token)) return;
    }
    busy = null;
    if (b.state.over) { sel = spots = null; redraw(); await sleep(700); if (token !== live) return; if (canSearch(G.game)) startHunt(); else G.fightOver(); return; }
    auto();
  }

  // ---- the fight is won: the player's own character walks to whatever is tapped and searches it
  function startHunt() {
    hunt = { place: toSearch(G.game), who: 'p1', busy: null, to: null };
    for (const u of shown.values()) if (u.side === 'player') { delete u.pose; u.gone = false; }      // whoever went down is back on their feet, as at the end of every fight
    inside = false; backdrop = scenery(); sfx('win', { vary: 0 }); music('camp');
    const me = shown.get(hunt.who); view.lookAt(me.x, me.y, me.z); redraw();
  }
  function leaveHunt() { if (!hunt) return; hunt = null; icons(); dial(view, null); put('panel'); G.fightOver(); }
  const wayOut = () => { const u = b.unit(hunt.who); return b.ground.reach({ pos: u.pos, radius: u.radius }); };
  async function walkTo(way, token) {
    const u = shown.get(hunt.who), end = way.path.at(-1);
    await stroll(u, way.path, way.length, Math.max(4.5, way.length / 4), token); if (token !== live) return false;
    b.unit(hunt.who).pos = { x: end.x, y: end.y, z: end.z ?? 0 }; keep(); return true;
  }
  async function searchIt(s) {
    if (!fits(data, G.game, { [s.body ? 'items' : 'materials']: s.gives })) { deny(t('pack_full')); return; }
    const way = besideSpot(data, wayOut(), s, b.unit(hunt.who).radius), token = live; if (!way) { deny(t('cannot_reach')); return; }
    hunt.to = s.id; hunt.busy = `Going to search ${called(s)}…`; redraw();
    if (!await walkTo(way, token)) return;
    const u = shown.get(hunt.who), seconds = s.body ? data.loot.bodies.seconds : clearSeconds(data, s.type, data.loot.spots), loops = Math.max(1, Math.round(seconds / .9));
    u.facing = facingTo(u, s); hunt.busy = `Searching ${called(s)}…`; panel(); sfx('search');
    await tween(seconds * 1000, (k) => { u.pose = { clip: 'gather', k: Math.min(k, .9999) * loops % 1 }; dial(view, k, { ...s, z: tall(s) + .35, lift: 46 }); people(); }, token);
    if (token !== live) return;
    delete u.pose; dial(view, null);
    let got = {}; try { got = searchSpot(data, G.game, hunt.who, s.id); if (!s.searched) toast('You cannot carry it all. The rest stays here.'); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); }
    keep(); if (s.searched) sfx('clear'); hunt.busy = hunt.to = null; redraw();
    Object.entries(got).forEach(([k, n], i) => setTimeout(() => { if (token === live) floater(view, `+${n} ${t(k)}`, s.x, s.y, tall(s) + .5 + i * .45, 'var(--leaf)'); }, i * 260));
  }
  async function huntTap(px, py) {
    if (hunt.busy) return;
    const near = hunt.place.filter((s) => !(inside && s.z > 1)).map((s) => { const [x, y] = iconAt(s), [gx, gy] = view.toScreen(s.x, s.y, s.z ?? 0); return { s, d: Math.min(Math.hypot(px - x, py - (y - 20)), Math.hypot(px - gx, py - (gy + y) / 2)) }; }).filter((e) => e.d < 34).sort((p, q) => p.s.searched - q.s.searched || p.d - q.d)[0];
    if (near) { if (near.s.searched) toast('Nothing left there.'); else await searchIt(near.s); return; }
    const reach = wayOut(), token = live;                        // anywhere else: just walk there
    for (const z of [...b.ground.levels].reverse()) {
      if (z && inside) continue;
      const way = reach.to({ ...view.toWorld(px, py, z), z }); if (!way) continue;
      hunt.busy = '…'; redraw(); if (await walkTo(way, token)) { hunt.busy = null; redraw(); } return;
    }
    deny(t('cannot_reach'));
  }

  // ---- playing back what happened
  const tween = (ms, f, token) => new Promise((done) => { const t0 = performance.now(), run = () => { if (token !== live) return done(); const k = Math.min(1, (performance.now() - t0) / ms); f(k); if (k < 1) setTimeout(run, 16); else done(); }; run(); });
  const show = (u) => { const [x, y] = view.toScreen(u.x, u.y, u.z); if (x < 60 || y < 110 || x > innerWidth - 60 || y > innerHeight - 260) view.lookAt(u.x, u.y, u.z); };
  const stroll = (u, path, length, speed, token) => tween(Math.max(120, length / speed * 1000), (k) => { const p = along(path, k * length * 1.001); if (Math.floor(k * length / 1.1) !== Math.floor((u.walked ?? 0) / 1.1)) sfx('step'); Object.assign(u, p, { walked: k * length }); if (token !== live) return; show(u); people(); if (hunt) marks(); }, token)
    .then(() => { delete u.walked; const end = path.at(-1); Object.assign(u, { x: end.x, y: end.y, z: end.z ?? 0 }); });
  async function play(token) {
    for (; token === live && played < b.state.log.length; played++) {
      const e = b.state.log[played], u = e.id && shown.get(e.id);
      if (token !== live) return false;
      watch = [e.id, e.target].filter(Boolean);
      if (e.kind === 'move' || e.kind === 'charge') {
        show(u); await stroll(u, e.path, e.length, e.kind === 'charge' ? 8 : 5, token); if (e.target) u.facing = facingTo(u, shown.get(e.target)); people(); marks();
      } else if (e.kind === 'attack') {
        const v = shown.get(e.target), gun = data.weapons[e.weapon].kind === 'ranged', home = { x: u.x, y: u.y };
        u.facing = facingTo(u, v); show(v); people(); if (u.side === 'enemy' || e.free) await sleep(240);
        const noise = weaponSound(e.weapon, data.weapons[e.weapon]), hurt = () => { if (e.hit && e.dealt) sfx(gun ? 'bullet_hit' : 'melee'); else if (e.hit) sfx('blocked'); };
        sfx(noise);
        if (gun) { u.pose = { clip: 'shoot', k: 0 }; const high = (q) => q.z + data.units[q.type].height * .75, miss = e.hit ? 0 : .7; await tween(170, (k) => { const a = Math.max(0, k - .35), at = (j) => [u.x + (v.x - u.x + miss) * j, u.y + (v.y - u.y + miss) * j], z = (j) => high(u) + (high(v) - high(u)) * j; effects = line(at(a), at(k), z(a), .07, '#ffe9b0', 1, z(k)); marks(); }, token); effects = []; marks(); u.pose.k = .99; }
        else await tween(paint.clip(u, 'strike') ? 420 : 220, (k) => { u.pose = { clip: 'strike', k }; const s = Math.sin(k * Math.PI) * .35; u.x = home.x + (v.x - home.x) * s; u.y = home.y + (v.y - home.y) * s; people(); }, token);
        Object.assign(u, home); hurt(); if (e.hit) v.pose = { clip: 'hit', k: 0 };
        const z = v.z + data.units[v.type].height + .3;
        if (!e.hit) floater(view, 'Miss', v.x, v.y, z, 'var(--dim)'); else if (!e.dealt) floater(view, 'Blocked', v.x, v.y, z, 'var(--sky)'); else floater(view, `−${e.dealt}`, v.x, v.y, z, v.side === 'player' ? 'var(--blood)' : '#ffd98a');
        v.left -= e.dealt ?? 0; people(); await sleep(260); delete u.pose; delete v.pose; people(); await sleep(260);
      } else if (e.kind === 'down') { u.gone = true; sfx('fall'); if (paint.clip(u, 'down')) await tween(650, (k) => { u.pose = { clip: 'down', k }; people(); }, token); people(); marks(); floater(view, `${u.label} is down`, u.x, u.y, u.z + .8); await sleep(500); }
    }
    if (token === live) watch = null;
    return token === live;
  }

  return {
    enter(battle) {
      b = battle; live++; played = b.state.log.length; sel = spots = aim = target = busy = hunt = watch = null; inside = false; effects = []; $('world').hidden = false; document.body.classList.add('nobar'); put('bar');
      const m = b.state.map; floor(); view.setBox(0, 0, m.width, m.height);
      shown = new Map(b.state.units.map((u) => { const foe = b.state.units.filter((v) => v.side !== u.side).sort((p, q) => Math.hypot(p.pos.x - u.pos.x, p.pos.y - u.pos.y) - Math.hypot(q.pos.x - u.pos.x, q.pos.y - u.pos.y))[0]; return [u.id, { type: u.type, side: u.side, label: name(u), ...u.pos, facing: facingTo(u.pos, foe.pos), left: b.left(u), gone: u.down }]; }));
      for (const u of shown.values()) if (u.gone && paint.clip(u, 'down')) u.pose = { clip: 'down', k: 1 };
      music(G.game.battle.raid ? 'raid' : 'fight');
      backdrop = scenery(); const me = b.standing('player')[0] ?? b.state.units[0]; view.lookAt(me.pos.x, me.pos.y, me.pos.z, innerWidth < 700 ? .6 : .85);
      redraw(); enemies(live);
    },
    leave() { live++; hunt = b = watch = null; view.setWindows([]); view.setMarks([]); view.setTurn(0); put('floaters'); },      // the camera moves as the view turns back, so clear last
    camera: () => { if (b) tags(); },
    tap(px, py) {
      if (hunt) { huntTap(px, py); return; }
      if (busy || !player()) return;
      let best = null;                                          // people first: whoever is nearest under the finger
      for (const u of b.standing()) { if (inside && u.pos.z > 1) continue; const [x, y0] = view.toScreen(u.pos.x, u.pos.y, u.pos.z), [, y1] = view.toScreen(u.pos.x, u.pos.y, u.pos.z + u.height), d = Math.hypot(px - x, py - Math.min(y0, Math.max(y1, py))); if (d < 24 && (!best || d < best.d)) best = { d, u }; }
      if (best?.u.side === 'enemy') { if (!sel) auto(); target = best.u.id; aim = null; redraw(); return; }
      if (best && b.waiting('player').includes(best.u) && best.u.id !== sel) { if (b.state.active) toast('Finish this turn first.'); else select(best.u.id); return; }
      if (!sel || !spots) return;
      target = null;
      let pos = null;
      for (const z of [...b.ground.levels].reverse()) {          // upper floors are in front of what is below them
        if (z && inside) continue;
        const w = view.toWorld(px, py, z);
        if (z && !b.slabs.some((f) => Math.abs(f.z - z) < .1 && pointInPoly(w, f.poly))) continue;
        const near = spots.filter((p) => Math.abs(p.z - z) < .1 && Math.hypot(p.x - w.x, p.y - w.y) < .45).sort((p, q) => Math.hypot(p.x - w.x, p.y - w.y) - Math.hypot(q.x - w.x, q.y - w.y))[0];
        if (spots.f.standable(w) && spots.f.to(w)) { pos = w; break; } if (near) { pos = { x: near.x, y: near.y, z: near.z }; break; }
      }
      const way = pos && spots.f.to(pos);
      if (!way) { aim = null; deny(t('cannot_reach')); redraw(); return; }
      if (aim && Math.hypot(aim.pos.x - pos.x, aim.pos.y - pos.y) < .5) { go(); return; }
      aim = { pos, way }; redraw();
    },
  };
}
