// Somebody else's camp: look around, open a chest on your own store, give through their beacon. Nothing of theirs can be changed.
// camp: what campForVisitors in game/src/sharing.js gives. send(gift): hands a gift on to its owner.
import * as S from '../../game/src/settlement.js';

import { Ground } from '../../game/src/paths.js';
import { pointInPoly, rectPoly } from '../../game/src/geometry.js';
import { along } from './camp.js';
import { facingTo } from './draw.js';
import { outline, ring } from './shapes.js';
import { music, sfx } from './sound.js';
import { chestSheet, giveSheet } from './store.js';
import { $, btn, h, put, toast } from './ui.js';

const USES = { storage_chest: 'Open it', radio_beacon: 'Give something' };

export function visitScreen(G) {
  const { data, view, paint, t } = G;
  let camp, send, folk = [], me = null, ground = null, picked = null, walk = null;
  const poly = (e) => rectPoly(e.x, e.y, ...data.structures[e.type].size, e.turn);

  function stand() {                                            // their people around the fire, you at the edge of the lot
    ground = new Ground(S.settlementMap(data, camp)); const mesh = ground.mesh(0.4), fire = camp.structures.find((e) => e.type === 'camp_fire') ?? camp.structures[0] ?? { x: camp.lot.width / 2, y: camp.lot.depth / 2 }; folk = [];
    const free = (q) => ground.index(q) >= 0 && !mesh[ground.index(q)] && folk.every((o) => Math.hypot(o.x - q.x, o.y - q.y) > 1.3);
    const near = (c, from) => { for (let k = from; k < 2500; k++) { const r = .45 * Math.sqrt(k) + .6, q = { x: c.x + Math.cos(k * 2.399963) * r, y: c.y + Math.sin(k * 2.399963) * r, z: 0 }; if (free(q)) return { ...q, facing: facingTo(q, fire) }; } return null; };
    for (const p of camp.people) { const q = near(fire, 6); if (q) folk.push({ type: p.type, ...q }); }
    me = { type: G.game.party[0].type, ...near({ x: camp.lot.width / 2, y: 2 }, 0) };
  }
  const people = () => paint.show({ things: [...camp.junk.map(paint.junk), ...camp.structures.map(paint.structure)], sprites: camp.buildings.flatMap((b) => paint.building(b)), units: [...folk, me] });
  function redraw() {
    const p = picked && camp.structures.find((e) => e.id === picked), w = camp.lot.width, d = camp.lot.depth; people();
    view.setMarks([...outline([[0, 0], [w, 0], [w, d], [0, d]], .02, .08, '#e8d7ae', .35), ...ring(me.x, me.y, .02, .34, .05, '#b9cf86', .6), ...(p ? outline(poly(p), .03, .08, '#f0c987') : [])]);
    put('top', h('span', { class: 'chip' }, `${camp.owner.name}: `, h('b', {}, t(S.stage(data, camp)))), btn('Menu', G.menu, { class: 'right' }));
    put('bar', walk ? null : btn('Town map', () => G.go('town'), { class: 'go' }));
    if (walk) put('panel', h('p', { class: 'dim' }, 'On the way…'));
    else if (!p) put('panel', h('p', { class: 'dim' }, `You are a guest here. ${S.beaconOf(camp) ? 'Tap the radio beacon to give something.' : 'They have no radio beacon yet, so there is no way to give them anything.'}`));
    else put('panel', h('h2', {}, t(p.type)), h('p', { class: 'dim' }, p.type === 'radio_beacon' ? 'Whatever you give here goes to the people of this camp.' : 'It opens on your own store.'), h('div', { class: 'row' }, btn(USES[p.type], () => goTo(p), { class: 'go' }), btn('Cancel', () => { picked = null; redraw(); })));
  }
  function goTo(e) {
    const r = ground.reach({ pos: me, radius: .35 }), [a, b] = data.structures[e.type].size, far = Math.hypot(a, b) / 2 + .5;
    const way = Array.from({ length: 24 }, (_, k) => r.to({ x: e.x + Math.cos(k * Math.PI / 12) * far, y: e.y + Math.sin(k * Math.PI / 12) * far, z: 0 })).filter(Boolean).sort((p, q) => p.length - q.length)[0];
    const open = () => { walk = null; me.facing = facingTo(me, e); delete me.walked; redraw(); if (e.type === 'storage_chest') chestSheet(G, camp, redraw); else giveSheet(G, camp, send, redraw); };
    if (!way) { toast(t('cannot_reach')); return; }
    if (way.length < .2) { open(); return; }
    walk = { path: way.path, length: way.length, start: performance.now(), speed: Math.max(4.5, way.length / 2.5), then: open }; redraw();
  }
  return {
    enter(c, hand) {
      camp = c; send = hand; picked = walk = null; document.body.classList.remove('nobar'); $('world').hidden = false; music('camp');
      view.setGround(G.campTiles(camp.lot)); view.setBox(-3, -3, camp.lot.width + 3, camp.lot.depth + 3); stand(); const b = S.beaconOf(camp) ?? me; view.lookAt(b.x, b.y, 0, Math.min(.8, Math.max(.5, innerWidth / 1500))); redraw();
    },
    leave() { walk = null; view.setMarks([]); },
    frame(now) {
      if (!walk) return; const d = (now - walk.start) / 1000 * walk.speed, p = along(walk.path, d);
      if (Math.floor(d / 1.1) !== Math.floor((me.walked ?? 0) / 1.1)) sfx('step');
      Object.assign(me, { x: p.x, y: p.y, facing: p.facing, walked: d }); if (d >= walk.length) walk.then(); else people();
    },
    tap(px, py) {
      if (walk) return; let best = null;
      for (const e of camp.structures) if (USES[e.type]) for (let z = 0; z <= data.structures[e.type].height; z += .15) { const w = view.toWorld(px, py, z); if (pointInPoly(w, poly(e)) && (!best || w.x - w.y > best.front)) best = { front: w.x - w.y, id: e.id }; }
      picked = best?.id ?? null; redraw();
    },
  };
}
