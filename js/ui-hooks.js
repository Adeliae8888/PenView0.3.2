/* ==== ui-hooks.js ==== TAC 2版目の画面：データパネルの Hook の行、2点 Hook の道具（2P ボタン → 2回タップ）、HOOK タブ（一覧・×・全消去）
 * UI は使ってみて直す前提 */
import { state, currentVariation } from './state.js';
import { esc } from './map-render.js';
import { formatBe } from './coords.js';
import { findObject } from './objects.js';
import { hookTarget, hooks2, hookReading, clearHook, addHook2, removeHook2, clearAllHooks, resolveRef, measureBr, formatBr, MAX_HOOK2 } from './hooks.js';

const $ = (id) => document.getElementById(id);
const p2 = { on: false, first: null };
let deps = { snapRef: null, requestDraw: () => {} };

/* ==== hookCtx ==== resolveRef に渡す今の状態 */
export function hookCtx() {
  return { own: state.own, bullseye: state.settings.bullseye, findObject };
}

/* ==== hookRowHtml ==== データパネル（TAC）の Hook の行：「HOOK SA6 045/32」と対象の B/E、× で外す。Hook が無ければ空 */
export function hookRowHtml() {
  const v = currentVariation().value;
  const r = hookReading(hookCtx(), v);
  if (!r) return '';
  const be = r.target && !r.target.hidden ? formatBe(r.target, state.settings.bullseye, v) : '---/--';
  return `<div class="dp-hook"><b>HOOK</b><span class="hk-name">${esc(r.name)}</span><span class="hk-br">${esc(r.br)}</span>
    <small>B/E ${esc(be)}</small><button type="button" class="btn sm hk-x" data-hook-clear aria-label="Hook を外す">×</button></div>`;
}

/* ==== hook2Pending ==== 2点 Hook の点を置いている途中か（描画の仮の線用） */
export function hook2Pending() { return p2.on ? p2.first : null; }

/* ==== toggleHook2 ==== 2P ボタン：ON で次の2回のタップを端点にする。上限なら ON にしない */
export function toggleHook2() {
  if (!p2.on && hooks2().length >= MAX_HOOK2) { setHook2Status(`2点 Hook は ${MAX_HOOK2} 本までです（HOOK タブで消せます）`); return false; }
  p2.on = !p2.on;
  p2.first = null;
  setHook2Status(p2.on ? '2点 Hook：1点目をタップ' : '');
  $('hook2Btn')?.classList.toggle('active', p2.on);
  return p2.on;
}

function setHook2Status(text) {
  const el = $('hook2Status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}

/* ==== hook2Handlers ==== 地図の道具：2P が ON の間のタップを端点に（点・オブジェクト・自機・ブルズアイに吸い付く）。2点目で1本でき、道具は終わる */
export function hook2Handlers() {
  return {
    onAnyTap: (sx, sy) => {
      if (!p2.on || state.settings.mode !== 'TAC') return false;
      const ref = deps.snapRef(sx, sy);
      if (!p2.first) { p2.first = ref; setHook2Status('2点 Hook：2点目をタップ'); deps.requestDraw(); return true; }
      if (!addHook2(p2.first, ref)) { setHook2Status('同じ点です。別の点をタップ'); return true; }
      toggleHook2();
      deps.requestDraw();
      return true;
    },
  };
}

/* ==== refLabel ==== 一覧での端点の名前 */
function refLabel(ref) {
  const p = resolveRef(ref, hookCtx());
  return p ? p.name : '（なし）';
}

/* ==== renderHookTab ==== HOOK タブ：Hook と 2点 Hook の一覧（BR つき）、1本ずつ ×、全部消す */
export function renderHookTab(el) {
  const v = currentVariation().value;
  const ctx = hookCtx();
  const h = hookReading(ctx, v);
  const rows = hooks2().map((p) => {
    const a = resolveRef(p.a, ctx);
    const b = resolveRef(p.b, ctx);
    const br = a && b && !a.hidden && !b.hidden ? formatBr(measureBr(a, b, v)) : '---/--';
    return `<tr><td><span class="hk-swatch" style="background:${esc(p.color)}"></span>${esc(refLabel(p.a))} → ${esc(refLabel(p.b))}</td><td class="mono">${esc(br)}</td>
      <td><button type="button" class="btn sm danger" data-hk-del="${esc(p.id)}">×</button></td></tr>`;
  }).join('');
  el.innerHTML = `<h3>HOOK（自機 → 対象）</h3>
    ${h ? `<table class="pts"><tr><td>OWN → ${esc(h.name)}</td><td class="mono">${esc(h.br)}</td><td><button type="button" class="btn sm danger" data-hk-clear>×</button></td></tr></table>` : '<p class="muted">なし。地図の長押し（PC は右クリック）→ HOOK</p>'}
    <h3>2点 Hook（${hooks2().length}/${MAX_HOOK2}）</h3>
    ${rows ? `<table class="pts">${rows}</table>` : '<p class="muted">なし。右の列の 2P → 2回タップ</p>'}
    <div class="row wrap actions"><button type="button" class="btn danger" data-hk-all ${hookTarget() || hooks2().length ? '' : 'disabled'}>全部消す</button></div>`;
}

export function bindHookTab(el) {
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.hkDel) removeHook2(t.dataset.hkDel);
    if (t.hasAttribute('data-hk-clear')) clearHook();
    if (t.hasAttribute('data-hk-all')) clearAllHooks();
  });
}

/* ==== bindHooks ==== 2P ボタン・データパネルの ×。snapRef は main.js の吸い付き（参照を返す） */
export function bindHooks(d) {
  deps = { ...deps, ...d };
  $('hook2Btn')?.addEventListener('click', () => { toggleHook2(); deps.requestDraw(); });
  $('dataPanel').addEventListener('click', (e) => { if (e.target.closest('[data-hook-clear]')) clearHook(); });
}

/* ==== cancelHook2 ==== NAV に切り替えたときなど、置いている途中の 2P をやめる */
export function cancelHook2() { if (p2.on) toggleHook2(); }
