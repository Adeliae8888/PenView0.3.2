/* ==== ui-strip.js ==== TAC 2版目：画面下の帯の画面。欄を長押し（PC はクリック・右クリック）で項目を選ぶ。設定で欄の数・各欄の項目・表示の ON/OFF
 * TAC パネル（左下）は帯に統合（ユーザー 2026-11-27）：帯を出している間はパネルを隠す。帯を OFF にするとパネルに戻る */
import { state, updateSettings, currentVariation } from './state.js';
import { esc } from './map-render.js';
import { now } from './clock.js';
import { navContext, liveNav } from './nav.js';
import { objects, findObject } from './objects.js';
import { mezRows } from './mez.js';
import { hookReading } from './hooks.js';
import { hookCtx } from './ui-hooks.js';
import { STRIP_ITEMS, STRIP_MIN, STRIP_MAX, normalizeStrip, stripValue, stripLevel, nearestThreat } from './strip.js';

const $ = (id) => document.getElementById(id);
const LONG_PRESS_MS = 550;
const SLOT_MIN_PX = 112;                    // 欄の幅がこれ未満になるなら2段にする
const FONT_MIN_PX = 10;                     // 文字はここまで縮める（それでも入らなければ … ）
const WRAP_BELOW_PX = 14;                   // ここまで縮めても入らない値は空白で2行にする
const sw = { acc: 0, startedAt: null };   // ストップウォッチ（保存しない）
let press = null;
let picking = null;                         // 項目を選んでいる欄の番号

export function stripOn() { return state.settings.mode === 'TAC' && state.settings.tacStripOn !== false; }
export function stripSlots() { return normalizeStrip(state.settings.tacStrip); }

/* ==== stopwatchMs ==== 今のストップウォッチの値 */
function stopwatchMs(t) { return sw.acc + (sw.startedAt ? t - sw.startedAt : 0); }

/* ==== tapStopwatch ==== 0 → 開始 → 停止 → 0 */
export function tapStopwatch(t = now()) {
  if (sw.startedAt) { sw.acc += t - sw.startedAt; sw.startedAt = null; } else if (sw.acc > 0) sw.acc = 0; else sw.startedAt = t;
}

/* ==== stripEnv ==== 値の計算に要る今の状態 */
function stripEnv(t) {
  const v = currentVariation().value;
  const nav = navContext();
  const sel = state.selection?.objId ? findObject(state.selection.objId) : state.selection;
  return {
    own: state.own, variation: v, bullseye: state.settings.bullseye, coordFormat: state.settings.coordFormat, t,
    takeoffAt: nav.route?.flight?.takeoffAt || null, stopwatchMs: stopwatchMs(t), live: nav.route ? liveNav(nav, state.own, t) : null,
    bingo: nav.route?.bingo, hook: hookReading(hookCtx(), v), threat: nearestThreat(state.own, objects(), v), mez: mezRows(objects()), sel,
  };
}

/* ==== renderStrip ==== 帯を描く（TAC で表示 ON のときだけ）。body に tac-strip-on（左下のパネル・縮尺を上へずらす） */
export function renderStrip() {
  const el = $('tacStrip');
  const on = stripOn();
  document.body.classList.toggle('tac-strip-on', on);
  el.classList.toggle('hidden', !on);
  if (!on) return;
  const t = now();
  const env = stripEnv(t);
  const slots = stripSlots();
  el.style.setProperty('--strip-n', String(slots.length));
  el.style.setProperty('--strip-half', String(Math.ceil(slots.length / 2)));   // スマホ縦は2段
  el.innerHTML = slots.map((k, i) => {
    const run = k === 'stopwatch' && sw.startedAt ? ' run' : '';
    const warn = k === 'mez' && env.mez.length ? ' warn' : '';
    const lv = stripLevel(k, env);
    const val = esc(stripValue(k, env)).replace(/\n/g, '<br>');   // NEXT TOS・DEST TOS は2段
    return `<button type="button" class="ts-slot${run}${warn}${lv ? ` lv-${lv}` : ''}${val.includes('<br>') ? ' two' : ''}" data-slot="${i}" data-key="${k}"><b>${esc(STRIP_ITEMS[k][0])}</b><span>${val}</span></button>`;
  }).join('');
  fitStrip(el, slots.length);
}

/* ==== fitStrip ==== 見切れ対策（2026-11-27 実機）：欄が狭ければ2段にし、それでも入らない値は文字を縮める。帯の高さは --strip-h（縮尺等をその上へ） */
function fitStrip(el, n) {
  el.classList.toggle('rows2', el.clientWidth / n < SLOT_MIN_PX);
  el.querySelectorAll('.ts-slot span').forEach((s) => {
    s.style.fontSize = '';
    s.classList.remove('wrap');
    const over = () => s.scrollWidth > s.clientWidth + 1 || s.scrollHeight > s.clientHeight + 1;
    let size = parseFloat(getComputedStyle(s).fontSize);
    while (over() && size > WRAP_BELOW_PX) { size -= 1; s.style.fontSize = `${size}px`; }
    if (over() && /\s/.test(s.textContent)) s.classList.add('wrap');   // 長い値（座標・長い名前）は空白で2行に
    while (over() && size > FONT_MIN_PX) { size -= 1; s.style.fontSize = `${size}px`; }
  });
  document.body.style.setProperty('--strip-h', `${el.offsetHeight}px`);
}

/* ==== openPicker ==== 欄の項目を選ぶ一覧（グループごと） */
function openPicker(i) {
  picking = i;
  const cur = stripSlots()[i];
  const groups = {};
  Object.entries(STRIP_ITEMS).forEach(([k, [, desc, g]]) => { (groups[g] ||= []).push(`<button type="button" class="chip${k === cur ? ' on' : ''}" data-pick="${k}">${esc(STRIP_ITEMS[k][0])}<small> ${esc(desc)}</small></button>`); });
  const box = $('stripPicker');
  box.innerHTML = `<div class="sheet-head"><h2>欄 ${i + 1} の項目</h2><button type="button" class="btn" data-pick-close>閉じる</button></div>
    ${Object.entries(groups).map(([g, items]) => `<h3>${esc(g)}</h3><div class="chips">${items.join('')}</div>`).join('')}`;
  box.classList.remove('hidden');
}

/* ==== setSlot ==== 欄 i の項目を key に */
export function setSlot(i, key) {
  const slots = stripSlots();
  if (!STRIP_ITEMS[key] || i < 0 || i >= slots.length) return;
  slots[i] = key;
  updateSettings({ tacStrip: slots });
}

/* ==== setSlotCount ==== 欄の数（4〜8）。増やした分は使っていない項目で補う */
export function setSlotCount(n) {
  const slots = stripSlots();
  const count = Math.max(STRIP_MIN, Math.min(STRIP_MAX, Number(n) || STRIP_MIN));
  const extra = Object.keys(STRIP_ITEMS).filter((k) => !slots.includes(k));
  updateSettings({ tacStrip: count <= slots.length ? slots.slice(0, count) : slots.concat(extra.slice(0, count - slots.length)) });
}

/* ==== renderStripSettings ==== 設定「TAC：下の帯」：表示・欄の数・各欄の項目 */
export function renderStripSettings() {
  const el = $('stripSettings');
  if (!el) return;
  const slots = stripSlots();
  const opt = (cur) => Object.entries(STRIP_ITEMS).map(([k, [l, d]]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(l)}（${esc(d)}）</option>`).join('');
  el.innerHTML = `<div class="row wrap"><label><input type="checkbox" id="stripOn" ${state.settings.tacStripOn !== false ? 'checked' : ''}/> 下の帯を出す</label>
      <label>欄の数 <select id="stripCount">${Array.from({ length: STRIP_MAX - STRIP_MIN + 1 }, (_, j) => STRIP_MIN + j).map((n) => `<option${n === slots.length ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
    ${slots.map((k, i) => `<div class="row"><label class="grow">欄 ${i + 1} <select data-strip-slot="${i}">${opt(k)}</select></label></div>`).join('')}`;
}

/* ==== slotDown / slotUp ==== 長押しで一覧、短いタップはストップウォッチだけ動かす。マウスはクリックで一覧 */
function slotDown(e) {
  const b = e.target.closest('[data-slot]');
  if (!b) return;
  const i = Number(b.dataset.slot);
  press = { i, key: b.dataset.key, mouse: e.pointerType === 'mouse', timer: setTimeout(() => { press = null; openPicker(i); }, LONG_PRESS_MS) };
}

function slotUp() {
  if (!press) return;
  clearTimeout(press.timer);
  const { i, key, mouse } = press;
  press = null;
  if (key === 'stopwatch') { tapStopwatch(); renderStrip(); } else if (mouse) openPicker(i);
}

/* ==== bindStrip ==== 帯・一覧・設定の結線 */
export function bindStrip() {
  const el = $('tacStrip');
  el.addEventListener('pointerdown', slotDown);
  el.addEventListener('pointerup', slotUp);
  el.addEventListener('pointercancel', () => { if (press) clearTimeout(press.timer); press = null; });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); const b = e.target.closest('[data-slot]'); if (b) openPicker(Number(b.dataset.slot)); });
  $('stripPicker').addEventListener('click', (e) => {
    const k = e.target.closest('[data-pick]')?.dataset.pick;
    if (k && picking !== null) setSlot(picking, k);
    if (k || e.target.closest('[data-pick-close]')) { picking = null; $('stripPicker').classList.add('hidden'); }
  });
  $('stripSettings')?.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'stripOn') updateSettings({ tacStripOn: t.checked });
    if (t.id === 'stripCount') setSlotCount(t.value);
    if (t.dataset.stripSlot !== undefined) setSlot(Number(t.dataset.stripSlot), t.value);
    renderStripSettings();
  });
}
