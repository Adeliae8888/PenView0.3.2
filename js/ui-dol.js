/* ==== ui-dol.js ==== TAC の A-DOL（旧 DOL LIST、2026-11-29 ユーザー依頼「DOL の一覧を常に出す」）
 * TAC のときは画面の左上に動的オブジェクト（DOL）の一覧を常に出す：側の色・名前・状態・ブルズからの B/E（磁方位/距離）
 * B/E はこの一覧でそのまま直せる（変えたら位置が動く）。見出しのタップでたたむ（設定 tacDolListOpen）。名前のタップでその DOL を選ぶ */
import { state, updateSettings, currentVariation } from './state.js';
import { esc } from './map-render.js';
import { objects, findObject, updateObject, OBJ_STATUS } from './objects.js';
import { bearingTrue, distanceNm, toMagnetic, formatBearing } from './geo.js';
import { sideColor } from './obj-render.js';
import { mvFieldsHtml, applyMvFields, beCommit } from './ui-motion.js';

const STATUS_SHORT = { ACTIVE: 'ACT', ASLEEP: 'SLP', DOWN: 'DWN', DESTROYED: 'DES' };
let onPick = () => {};
let editing = false;   // B/E を直している間（欄にフォーカス）は作り直さない

export function dolListOn() { return state.settings.mode === 'TAC'; }
function listOpen() { return state.settings.tacDolListOpen !== false; }

/* ==== dolBe ==== ブルズからの磁方位（3桁）・距離（整数 nm） */
function dolBe(o) {
  const b = state.settings.bullseye;
  return { brg: formatBearing(toMagnetic(bearingTrue(b, o), currentVariation().value)), dist: Math.round(distanceNm(b, o)) };
}

/* ==== dolRowHtml ==== 1行：色の印・名前・状態（選んで変える）・B/E の欄（方位/距離） */
function dolRowHtml(o) {
  const st = o.status || '';
  const be = dolBe(o);
  const opts = OBJ_STATUS.map((x) => `<option value="${x}" ${x === st ? 'selected' : ''}>${STATUS_SHORT[x]}</option>`).join('');
  return `<div class="dol-row st-${esc(st.toLowerCase())}" data-dol="${esc(o.id)}"><button type="button" class="dol-pick"><i style="background:${esc(sideColor(o.side))}"></i><b>${esc(o.name)}</b></button>
    <select class="dol-st" data-dst aria-label="${esc(o.name)} 状態">${opts}</select>
    <span class="dol-be"><input type="number" min="0" max="359" inputmode="numeric" data-dbe="brg" data-kp-next="[data-dbe=dist]" value="${esc(be.brg)}" aria-label="${esc(o.name)} B/E 方位" />/<input type="number" min="0" max="999" inputmode="numeric" data-dbe="dist" value="${be.dist}" aria-label="${esc(o.name)} B/E 距離" /></span>${mvFieldsHtml(o)}</div>`;
}

/* ==== renderDolList ==== 一覧を作り直す（TAC 以外では隠す。B/E を直している間は作り直さない） */
export function renderDolList() {
  const el = document.getElementById('dolList');
  if (!el) return;
  el.classList.toggle('hidden', !dolListOn());
  if (!dolListOn() || editing || (document.activeElement?.tagName === 'INPUT' && el.contains(document.activeElement))) return;
  const list = objects('dynamic');
  const open = listOpen();
  const head = `<button type="button" class="dol-head" data-dol-toggle aria-expanded="${open}">A-DOL <small>B/E ${esc(state.settings.bullseye.name)}</small> ${open ? '▴' : '▾'}</button>`;
  const rows = open ? (list.map(dolRowHtml).join('') || '<div class="dol-empty">なし</div>') : '';
  el.innerHTML = head + (open ? `<div class="dol-rows">${rows}</div>` : '');
}

function dolClick(e) {
  if (e.target.closest('[data-dol-toggle]')) { updateSettings({ tacDolListOpen: !listOpen() }); renderDolList(); return; }
  if (!e.target.closest('.dol-pick')) return;
  const o = findObject(e.target.closest('[data-dol]').dataset.dol);
  if (o) onPick(o);
}

/* ==== dolChange ==== 状態を選んだら変える。B/E を確定したら、その位置へ（動く DOL はその時刻の位置として DR し直す）。HDG・SPD で方向・速度 */
function dolChange(e) {
  const row = e.target.closest('[data-dol]');
  if (row && e.target.hasAttribute('data-dst')) { updateObject(row.dataset.dol, { status: e.target.value }); return; }   // DOWN・DESTROYED から ACTIVE などへも戻せる
  if (!row) return;
  const o = findObject(row.dataset.dol);
  if (!o) return;
  editing = true;
  try {
    if (e.target.dataset.mvf) applyMvFields(row, o.id, o.type);   // 方向・速度（①）
    else if (e.target.dataset.dbe) beCommit(e.target, row, o.id, '[data-dbe="brg"]', '[data-dbe="dist"]');   // 位置（②）
  } finally { editing = false; }
}

/* ==== bindDolList ==== pick(o)：名前をタップしたとき（main.js が地点カーソルを出す） */
export function bindDolList(pick) {
  onPick = pick;
  const el = document.getElementById('dolList');
  if (!el) return;
  el.addEventListener('click', dolClick);
  el.addEventListener('change', dolChange);
  el.addEventListener('focusout', () => setTimeout(renderDolList, 0));
}
