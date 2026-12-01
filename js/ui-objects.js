/* ==== ui-objects.js ==== TAC オブジェクトの画面（TAC 1版目）：地点カーソルの TAC 用ボタン・編集シート・SOL／DOL のタブ・MEZ の帯
 * UI は使ってみて直す前提（ユーザー 2026-11-22） */
import { state, emit, currentVariation } from './state.js';
import { esc } from './map-render.js';
import { formatLatLon } from './coords.js';
import { bearingTrue, distanceNm, toMagnetic, toTrue, formatBearing } from './geo.js';
import { resolvePoint } from './points.js';
import { now } from './clock.js';
import { objects, findObject, addObject, updateObject, removeObject, markObject, OBJ_KINDS, OBJ_TYPES, OBJ_SIDES, OBJ_STATUS, RING_COLORS, MAX_RINGS } from './objects.js';
import { mezUpdate, formatElapsed } from './mez.js';
import { setHook, clearHook, hookTarget, refOfHit, sameRef } from './hooks.js';
import { activeRoute, saveRoutes } from './route.js';
import { parseClock } from './clock.js';
import { setPointTos as setTos } from './dtos.js';
import { mvFieldsHtml, applyMvFields, beCommit } from './ui-motion.js';
import { canMove, validSpeed, MOVE_MAX_KT } from './motion.js';

const $ = (id) => document.getElementById(id);
const opts = (map, cur) => Object.entries(map).map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
const statusOpts = (cur) => OBJ_STATUS.map((s) => `<option${s === cur ? ' selected' : ''}>${s}</option>`).join('');
const ctx = () => ({ bullseye: state.settings.bullseye, variation: currentVariation().value });
let editing = null;   // 編集シートの対象 { id|null, lat, lon }

/* ==== tacActionsHtml ==== 地点カーソル（TAC）のボタン：オブジェクトなら 編集・削除・静的⇔動的、それ以外は MARK・オブジェクト追加 */
export function tacActionsHtml(sel) {
  const o = sel.objId ? findObject(sel.objId) : null;
  const cur = hookTarget();
  const hooked = cur && sameRef(cur, refOfHit(sel));
  const hook = `<div class="row wrap actions"><button type="button" class="btn ${hooked ? '' : 'primary'} hook-btn" data-act="${hooked ? 'unhook' : 'hook'}">${hooked ? 'HOOK 解除' : 'HOOK'}</button></div>${tosRowHtml(sel)}`;
  if (o) {
    const to = o.kind === 'dynamic' ? '静的（SOL）にする' : '動的（DOL）にする';
    return `${hook}<div class="row wrap actions"><button type="button" class="btn primary" data-act="objedit">編集</button>
      <button type="button" class="btn" data-act="objkind">${to}</button><button type="button" class="btn danger" data-act="objdel">削除</button></div>`;
  }
  return `${hook}<div class="row wrap actions"><button type="button" class="btn primary" data-act="mark">MARK</button>
    <button type="button" class="btn primary" data-act="objnew">オブジェクト追加</button></div>`;
}

/* ==== stptOf ==== 選んだ点がアクティブなルートの STPT ならその点 */
function stptOf(sel) {
  return sel.pointId ? activeRoute()?.points.find((p) => p.id === sel.pointId) || null : null;
}

/* ==== tosRowHtml ==== TAC の地点カーソル：STPT なら TOS の欄（HHMMSS、空で消す） */
function tosRowHtml(sel) {
  const p = stptOf(sel);
  if (!p) return '';
  return `<div class="row wrap"><label>TOS <input id="tosInput" type="number" class="num6" inputmode="numeric" placeholder="HHMMSS" value="${esc(String(p.tos || '').replace(/:/g, ''))}" data-kp-enter="#tosSetBtn" /></label>
    <button type="button" id="tosSetBtn" class="btn primary" data-act="tosset">TOS 設定</button><span class="muted small">空で消す</span></div>`;
}

/* ==== setPointTos ==== TOS を STPT に入れる（読めなければ入れずに false） */
function setPointTos(sel) {
  const p = stptOf(sel);
  const v = String($('tosInput')?.value || '').trim();
  if (!p) return false;
  if (v && parseClock(v) === null) { const s = $('infoStatus'); if (s) s.textContent = 'TOS は HHMMSS（例 083000）'; return false; }
  setTos(activeRoute(), p, v);   // D-TOS 中はオリジナルも合わせる
  saveRoutes();
  emit('route');
  return true;
}

/* ==== tacAction ==== 地点カーソルの TAC 用ボタン。扱ったら true（編集シートを開いたときは 'keep'＝シートを閉じない） */
export function tacAction(act, sel) {
  const o = sel.objId ? findObject(sel.objId) : null;
  if (act === 'hook') { setHook(refOfHit(sel)); return true; }
  if (act === 'unhook') { clearHook(); return true; }
  if (act === 'tosset') return setPointTos(sel) ? true : 'keep';
  if (act === 'mark') { markObject(sel); return true; }
  if (act === 'objnew') { openObjectEditor(null, sel); return 'keep'; }
  if (!o) return false;
  if (act === 'objedit') { openObjectEditor(o.id); return 'keep'; }
  if (act === 'objkind') { updateObject(o.id, { kind: o.kind === 'dynamic' ? 'static' : 'dynamic' }); return true; }
  if (act === 'objdel') { removeObject(o.id); return true; }
  return false;
}

/* ==== ringRows ==== 円の入力（最大3つ。半径 0／空は無し） */
function ringRows(rings) {
  return Array.from({ length: MAX_RINGS }, (_, i) => {
    const g = rings[i] || { r: '', color: ['red', 'yellow', 'blue'][i] };
    return `<label>円${i + 1} <input type="number" class="num3" min="0" max="500" step="0.5" inputmode="decimal" data-ring-r="${i}" value="${esc(g.r)}" /> nm
      <select data-ring-c="${i}">${opts(RING_COLORS, g.color)}</select></label>`;
  }).join('');
}

/* ==== openObjectEditor ==== 編集シート（地点情報のシートを使う）。id＝既存、無ければ geo の位置に新規 */
export function openObjectEditor(id, geo = null, kind = 'dynamic') {
  const o = id ? findObject(id) : { kind, type: 'sam', side: 'hostile', name: '', desc: '', rings: [], status: '' , ...(geo ? { lat: geo.lat, lon: geo.lon } : {}) };
  const f = state.settings.coordFormat;
  const pos = Number.isFinite(o.lat) ? formatLatLon(o.lat, o.lon, f) : '';
  editing = { id: id || null, pos };   // 位置の欄を変えたときだけ「位置を入れた」とする（動く DOL の DR）
  $('dataSheet').classList.remove('open');
  const sheet = $('infoSheet');
  sheet.innerHTML = `<div class="sheet-head"><h2>${id ? 'オブジェクトの編集' : 'オブジェクト追加'}</h2><button type="button" class="btn" data-close-info>閉じる</button></div>
    <div class="row wrap"><label>区分 <select id="oeKind">${opts(OBJ_KINDS, o.kind)}</select></label>
      <label>種類 <select id="oeType">${opts(OBJ_TYPES, o.type)}</select></label><label>陣営 <select id="oeSide">${opts(OBJ_SIDES, o.side)}</select></label></div>
    <div class="row wrap"><label>名前 <input id="oeName" type="text" maxlength="16" value="${esc(o.name)}" /></label>
      <label>説明 <input id="oeDesc" type="text" maxlength="16" placeholder="例 SA-6" value="${esc(o.desc || '')}" /></label>
      <label id="oeStatusWrap">状態 <select id="oeStatus">${statusOpts(o.status || 'ACTIVE')}</select></label></div>
    <div class="row wrap" id="oeMvWrap">${mvFieldsHtml({ ...o, kind: 'dynamic', type: MOVE_MAX_KT[o.type] ? o.type : 'aircraft' })}<span class="muted small">動く DOL（航空機 〜1500kt・艦船 〜40kt）の方向・速度</span></div>
    <div class="row"><label class="grow">位置 <input id="oePos" type="text" data-kp="coord" autocomplete="off" value="${esc(pos)}" placeholder="座標 / MGRS / B/E 045/30 / HUC 270/25" /></label></div>
    <div class="row wrap rings">${ringRows(o.rings || [])}</div>
    <div class="row wrap actions"><button type="button" class="btn primary" data-oe="save">保存</button>${id ? '<button type="button" class="btn danger" data-oe="del">削除</button>' : ''}</div>
    <p id="oeStatusMsg" class="muted"></p>`;
  sheet.classList.add('open');
  syncStatusField();
}

function syncStatusField() {
  $('oeStatusWrap')?.classList.toggle('hidden', $('oeKind')?.value !== 'dynamic');
  $('oeMvWrap')?.classList.toggle('hidden', !canMove({ kind: $('oeKind')?.value, type: $('oeType')?.value }));
}

/* ==== readMv ==== 編集シートの HDG・SPD → mv（動ける種類で SPD が入っていれば）。上限超えは false、無ければ undefined */
function readMv(kind, type) {
  const h = $('infoSheet').querySelector('[data-mvf="hdg"]');
  const sp = $('infoSheet').querySelector('[data-mvf="spd"]');
  if (!canMove({ kind, type }) || !sp || sp.value === '' || sp.value === sp.defaultValue && h.value === h.defaultValue) return undefined;
  if (!validSpeed({ type }, Number(sp.value))) return false;
  return { crs: toTrue(Number(h.value) || 0, currentVariation().value), spd: Number(sp.value) };
}

/* ==== readEditor ==== 編集シートの値 → オブジェクトの項目。位置が読めなければ null */
function readEditor() {
  const p = resolvePoint($('oePos').value, ctx());
  if (!p) { $('oeStatusMsg').textContent = '位置を読み取れません'; return null; }
  const rings = Array.from({ length: MAX_RINGS }, (_, i) => ({ r: Number($('infoSheet').querySelector(`[data-ring-r="${i}"]`).value), color: $('infoSheet').querySelector(`[data-ring-c="${i}"]`).value }));
  const kind = $('oeKind').value;
  const type = $('oeType').value;
  const mv = readMv(kind, type);
  if (mv === false) { $('oeStatusMsg').textContent = `速度の上限を超えています（${OBJ_TYPES[type]} ${MOVE_MAX_KT[type]}kt まで）`; return null; }
  const posIn = !editing.id || $('oePos').value !== editing.pos;
  return {
    kind, type, side: $('oeSide').value, name: $('oeName').value, desc: $('oeDesc').value,
    ...(posIn ? { lat: p.lat, lon: p.lon } : {}), rings, ...(kind === 'dynamic' ? { status: $('oeStatus').value } : {}), ...(mv ? { mv } : {}),
  };
}

/* ==== editorClick ==== 保存・削除 */
function editorClick(e) {
  const act = e.target.closest('[data-oe]')?.dataset.oe;
  if (!act || !editing) return;
  if (act === 'del' && editing.id) removeObject(editing.id);
  if (act === 'save') {
    const v = readEditor();
    if (!v) return;
    if (editing.id) updateObject(editing.id, v); else addObject(v);
  }
  editing = null;
  state.selection = null;
  emit('selection');
}

/* ==== beOf ==== ブルズアイからの磁方位（整数）・距離（整数 nm） */
function beOf(o) {
  const { bullseye } = state.settings;
  return { brg: formatBearing(toMagnetic(bearingTrue(bullseye, o), currentVariation().value)), dist: Math.round(distanceNm(bullseye, o)) };
}

const ringText = (o) => o.rings.map((g) => `${RING_COLORS[g.color]}${g.r}`).join(' ') || '—';
const rowBtns = (o) => `<button type="button" class="btn sm" data-oedit="${esc(o.id)}">編集</button><button type="button" class="btn sm danger" data-odel="${esc(o.id)}">×</button>`;

/* ==== renderDolTab ==== DOL：動的の一覧。名前・状態・B/E 方位/距離を直接直す（変えたら位置が動く） */
export function renderDolTab(el) {
  const rows = objects('dynamic').map((o) => {
    const be = beOf(o);
    return `<tr data-oid="${esc(o.id)}"><td><input type="text" class="w8" maxlength="16" data-of="name" value="${esc(o.name)}" /><div class="muted small">${esc(OBJ_TYPES[o.type])} ${esc(o.desc)}</div></td>
      <td><select data-of="status">${statusOpts(o.status)}</select></td>
      <td class="nowrap">${esc(state.settings.bullseye.name)} <input type="number" class="num3" min="0" max="359" inputmode="numeric" data-of="brg" data-kp-next="[data-of=dist]" value="${be.brg}" /> / <input type="number" class="num3" min="0" max="999" inputmode="numeric" data-of="dist" value="${be.dist}" /></td>
      <td class="nowrap mv-td">${mvFieldsHtml(o)}</td><td class="small">${esc(ringText(o))}</td><td class="nowrap">${rowBtns(o)}</td></tr>`;
  }).join('');
  el.innerHTML = `<div class="row wrap"><button type="button" class="btn primary" data-onew="dynamic">＋ 動的オブジェクト</button><span class="muted small">地図の長押し（PC は右クリック）→ MARK／オブジェクト追加 でも置けます</span></div>
    <table class="pts objs">${rows || '<tr><td class="muted">動的オブジェクトなし</td></tr>'}</table>`;
}

/* ==== renderSolTab ==== SOL：静的の一覧。名前・種類・座標を直す */
export function renderSolTab(el) {
  const f = state.settings.coordFormat;
  const rows = objects('static').map((o) => `<tr data-oid="${esc(o.id)}"><td><input type="text" class="w8" maxlength="16" data-of="name" value="${esc(o.name)}" /></td>
      <td><select data-of="type">${opts(OBJ_TYPES, o.type)}</select></td>
      <td><input type="text" class="w14 mono" data-kp="coord" data-of="pos" value="${esc(formatLatLon(o.lat, o.lon, f))}" autocomplete="off" /></td>
      <td class="small">${esc(ringText(o))}</td><td class="nowrap">${rowBtns(o)}</td></tr>`).join('');
  el.innerHTML = `<div class="row wrap"><button type="button" class="btn primary" data-onew="static">＋ 静的オブジェクト</button><span id="solStatus" class="muted small"></span></div>
    <table class="pts objs">${rows || '<tr><td class="muted">静的オブジェクトなし</td></tr>'}</table>`;
}

/* ==== tabChange ==== 一覧の入力を変えたとき（確定したとき）に直す。直す間は一覧を作り直させない（objTabEditing） */
let tabEditing = false;
export function objTabEditing() { return tabEditing; }
function tabChange(e) {
  tabEditing = true;
  try { applyTabChange(e.target); } finally { tabEditing = false; }
}

function applyTabChange(t) {
  const id = t.closest('[data-oid]')?.dataset.oid;
  const o = id && findObject(id);
  if (!o || !(t.dataset.of || t.dataset.mvf)) return;
  const f = t.dataset.mvf ? 'mv' : t.dataset.of;
  if (f === 'name' || f === 'status' || f === 'type') { updateObject(id, { [f]: t.value }); return; }
  if (f === 'pos') {
    const p = resolvePoint(t.value, ctx());
    if (p) updateObject(id, { lat: p.lat, lon: p.lon }); else { const s = $('solStatus'); if (s) s.textContent = '位置を読み取れません'; }
    return;
  }
  const row = t.closest('tr');
  if (f === 'mv') { applyMvFields(row, id, o.type); return; }
  beCommit(t, row, id, '[data-of="brg"]', '[data-of="dist"]');   // 方位 → 距離 がそろってから位置に
}

function tabClick(e) {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.oedit) openObjectEditor(t.dataset.oedit);
  if (t.dataset.odel) removeObject(t.dataset.odel);
  if (t.dataset.onew) openObjectEditor(null, state.cursor, t.dataset.onew);
}

export function bindObjTab(el) {
  el.addEventListener('change', tabChange);
  el.addEventListener('click', tabClick);
}

/* ==== refreshMez ==== 自機と動的オブジェクトで MEZ を判定し、上部の帯を描く。オブジェクトを表示していないときは警報しない */
export function refreshMez() {
  const on = !!state.settings.layers.objects;
  const t = now();
  const rows = mezUpdate(on ? state.own : null, objects(), t);
  const bar = $('mezBar');
  bar.classList.toggle('hidden', !rows.length);
  bar.innerHTML = rows.map((r) => `<div class="mez-row"><b>MEZ</b> ${esc(r.name)}${r.desc ? ` ${esc(r.desc)}` : ''} <span class="mono">${formatElapsed((t - r.since) / 1000)}</span></div>`).join('');
  return rows;
}

/* ==== bindObjects ==== 編集シートの結線（区分を変えたら状態の欄を出し入れ） */
export function bindObjects() {
  $('infoSheet').addEventListener('click', editorClick);
  $('infoSheet').addEventListener('change', (e) => { if (e.target.id === 'oeKind' || e.target.id === 'oeType') syncStatusField(); });
}
