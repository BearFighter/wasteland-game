import { sfx } from './sound.js';
// Small helpers for the page around the picture. Text always goes in as text, never as markup.
export const $ = (id) => document.getElementById(id);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k === 'disabled') e.disabled = true; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
export const btn = (text, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, text);
export const put = (id, ...kids) => $(id).replaceChildren(...kids.flat(Infinity).filter(Boolean));

let toastTimer;
export function toast(text) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600); }
export const deny = (text) => { toast(text); sfx('deny'); };
document.addEventListener('click', (e) => { if (e.target.closest?.('button, label.file')) sfx('click'); });

let before = null, closed = null;
export function sheet(title, kids, onclose = null) {
  before ??= document.activeElement; closed = onclose;
  const x = btn('Close', closeSheet);
  put('sheet', h('div', { class: 'head' }, h('h2', { id: 'sheet-title' }, title), x), kids);
  $('sheet').setAttribute('aria-labelledby', 'sheet-title'); $('sheet').hidden = false; $('sheet').scrollTop = 0; x.focus({ preventScroll: true });
}
export function closeSheet() { if ($('sheet').hidden) return; $('sheet').hidden = true; put('sheet'); before?.focus?.({ preventScroll: true }); before = null; const f = closed; closed = null; f?.(); }
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

export const words = (data) => (k) => data.text[k] ?? String(k).replaceAll('_', ' ');
export const bag = (b) => Object.entries(b).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing';
// How far along someone's work is, shown over the thing they work on. k from 0 to 1, or null to take it away.
export function dial(view, k, at) {
  const old = $('floaters').querySelector('.dial');
  if (k === null) { old?.remove(); return; }
  const e = old ?? h('div', { class: 'dial', role: 'progressbar', 'aria-label': 'Work done' }, h('i')), [x, y] = view.toScreen(at.x, at.y, at.z ?? 1.5);
  if (!old) $('floaters').append(e);
  e.style.transform = `translate(${x}px, ${y - (at.lift ?? 0)}px) translate(-50%, -100%)`; e.firstChild.style.transform = `scaleX(${k})`;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function floater(view, text, x, y, z, color) {
  const [a, b] = view.toScreen(x, y, z), e = h('b', { style: `left:${a}px;top:${b}px;color:${color ?? 'var(--ink)'}` }, text);
  $('floaters').append(e); setTimeout(() => e.remove(), 1500);
}
