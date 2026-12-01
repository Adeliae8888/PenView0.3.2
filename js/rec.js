/* ==== rec.js ==== REC（記録と再生、2026-11-30 ユーザー決定）：記録の形・保存・再生の計算・GPX。画面は ui-rec.js・ui-playback.js
 * 記録：{ id, name, startedAt, endedAt, auto, samples:[[t, lat, lon, alt, gs, trk]]（1秒ごと）, events:[{id, t, type, text, data}], objects0（開始時の DOL・SOL） }
 * イベント：dol（DOL の入力：data.obj＝入力後の状態、data.removed）・mark・mez（進入／離脱）・hook・stpt（通過、TOS ERR）・note（手で足したメモ）
 * 保存：一覧 'recIndex'、本体 'rec:<id>' */
import { load, save, del, saveLater } from './store.js';
import { drPos } from './motion.js';

export const EVENT_TYPES = {
  dol: { label: 'DOL', color: '#f97316' }, mark: { label: 'MARK', color: '#e879f9' }, mez: { label: 'MEZ', color: '#ef4444' },
  hook: { label: 'HOOK', color: '#facc15' }, stpt: { label: 'STPT', color: '#a78bfa' }, note: { label: 'メモ', color: '#22d3ee' },
};
export const SAMPLE_MS = 1000;
const INDEX_KEY = 'recIndex';
const SAVE_DELAY_MS = 5000;
const ACTIVE_KEY = 'recActive';
const RESUME_MAX_MS = 10 * 60000;   // 閉じてからこれ以内に開き直せば続きから記録
const recKey = (id) => `rec:${id}`;
const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const clone = (x) => JSON.parse(JSON.stringify(x));
const r5 = (v) => (Number.isFinite(v) ? Math.round(v * 1e5) / 1e5 : null);
const r0 = (v) => (Number.isFinite(v) ? Math.round(v) : null);

let cur = null;      // 記録中
let lastSample = 0;

export function recording() { return cur; }

/* ==== newRec ==== 記録の形を作る（objects は開始時のオブジェクト） */
export function newRec(t, { auto = false, objects = [], name = '' } = {}) {
  const d = new Date(t);
  const def = `REC ${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
  return { id: uid('rc'), name: name || def, startedAt: t, endedAt: null, auto, samples: [], events: [], objects0: clone(objects) };
}

/* ==== startRec / stopRec ==== 記録の開始・停止（停止で保存して一覧に入れる） */
export function startRec(t, opts) {
  if (cur) return cur;
  cur = newRec(t, opts);
  lastSample = 0;
  persistCur();
  return cur;
}

export async function stopRec(t) {
  if (!cur) return null;
  const r = cur;
  r.endedAt = t;
  cur = null;
  await saveRec(r);
  await save(ACTIVE_KEY, null);
  return r;
}

/* ==== persistCur ==== 記録中の本体と一覧を書き、再読込で続きから記録できるよう 'recActive' に id を残す */
function persistCur() {
  if (!cur) return;
  saveRec(cur);
  save(ACTIVE_KEY, cur.id);
}

/* ==== resumeRec ==== 起動時：記録中に閉じた（再読込した）なら、最後の点から RESUME_MAX_MS 以内なら続きから記録する */
export async function resumeRec(t) {
  const id = await load(ACTIVE_KEY, null);
  if (!id || cur) return null;
  const r = await loadRec(id);
  const last = r?.samples.at(-1)?.[0] ?? r?.startedAt;
  if (!r || r.endedAt || t - last > RESUME_MAX_MS) { save(ACTIVE_KEY, null); if (r && !r.endedAt) { r.endedAt = last; await saveRec(r); } return null; }
  cur = r;
  lastSample = last;
  return cur;
}

/* ==== recSample ==== 自機の1点（前の点から SAMPLE_MS 以上たったときだけ） */
export function recSample(own, t) {
  if (!cur || !Number.isFinite(own?.lat) || t - lastSample < SAMPLE_MS) return false;
  lastSample = t;
  cur.samples.push([t, r5(own.lat), r5(own.lon), r0(own.alt), r0(own.gs), r0(own.trk)]);
  saveLater(recKey(cur.id), () => cur, SAVE_DELAY_MS);
  return true;
}

/* ==== addEvent ==== イベントを足す（記録中の rec、または再生中に編集する rec）。時刻順に入れる */
export function addEvent(rec, type, t, text, data = null) {
  if (!rec) return null;
  const e = { id: uid('ev'), t, type: EVENT_TYPES[type] ? type : 'note', text: String(text || '').slice(0, 120), data };
  const i = rec.events.findIndex((x) => x.t > t);
  rec.events.splice(i < 0 ? rec.events.length : i, 0, e);
  if (rec === cur) saveLater(recKey(rec.id), () => rec, SAVE_DELAY_MS);
  return e;
}

/* ==== editEvent / removeEvent ==== イベントの時刻・内容を直す／消す（並びも直す） */
export function editEvent(rec, id, patch) {
  const e = rec.events.find((x) => x.id === id);
  if (!e) return null;
  if (Number.isFinite(patch.t)) e.t = patch.t;
  if (patch.text !== undefined) e.text = String(patch.text).slice(0, 120);
  rec.events.sort((a, b) => a.t - b.t);
  return e;
}
export function removeEvent(rec, id) { rec.events = rec.events.filter((x) => x.id !== id); }

/* ==== 保存・一覧 ==== */
function summary(r) {
  return { id: r.id, name: r.name, startedAt: r.startedAt, endedAt: r.endedAt ?? r.samples.at(-1)?.[0] ?? r.startedAt, samples: r.samples.length, events: r.events.length, bytes: JSON.stringify(r).length };
}
export async function listRecs() { return load(INDEX_KEY, []); }
export async function loadRec(id) { return load(recKey(id), null); }
export async function saveRec(r) {
  await save(recKey(r.id), r);
  const idx = (await listRecs()).filter((x) => x.id !== r.id);
  idx.push(summary(r));
  idx.sort((a, b) => b.startedAt - a.startedAt);
  await save(INDEX_KEY, idx);
}
export async function deleteRec(id) {
  await del(recKey(id));
  await save(INDEX_KEY, (await listRecs()).filter((x) => x.id !== id));
}
export async function renameRec(id, name) {
  const r = await loadRec(id);
  if (!r) return;
  r.name = String(name || '').trim().slice(0, 40) || r.name;
  await saveRec(r);
}

/* ==== importRec ==== 書き出した JSON を読む（id は新しく）。形が違えば null */
export function parseRecJson(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const r = o?.type === 'penview-rec' ? o.rec : o;
  if (!r || !Array.isArray(r.samples) || !Array.isArray(r.events) || !Number.isFinite(r.startedAt)) return null;
  return { ...r, id: uid('rc'), objects0: Array.isArray(r.objects0) ? r.objects0 : [] };
}
export function recJson(r) { return JSON.stringify({ type: 'penview-rec', version: 1, rec: r }); }

/* ==== recSpan ==== 再生の範囲 [始め, 終わり] ms */
export function recSpan(r) {
  const a = Math.min(r.startedAt, r.samples[0]?.[0] ?? r.startedAt, r.events[0]?.t ?? r.startedAt);
  const b = Math.max(r.endedAt ?? 0, r.samples.at(-1)?.[0] ?? 0, r.events.at(-1)?.t ?? 0, a + 1000);
  return [a, b];
}

/* ==== ownAt ==== t の自機（前後の点の間は直線で補う）。点が無ければ null */
export function ownAt(r, t) {
  const s = r.samples;
  if (!s.length) return null;
  let lo = 0; let hi = s.length - 1;
  if (t <= s[0][0]) return sampleOwn(s[0]);
  if (t >= s[hi][0]) return sampleOwn(s[hi]);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m][0] <= t) lo = m; else hi = m; }
  const a = s[lo]; const b = s[hi];
  const k = (t - a[0]) / (b[0] - a[0] || 1);
  const mix = (i) => (a[i] === null || b[i] === null ? a[i] : a[i] + (b[i] - a[i]) * k);
  return { ...sampleOwn(a), lat: mix(1), lon: mix(2), alt: mix(3), gs: mix(4), time: t };
}
function sampleOwn(x) { return { lat: x[1], lon: x[2], alt: x[3], gs: x[4], trk: x[5], time: x[0], source: 'playback' }; }

/* ==== trailUntil ==== t までの航跡の点 [{lat, lon}] */
export function trailUntil(r, t) { return r.samples.filter((x) => x[0] <= t).map((x) => ({ lat: x[1], lon: x[2] })); }

/* ==== objectsAt ==== t のオブジェクト：開始時から dol・mark のイベントを順に当て、動く DOL は t の DR 位置 */
export function objectsAt(r, t) {
  const m = new Map((r.objects0 || []).map((o) => [o.id, clone(o)]));
  r.events.forEach((e) => {
    if (e.t > t || (e.type !== 'dol' && e.type !== 'mark') || !e.data) return;
    if (e.data.removed) m.delete(e.data.id); else if (e.data.obj) m.set(e.data.obj.id, clone(e.data.obj));
  });
  return [...m.values()].map((o) => ({ ...o, ...drPos(o, t) }));
}

/* ==== hookAt ==== t の Hook の参照（最後の hook イベント）。無ければ null */
export function hookAt(r, t) {
  let ref = null;
  r.events.forEach((e) => { if (e.type === 'hook' && e.t <= t) ref = e.data?.ref || null; });
  return ref;
}

/* ==== toGpx ==== 自機の航跡（trk）とイベントの地点（wpt、その時刻の自機の位置） */
export function toGpx(r) {
  const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const iso = (t) => new Date(t).toISOString();
  const wpts = r.events.map((e) => { const p = ownAt(r, e.t); return p ? `<wpt lat="${p.lat}" lon="${p.lon}"><time>${iso(e.t)}</time><name>${x(`${EVENT_TYPES[e.type]?.label || e.type} ${e.text}`)}</name><type>${x(e.type)}</type></wpt>` : ''; }).join('\n');
  const pts = r.samples.map((s) => `<trkpt lat="${s[1]}" lon="${s[2]}">${s[3] !== null ? `<ele>${(s[3] * 0.3048).toFixed(1)}</ele>` : ''}<time>${iso(s[0])}</time></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="PenView" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${x(r.name)}</name><time>${iso(r.startedAt)}</time></metadata>\n${wpts}\n<trk><name>${x(r.name)}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`;
}
