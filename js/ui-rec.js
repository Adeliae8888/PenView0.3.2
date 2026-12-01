/* ==== ui-rec.js ==== REC の記録側（2026-11-30）：自機・DOL の入力・Hook・MEZ・STPT 通過を記録、離陸で自動開始、REC ボタン、管理の記録一覧
 * 再生は ui-playback.js。記録の形と保存は rec.js */
import { state, on, updateSettings, currentVariation } from './state.js';
import { esc } from './map-render.js';
import { now, formatClock, parseClock } from './clock.js';
import { formatBe } from './coords.js';
import { toMagnetic, formatBearing } from './geo.js';
import { objects, findObject } from './objects.js';
import { hookTarget } from './hooks.js';
import { recording, startRec, stopRec, recSample, addEvent, resumeRec, listRecs, loadRec, deleteRec, renameRec, saveRec, parseRecJson, recJson, toGpx } from './rec.js';
import { formatElapsed } from './mez.js';

export const AUTO_START_KT = 50;     // これを超えたら離陸とみなして自動で記録（設定 recAuto、既定 ON）
const AUTO_STOP_KT = 30;             // 自動で始めた記録は、これ未満が AUTO_STOP_MS 続いたら止める（着陸）
const AUTO_STOP_MS = 120000;
const STOP_CONFIRM_MS = 3000;        // REC ボタンで止めるときは2回押し（うっかり止めない）
let manualStopped = false;           // 飛行中に手で止めたら、着陸するまで自動で始めない
let slowSince = null;
let stopArmed = 0;
let lastHook = null;
let lastMez = new Set();
let onPlay = () => {};
const $ = (id) => document.getElementById(id);
const playing = () => state.playbackMs != null;

/* ==== beText / mvText ==== 記録の文字（入力した値） */
const beText = (o) => `B/E ${formatBe(o, state.settings.bullseye, currentVariation().value)}`;
const mvText = (mv) => (mv ? `HDG ${formatBearing(toMagnetic(mv.crs, currentVariation().value))} SPD ${Math.round(mv.spd)}` : 'HDG/SPD なし');

/* ==== dolEvent ==== オブジェクトの変更 → イベント { type, text, data }（DOL 入力の一覧に出す値を data.input に） */
export function dolEvent({ op, obj, old, patch = {} }) {
  if (op === 'remove') return { type: obj.type === 'mark' ? 'mark' : 'dol', text: `${obj.name} 削除`, data: { id: obj.id, removed: true } };
  const clone = JSON.parse(JSON.stringify(obj));
  if (op === 'add') return { type: obj.type === 'mark' ? 'mark' : 'dol', text: `${obj.name} 追加 ${beText(obj)}`, data: { id: obj.id, obj: clone, input: { be: beText(obj) } } };
  const parts = [];
  const input = {};
  if ('lat' in patch && (patch.lat !== old.lat || patch.lon !== old.lon)) { input.be = beText(obj); parts.push(input.be); }
  if ('mv' in patch) { input.mv = mvText(obj.mv); parts.push(input.mv); } else if (old.mv && obj.mv && Math.abs(old.mv.spd - obj.mv.spd) > 0.5 && input.be) parts.push(`（補完 ${mvText(obj.mv)}）`);
  if (obj.status && old.status !== obj.status) { input.status = `${old.status || '-'}→${obj.status}`; parts.push(input.status); }
  if (old.name !== obj.name) parts.push(`名前 ${old.name}→${obj.name}`);
  return { type: 'dol', text: `${obj.name} ${parts.join(' ') || '編集'}`, data: { id: obj.id, obj: clone, input } };
}

/* ==== autoRec ==== 離陸で自動開始、自動で始めた記録は着陸で止める */
function autoRec(own, t) {
  const gs = own?.gs;
  if (!Number.isFinite(gs)) return;
  if (gs < AUTO_STOP_KT) manualStopped = false;
  const r = recording();
  if (!r && state.settings.recAuto !== false && gs > AUTO_START_KT && !manualStopped) { startRec(t, { auto: true, objects: objects() }); renderRecUi(); return; }
  if (r?.auto) {
    if (gs >= AUTO_STOP_KT) slowSince = null;
    else if (slowSince === null) slowSince = t;
    else if (t - slowSince >= AUTO_STOP_MS) { slowSince = null; stopRec(t).then(renderRecUi); }
  }
}

/* ==== recMez ==== MEZ の進入・離脱（毎秒、refreshMez の行から） */
export function recMez(rows) {
  const ids = new Set((rows || []).map((r) => r.id));
  const r = recording();
  if (r && !playing()) {
    const t = now();
    ids.forEach((id) => { if (!lastMez.has(id)) addEvent(r, 'mez', t, `MEZ IN ${findObject(id)?.name || ''}`, { id }); });
    lastMez.forEach((id) => { if (!ids.has(id)) addEvent(r, 'mez', t, `MEZ OUT ${findObject(id)?.name || ''}`, { id }); });
  }
  lastMez = ids;
}

function onHooks() {
  const ref = hookTarget();
  const key = JSON.stringify(ref);
  if (key === lastHook) return;
  lastHook = key;
  const r = recording();
  if (!r || playing()) return;
  const name = ref?.kind === 'obj' ? findObject(ref.id)?.name : ref?.name || ref?.kind;
  addEvent(r, 'hook', now(), ref ? `HOOK ${name || ''}` : 'HOOK 解除', { ref });
}

function onStpt({ idx, name, tos, t }) {
  const r = recording();
  if (!r || playing()) return;
  const err = tos ? Math.round((t - parseClock(tos, t)) / 1000) : null;
  const errText = Number.isFinite(err) ? ` TOS ERR ${err > 0 ? '+' : '−'}${formatElapsed(Math.abs(err))}` : '';
  addEvent(r, 'stpt', t, `${idx} ${name} 通過${errText}`, { idx, tosErr: err });
}

/* ==== tapRec ==== REC ボタン：止まっていれば開始、記録中は2回押しで停止 */
async function tapRec() {
  if (playing()) return;
  const t = now();
  if (!recording()) { startRec(t, { auto: false, objects: objects() }); renderRecUi(); return; }
  if (Date.now() - stopArmed > STOP_CONFIRM_MS) { stopArmed = Date.now(); renderRecUi(); setTimeout(renderRecUi, STOP_CONFIRM_MS + 50); return; }
  stopArmed = 0;
  if ((state.own?.gs || 0) > AUTO_START_KT) manualStopped = true;
  await stopRec(t);
  renderRecUi();
  renderRecList();
}

/* ==== renderRecUi ==== REC ボタンと上部の「● REC 経過」 */
export function renderRecUi() {
  const r = recording();
  const btn = $('recBtn');
  if (btn) {
    btn.classList.toggle('rec-on', !!r);
    btn.textContent = r && Date.now() - stopArmed <= STOP_CONFIRM_MS ? 'STOP?' : 'REC';
  }
  const pill = $('recPill');
  if (pill) {
    pill.classList.toggle('hidden', !r || playing());
    if (r) pill.innerHTML = `● <span class="rp-l">REC </span>${formatElapsed((now() - r.startedAt) / 1000)}`;   // スマホでは「REC」を省く（上部バーの幅）
  }
}

/* ==== download ==== ファイルを保存させる */
function download(text, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileName = (r, ext) => `${r.name.replace(/[^\w\-]+/g, '_')}.${ext}`;

/* ==== recRowHtml ==== 管理の記録一覧の1行 */
function recRowHtml(x, active) {
  const dur = formatElapsed(((x.endedAt || x.startedAt) - x.startedAt) / 1000);
  const d = new Date(x.startedAt).toISOString().slice(0, 10);
  return `<tr data-rec="${esc(x.id)}"><td><input type="text" class="w14" maxlength="40" data-rec-name value="${esc(x.name)}" ${active ? 'disabled' : ''} /><div class="muted small">${esc(d)} ${esc(formatClock(x.startedAt))}・${esc(dur)}・イベント ${x.events}・${Math.ceil((x.bytes || 0) / 1024)}KB${active ? '・記録中' : ''}</div></td>
    <td class="nowrap"><button type="button" class="btn sm primary" data-rec-act="play" ${active ? 'disabled' : ''}>再生</button><button type="button" class="btn sm" data-rec-act="gpx">GPX</button><button type="button" class="btn sm" data-rec-act="json">JSON</button><button type="button" class="btn sm danger" data-rec-act="del" ${active ? 'disabled' : ''}>削除</button></td></tr>`;
}

/* ==== renderRecList ==== 管理：自動記録の設定・記録の一覧・使用量 */
export async function renderRecList() {
  const el = $('recList');
  if (!el) return;
  $('recAuto').checked = state.settings.recAuto !== false;
  const list = await listRecs();
  const active = recording()?.id;
  const kb = Math.ceil(list.reduce((s, x) => s + (x.bytes || 0), 0) / 1024);
  el.innerHTML = list.length ? `<table class="pts recs">${list.map((x) => recRowHtml(x, x.id === active)).join('')}</table><p class="muted small">記録 ${list.length} 件・約 ${kb}KB</p>` : '<p class="muted">記録なし</p>';
}

async function recListClick(e) {
  const b = e.target.closest('[data-rec-act]');
  if (!b) return;
  const id = b.closest('[data-rec]').dataset.rec;
  const act = b.dataset.recAct;
  if (act === 'del') {
    if (b.dataset.armed) { await deleteRec(id); renderRecList(); } else { b.dataset.armed = '1'; b.textContent = '削除?'; }
    return;
  }
  const r = recording()?.id === id ? recording() : await loadRec(id);
  if (!r) return;
  if (act === 'gpx') download(toGpx(r), fileName(r, 'gpx'), 'application/gpx+xml');
  if (act === 'json') download(recJson(r), fileName(r, 'json'), 'application/json');
  if (act === 'play') { $('settingsSheet').classList.remove('open'); onPlay(r); }
}

async function recFile(e) {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  const r = parseRecJson(await f.text());
  $('recStatus').textContent = r ? `読み込みました：${r.name}` : 'PenView の REC（JSON）ではありません';
  if (r) { await saveRec(r); renderRecList(); }
}

/* ==== bindRec ==== 記録の結線。play(r)：一覧の「再生」（ui-playback.js） */
export async function bindRec(play) {
  onPlay = play;
  lastHook = JSON.stringify(hookTarget());
  on('own', (own) => { if (playing()) return; const t = now(); autoRec(own, t); recSample(own, t); });
  on('objchange', (c) => { const r = recording(); if (!r || playing()) return; const ev = dolEvent(c); addEvent(r, ev.type, now(), ev.text, ev.data); });
  on('hooks', onHooks);
  on('stptPassed', onStpt);
  $('recBtn')?.addEventListener('click', tapRec);
  $('recList')?.addEventListener('click', recListClick);
  $('recList')?.addEventListener('change', (e) => { if (e.target.dataset.recName !== undefined) renameRec(e.target.closest('[data-rec]').dataset.rec, e.target.value); });
  $('recAuto')?.addEventListener('change', (e) => updateSettings({ recAuto: e.target.checked }));
  $('recFile')?.addEventListener('change', recFile);
  setInterval(renderRecUi, 1000);
  await resumeRec(now());
  renderRecUi();
}
