// The sheets that open on a storage chest and on a radio beacon. Used in your own camp and in somebody else's.
import * as S from '../../game/src/settlement.js';
import * as X from '../../game/src/sharing.js';
import { RuleError } from '../../game/src/errors.js';
import { sfx } from './sound.js';
import { btn, closeSheet, h, sheet, toast, deny } from './ui.js';

export const bagWords = (t, bags) => ['materials', 'items'].flatMap((b) => Object.entries(bags?.[b] ?? {})).filter(([, n]) => n).map(([k, n]) => `${n} ${t(k).toLowerCase()}`).join(', ');
export const packWords = (data, g) => (X.canCarry(data, g) === Infinity ? '' : ` ${X.carried(data, g)} of ${X.canCarry(data, g)}`);
const rows = (bags) => ['materials', 'items'].flatMap((b) => Object.entries(bags[b]).filter(([, n]) => n > 0).map(([k, n]) => ({ b, k, n })));

// The same store wherever the chest stands: only the player's own things are ever in it.
export function chestSheet(G, camp, after) {
  const { t } = G, g = G.game, away = camp !== g.settlement;
  const move = (f, what) => { try { f(g, camp, what); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); return; } sfx('place'); G.save(); after?.(); chestSheet(G, camp, after); };
  const list = (bags, f, verb) => h('div', { class: 'list' }, rows(bags).map(({ b, k, n }) => h('div', { class: 'goods' }, h('b', {}, t(k)), h('span', {}, n),
    h('div', {}, [1, 10].filter((c) => c < n).map((c) => btn(`${c}`, () => move(f, { [b]: { [k]: c } }), { 'aria-label': `${verb} ${c} ${t(k)}` })), btn('All', () => move(f, { [b]: { [k]: n } }), { 'aria-label': `${verb} all ${t(k)}` })))));
  sheet(t('storage_chest'), [packWords(G.data, g) ? h('p', {}, `Pack: ${packWords(G.data, g).trim()} places used. Only equipment and rare things take up room.`) : null, h('p', { class: 'dim' }, away ? 'Every chest opens on your own store back home. Nobody else sees it, and you do not see theirs.' : 'Your store. Every chest in every camp opens on it, but only for you.'),
    h('h3', {}, 'You carry: put in'), X.isEmpty(g.pack) ? h('p', { class: 'dim' }, 'Nothing.') : [list(g.pack, X.putInChest, 'Put in'), h('div', { class: 'row' }, btn('Put it all in the chest', () => move(X.putInChest, undefined), { class: 'go' }))],
    h('h3', {}, 'In your store: take out'), X.isEmpty(g.settlement) ? h('p', { class: 'dim' }, 'Nothing.') : list(g.settlement, (...a) => X.takeFromChest(G.data, ...a), 'Take out')]);
}

// Giving to somebody else's camp. send(gift) hands it on to them; if that fails, it comes back into the pack.
export function giveSheet(G, camp, send, after) {
  const { t } = G, g = G.game, want = { materials: {}, items: {} };
  const draw = () => {
    const some = !X.isEmpty(want);
    sheet(`Give to ${camp.owner.name}`, [h('p', { class: 'dim' }, 'Choose from what you carry. A storage chest can fetch more from your own store.'),
      X.isEmpty(g.pack) ? h('p', {}, 'You are not carrying anything.') : h('div', { class: 'list' }, rows(g.pack).map(({ b, k, n }) => { const set = (v) => { want[b][k] = Math.max(0, Math.min(n, v)); draw(); }, now = want[b][k] ?? 0;
        return h('div', { class: 'goods' }, h('b', {}, t(k)), h('span', {}, `${now} of ${n}`), h('div', {}, btn('−', () => set(now - 1), { 'aria-label': `Less ${t(k)}` }), btn('+', () => set(now + 1), { 'aria-label': `More ${t(k)}` }), btn('All', () => set(n), { 'aria-label': `All ${t(k)}` }))); })),
      h('div', { class: 'row' }, btn('Give it', give, { class: 'go', disabled: !some }))]);
  };
  async function give() {
    let gift; try { gift = X.donate(g, camp, want); } catch (e) { if (!(e instanceof RuleError)) throw e; deny(t(e.code)); return; }
    closeSheet(); G.save();
    try { await send(gift); sfx('arrival', { vary: 0 }); toast(`You gave ${bagWords(t, gift)}.`); } catch (e) { console.error(e); for (const b of ['materials', 'items']) for (const [k, n] of Object.entries(gift[b])) g.pack[b][k] = (g.pack[b][k] ?? 0) + n; G.save(); deny('It did not get through. You still have it.'); }
    after?.();
  }
  draw();
}

// What the beacon panel says in your own camp.
export function beaconWords(data, t, s) {
  const next = S.nextBeacon(data, s), level = S.beaconLevel(s), of = data.life.beacon.levels.length;
  return { next, title: `${t('radio_beacon')}, level ${level} of ${of}`, text: next ? `It calls settlers in. The next level adds ${next.widen} metres of land on every side${next.stage !== S.stage(data, s) ? ` and makes this a ${t(next.stage)}` : ''}.` : 'It calls settlers in. It cannot be built up any further.' };
}
