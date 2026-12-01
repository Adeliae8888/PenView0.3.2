/* ==== ui-playback.js ==== REC の再生（PLAYBACK、2026-11-30 ユーザー決定）
 * 再生中：上に「PLAYBACK」の帯と画面の縁取り、下に再生バー（再生／一時停止・速度・タイムライン〔イベントの印、種類ごとの色、タップでその時刻へ〕）
 * その時刻の自機・航跡・DOL・Hook を見せ、MEZ・下の帯も再生の時刻で計算（clock.now が state.playbackMs を返す）。GPS は止め、今の DOL・ルートは書き換えない
 * イベント一覧：表示／非表示、種類で絞る（DOL 入力＝入力した値と時刻）、タップでその時刻へ、メモの追加、時刻・内容の修正、削除 */
import { state, emit } from './state.js';
import { esc } from './map-render.js';
import { formatClock, parseClock } from './clock.js';
import { setObjectOverride } from './objects.js';
import { setHookOverride } from './hooks.js';
import { startGps, stopGps, isGpsOn, stopSim } from './gps.js';
import { recording, recSpan, ownAt, objectsAt, hookAt, trailUntil, addEvent, editEvent, removeEvent, saveRec, EVENT_TYPES } from './rec.js';

export const PB_SPEEDS = [1, 4, 16, 60];
const TICK_MS = 250;
let pb = null;   // { rec, a, b, t, playing, speed, timer, wasGps, liveOwn, filter, listOpen, editId }
let requestDraw = () => {};
const $ = (id) => document.getElementById(id);

export function playbackRec() { return pb?.rec || null; }

/* ==== startPlayback ==== 記録を再生モードで開く（記録中は開かない） */
export function startPlayback(rec) {
  if (recording()) { showPbNote('記録中は再生できません（REC を止めてから）'); return false; }
  if (pb) exitPlayback();
  const [a, b] = recSpan(rec);
  pb = { rec, a, b, t: a, playing: false, speed: 1, timer: null, wasGps: isGpsOn(), liveOwn: { ...state.own }, filter: 'all', listOpen: false, editId: null };
  stopGps();
  stopSim();
  document.body.classList.add('playback');
  ['pbBanner', 'pbBar', 'pbFrame'].forEach((id) => $(id)?.classList.remove('hidden'));
  seek(a);
  renderEvents();
  return true;
}

/* ==== exitPlayback ==== 再生を終えて今に戻す（GPS を受信していたら再開） */
export function exitPlayback() {
  if (!pb) return;
  clearInterval(pb.timer);
  const { liveOwn, wasGps } = pb;
  pb = null;
  state.playbackMs = null;
  setObjectOverride(null);
  setHookOverride(undefined);
  Object.assign(state.own, liveOwn);
  document.body.classList.remove('playback');
  ['pbBanner', 'pbBar', 'pbFrame', 'pbEvents'].forEach((id) => $(id)?.classList.add('hidden'));
  emit('own', state.own);
  if (wasGps) startGps();
  requestDraw();
}

/* ==== seek ==== t（ms）へ。自機・オブジェクト・Hook をその時刻に */
export function seek(t) {
  if (!pb) return;
  pb.t = Math.max(pb.a, Math.min(pb.b, t));
  state.playbackMs = pb.t;
  const own = ownAt(pb.rec, pb.t);
  if (own) Object.assign(state.own, own);
  setObjectOverride(objectsAt(pb.rec, pb.t));
  setHookOverride(hookAt(pb.rec, pb.t));
  emit('own', state.own);
  renderBar();
  requestDraw();
}

/* ==== setPlaying ==== 再生／一時停止（終わりまで来たら止まる） */
function setPlaying(on) {
  clearInterval(pb.timer);
  pb.playing = on;
  if (on) {
    if (pb.t >= pb.b) seek(pb.a);
    pb.timer = setInterval(() => { seek(pb.t + TICK_MS * pb.speed); if (pb.t >= pb.b) setPlaying(false); }, TICK_MS);
  }
  renderBar();
}

/* ==== renderBar ==== 上の帯（PLAYBACK・名前・時刻・速度）と再生バー */
function renderBar() {
  if (!pb) return;
  $('pbBanner').innerHTML = `<b>PLAYBACK</b> ${esc(pb.rec.name)} <span class="mono">${esc(formatClock(pb.t))}</span> ×${pb.speed}${pb.playing ? '' : ' ‖'}`;
  $('pbPlay').textContent = pb.playing ? '‖' : '▶';
  document.querySelectorAll('#pbBar [data-pb-speed]').forEach((b) => b.classList.toggle('active', Number(b.dataset.pbSpeed) === pb.speed));
  $('pbTime').textContent = `${formatClock(pb.t)} / ${formatClock(pb.b)}`;
  $('pbCursor').style.left = `${pct(pb.t)}%`;
  $('pbEventsBtn').classList.toggle('active', pb.listOpen);
}
const pct = (t) => ((t - pb.a) / (pb.b - pb.a || 1)) * 100;

/* ==== renderMarks ==== タイムラインのイベントの印（種類ごとの色。タップでその時刻へ） */
function renderMarks() {
  $('pbMarks').innerHTML = pb.rec.events.map((e) => `<button type="button" class="pb-mark" data-pb-ev="${esc(e.id)}" style="left:${pct(e.t).toFixed(2)}%;--c:${EVENT_TYPES[e.type]?.color || '#fff'}" title="${esc(`${formatClock(e.t)} ${e.text}`)}" aria-label="${esc(`${EVENT_TYPES[e.type]?.label} ${e.text}`)}"></button>`).join('');
}

/* ==== trailSvg ==== 再生中：その時刻までの自機の航跡 */
export function trailSvg(view) {
  if (!pb) return '';
  const pts = trailUntil(pb.rec, pb.t).map((p) => view.geoToScreen(p.lat, p.lon));
  if (pts.length < 2) return '';
  return `<path class="pb-trail" d="M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}"/>`;
}

function showPbNote(text) {
  const el = $('pbNote');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

const FILTERS = [['all', '全部'], ['dol', 'DOL 入力'], ['mez', 'MEZ'], ['hook', 'HOOK'], ['stpt', 'STPT'], ['mark', 'MARK'], ['note', 'メモ']];
const hhmmss = (t) => formatClock(t).replace(/[ZL]$/, '').replace(/:/g, '');

/* ==== evRowHtml ==== イベント一覧の1行（修正中は時刻・内容の欄） */
function evRowHtml(e) {
  const ty = EVENT_TYPES[e.type] || EVENT_TYPES.note;
  const now = e.t <= pb.t && (pb.rec.events.find((x) => x.t > e.t)?.t ?? Infinity) > pb.t ? ' cur' : '';
  if (pb.editId === e.id) {
    return `<div class="pb-ev edit" data-ev="${esc(e.id)}"><input type="number" class="num6" inputmode="numeric" data-ev-t value="${esc(hhmmss(e.t))}" aria-label="時刻 HHMMSS" />
      <input type="text" class="grow" maxlength="120" data-ev-text value="${esc(e.text)}" aria-label="内容" /><button type="button" class="btn sm primary" data-ev-act="save">保存</button><button type="button" class="btn sm" data-ev-act="cancel">取消</button></div>`;
  }
  return `<div class="pb-ev${now}" data-ev="${esc(e.id)}"><button type="button" class="pb-ev-go" data-ev-act="go"><i style="background:${ty.color}"></i><span class="mono">${esc(formatClock(e.t))}</span><b>${esc(ty.label)}</b><span class="pb-ev-text">${esc(e.text)}</span></button>
    <button type="button" class="btn sm" data-ev-act="edit">修正</button><button type="button" class="btn sm danger" data-ev-act="del">×</button></div>`;
}

/* ==== renderEvents ==== イベント一覧（絞り込み・メモの追加）とタイムラインの印 */
function renderEvents() {
  if (!pb) return;
  renderMarks();
  const el = $('pbEvents');
  el.classList.toggle('hidden', !pb.listOpen);
  if (!pb.listOpen) return;
  const list = pb.rec.events.filter((e) => pb.filter === 'all' || e.type === pb.filter);
  const chips = FILTERS.map(([k, l]) => `<button type="button" class="btn sm${pb.filter === k ? ' active' : ''}" data-ev-filter="${k}">${esc(l)}</button>`).join('');
  el.innerHTML = `<div class="pb-ev-head"><b>イベント</b><span class="muted small">${list.length} 件</span><button type="button" class="btn sm" data-ev-act="close">閉じる</button></div>
    <div class="row wrap pb-chips">${chips}</div>
    <div class="row pb-add"><input type="text" class="grow" maxlength="120" id="pbNoteText" placeholder="メモ（今の再生の時刻 ${esc(formatClock(pb.t))} に足す）" /><button type="button" class="btn sm primary" data-ev-act="add">＋ 追加</button></div>
    <div class="pb-ev-list">${list.map(evRowHtml).join('') || '<p class="muted">なし</p>'}</div>`;
}

/* ==== eventsClick ==== 一覧の操作：その時刻へ・修正・削除・追加・絞り込み */
function eventsClick(e) {
  const f = e.target.closest('[data-ev-filter]');
  if (f) { pb.filter = f.dataset.evFilter; renderEvents(); return; }
  const b = e.target.closest('[data-ev-act]');
  if (!b) return;
  const act = b.dataset.evAct;
  const id = b.closest('[data-ev]')?.dataset.ev;
  const ev = id && pb.rec.events.find((x) => x.id === id);
  if (act === 'close') { pb.listOpen = false; renderEvents(); renderBar(); return; }
  if (act === 'go' && ev) { seek(ev.t); renderEvents(); return; }
  if (act === 'edit') pb.editId = id;
  if (act === 'cancel') pb.editId = null;
  if (act === 'del' && ev) { if (b.dataset.armed) { removeEvent(pb.rec, id); saved(); } else { b.dataset.armed = '1'; b.textContent = '消す?'; return; } }
  if (act === 'save' && ev) saveEdit(b.closest('[data-ev]'), ev);
  if (act === 'add') { const v = $('pbNoteText').value.trim(); if (v) { addEvent(pb.rec, 'note', pb.t, v); saved(); } }
  renderEvents();
}

/* ==== saveEdit ==== 修正の保存：時刻（HHMMSS、再生の日付で読む）と内容 */
function saveEdit(row, ev) {
  const t = parseClock(row.querySelector('[data-ev-t]').value, ev.t);
  editEvent(pb.rec, ev.id, { t: Number.isFinite(t) ? t : ev.t, text: row.querySelector('[data-ev-text]').value });
  pb.editId = null;
  saved();
}

/* ==== saved ==== 記録を書き直し、その時刻の状態を出し直す（DOL の入力の時刻を直したときなど） */
function saved() { saveRec(pb.rec); seek(pb.t); }

/* ==== barClick ==== 再生バー：再生／一時停止・速度・イベント一覧・終了・タイムラインのタップ */
function barClick(e) {
  if (!pb) return;
  const mark = e.target.closest('[data-pb-ev]');
  if (mark) { const ev = pb.rec.events.find((x) => x.id === mark.dataset.pbEv); if (ev) seek(ev.t); renderEvents(); return; }
  const tl = e.target.closest('#pbTimeline');
  if (tl) { const r = tl.getBoundingClientRect(); seek(pb.a + ((e.clientX - r.left) / r.width) * (pb.b - pb.a)); renderEvents(); return; }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'pbPlay') setPlaying(!pb.playing);
  if (b.dataset.pbSpeed) { pb.speed = Number(b.dataset.pbSpeed); renderBar(); }
  if (b.id === 'pbEventsBtn') { pb.listOpen = !pb.listOpen; renderEvents(); renderBar(); }
  if (b.id === 'pbExit') exitPlayback();
}

/* ==== bindPlayback ==== 再生バー・イベント一覧の結線 */
export function bindPlayback(opts) {
  requestDraw = opts.requestDraw;
  $('pbBar')?.addEventListener('click', barClick);
  $('pbEvents')?.addEventListener('click', eventsClick);
}
