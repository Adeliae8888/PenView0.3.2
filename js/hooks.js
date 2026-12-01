/* ==== hooks.js ==== TAC 2版目：Hook（自機 → 対象 1本）と 2点 Hook（任意の2点、複数）。計算と保存だけ（描画は hook-render.js、画面は ui-hooks.js）
 * 端点は「参照」で持つ：{kind:'own'} ／ {kind:'obj', id} ／ {kind:'bull'} ／ {kind:'fix', lat, lon, name}。描くたびに今の位置を引くので、どちらが動いても追従する
 * 表示は BR（磁方位/距離）だけ（SPEC §10）。保存：'tacHooks' */
import { load, save } from './store.js';
import { emit } from './state.js';
import { distanceNm, bearingTrue, toMagnetic, formatBearing } from './geo.js';

const KEY = 'tacHooks';
export const MAX_HOOK2 = 8;            // 2点 Hook の上限（ラベルが重なって読めなくなるため）
const SHORT_NM = 10;                   // これ未満の距離は小数1桁
export const HOOK2_COLORS = ['#22d3ee', '#a3e635', '#f472b6', '#fb923c', '#c084fc', '#facc15', '#38bdf8', '#f87171'];
const data = { hook: null, pairs: [] };
const uid = () => `hk${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

let hookOverride;   // 再生中（REC）はその時刻の Hook（undefined＝ふだん）
export function setHookOverride(ref) { hookOverride = ref; emit('hooks'); }
export function hookTarget() { return hookOverride !== undefined ? hookOverride : data.hook; }
export function hooks2() { return hookOverride !== undefined ? [] : data.pairs; }

const persist = () => { save(KEY, { hook: data.hook, pairs: data.pairs }); emit('hooks'); };

/* ==== normalizeRef ==== 参照の形をそろえる。読めないものは null */
export function normalizeRef(r) {
  if (!r || typeof r !== 'object') return null;
  if (r.kind === 'own' || r.kind === 'bull') return { kind: r.kind };
  if (r.kind === 'obj' && r.id) return { kind: 'obj', id: String(r.id) };
  if (r.kind === 'fix' && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon))) return { kind: 'fix', lat: Number(r.lat), lon: Number(r.lon), name: String(r.name || '').slice(0, 24) };
  return null;
}

export async function loadHooks() {
  const saved = await load(KEY, null);
  data.hook = normalizeRef(saved?.hook);
  data.pairs = (Array.isArray(saved?.pairs) ? saved.pairs : [])
    .map((p) => ({ id: p.id || uid(), a: normalizeRef(p.a), b: normalizeRef(p.b), color: p.color || HOOK2_COLORS[0] }))
    .filter((p) => p.a && p.b).slice(0, MAX_HOOK2);
  emit('hooks');
}

/* ==== setHook ==== Hook の対象（自機は対象にしない）。前の Hook は置き換え */
export function setHook(ref) {
  const r = normalizeRef(ref);
  if (!r || r.kind === 'own') return false;
  data.hook = r;
  persist();
  return true;
}

export function clearHook() { data.hook = null; persist(); }

/* ==== addHook2 ==== 2点 Hook を足す。同じ点どうし・上限超えは足さない。色は空いている順 */
export function addHook2(a, b) {
  const ra = normalizeRef(a);
  const rb = normalizeRef(b);
  if (!ra || !rb || data.pairs.length >= MAX_HOOK2 || sameRef(ra, rb)) return null;
  const used = new Set(data.pairs.map((p) => p.color));
  const pair = { id: uid(), a: ra, b: rb, color: HOOK2_COLORS.find((c) => !used.has(c)) || HOOK2_COLORS[0] };
  data.pairs.push(pair);
  persist();
  return pair;
}

export function removeHook2(id) {
  const i = data.pairs.findIndex((p) => p.id === id);
  if (i >= 0) { data.pairs.splice(i, 1); persist(); }
}

export function clearAllHooks() { data.hook = null; data.pairs = []; persist(); }

export function sameRef(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'obj') return a.id === b.id;
  if (a.kind === 'fix') return Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7;
  return true;
}

/* ==== resolveRef ==== 参照 → 今の位置と名前 { lat, lon, name, hidden }。位置が無い（自機なし・消えたオブジェクト）なら null
 * ctx：{ own, bullseye, findObject }。DESTROYED のオブジェクトは hidden（線を隠し数値は ---） */
export function resolveRef(ref, ctx) {
  if (!ref) return null;
  if (ref.kind === 'own') return Number.isFinite(ctx.own?.lat) ? { lat: ctx.own.lat, lon: ctx.own.lon, name: 'OWN' } : null;
  if (ref.kind === 'bull') return ctx.bullseye ? { lat: ctx.bullseye.lat, lon: ctx.bullseye.lon, name: ctx.bullseye.name || 'BULL' } : null;
  if (ref.kind === 'fix') return { lat: ref.lat, lon: ref.lon, name: ref.name || 'PT' };
  const o = ctx.findObject(ref.id);
  if (!o) return null;
  return { lat: o.lat, lon: o.lon, name: o.name, hidden: o.status === 'DESTROYED' };
}

/* ==== measureBr ==== a→b の磁方位・距離 nm */
export function measureBr(a, b, variation) {
  return { brg: toMagnetic(bearingTrue(a, b), variation), nm: distanceNm(a, b) };
}

/* ==== formatBr ==== "045/32"。10nm 未満は小数1桁（045/7.4）。無ければ "---/--" */
export function formatBr(m) {
  if (!m || !Number.isFinite(m.nm) || !Number.isFinite(m.brg)) return '---/--';
  return `${formatBearing(m.brg)}/${m.nm < SHORT_NM ? m.nm.toFixed(1) : Math.round(m.nm)}`;
}

/* ==== hookReading ==== Hook の読み：{ target, br（文字）, m } または null（Hook なし）。対象が見えない・自機なしは br '---/--' */
export function hookReading(ctx, variation) {
  if (!data.hook) return null;
  const t = resolveRef(data.hook, ctx);
  const own = resolveRef({ kind: 'own' }, ctx);
  const m = t && own && !t.hidden ? measureBr(own, t, variation) : null;
  return { target: t, name: t?.name || '---', br: formatBr(m), m };
}

/* ==== dropDeadHooks ==== 消えたオブジェクトを指す Hook・2点 Hook を外す。外したら true */
export function dropDeadHooks(findObject) {
  const dead = (r) => r?.kind === 'obj' && !findObject(r.id);
  let changed = false;
  if (dead(data.hook)) { data.hook = null; changed = true; }
  const keep = data.pairs.filter((p) => !dead(p.a) && !dead(p.b));
  if (keep.length !== data.pairs.length) { data.pairs = keep; changed = true; }
  if (changed) persist();
  return changed;
}

/* ==== refOfHit ==== 地図で選んだもの（地点カーソル・吸い付き）→ 参照 */
export function refOfHit(hit) {
  if (!hit) return null;
  if (hit.objId) return { kind: 'obj', id: hit.objId };
  if (hit.ref) return normalizeRef(hit.ref);
  return normalizeRef({ kind: 'fix', lat: hit.lat, lon: hit.lon, name: hit.name || '' });
}
