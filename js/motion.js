/* ==== motion.js ==== DOL の移動（推測航法 DR、2026-11-29 ユーザー決定）。計算だけ（保存は objects.js）
 * 動く DOL は base＝{lat, lon, t}（最後に分かった位置と時刻）と mv＝{crs（真方位）, spd kt} を持ち、今の位置＝base から crs へ spd×経過時間
 * ① 方向・速度を入れる → 今の DR 位置から、その方向・速度で進む
 * ② 位置を入れる → その時刻の位置として base に。方向・速度も一緒ならそれ、無ければ前の base からの方位と 距離÷経過時間 で補う
 *   補わない：前の base から MIN_FIX_GAP_SEC 未満、または種類の上限速度を超える（入力の間違いとみなす）→ 前の方向・速度のまま
 * 動くのは航空機（上限 1500kt）と艦船（40kt）だけ。地上（SAM・地上部隊・地点・目標・MARK）は動かさない。DOWN・DESTROYED は止まる */
import { destination, bearingTrue, distanceNm } from './geo.js';

export const MOVE_MAX_KT = { aircraft: 1500, ship: 40 };
export const MIN_FIX_GAP_SEC = 10;
const STOPPED = ['DOWN', 'DESTROYED'];

/* ==== canMove ==== 動ける種類の DOL か */
export function canMove(o) { return o?.kind === 'dynamic' && !!MOVE_MAX_KT[o.type]; }

/* ==== isMoving ==== 今、DR で進めているか（速度 > 0・止まる状態でない） */
export function isMoving(o) { return canMove(o) && !STOPPED.includes(o.status) && o.mv?.spd > 0 && !!o.base; }

/* ==== drPos ==== t（ms）での DR 位置 {lat, lon}。動いていなければ今の位置 */
export function drPos(o, t) {
  if (!isMoving(o)) return { lat: o.lat, lon: o.lon };
  const dt = Math.max(0, t - o.base.t) / 3600000;
  return destination(o.base, o.mv.crs, o.mv.spd * dt);
}

/* ==== validSpeed ==== 種類の上限以内の速度か（0 は可） */
export function validSpeed(o, spd) { return Number.isFinite(spd) && spd >= 0 && spd <= (MOVE_MAX_KT[o.type] || 0); }

/* ==== deriveMv ==== 前の base → 新しい位置（t）から方向・速度。補えなければ null */
export function deriveMv(o, pos, t) {
  const b = o.base;
  if (!b || !Number.isFinite(b.t)) return null;
  const sec = (t - b.t) / 1000;
  if (sec < MIN_FIX_GAP_SEC) return null;
  const d = distanceNm(b, pos);
  const spd = d / (sec / 3600);
  if (!validSpeed(o, spd)) return null;
  return { crs: d > 0 ? bearingTrue(b, pos) : (o.mv?.crs ?? 0), spd };
}

/* ==== motionPatch ==== 直す前 old と直した後 x（patch を当てたもの）から、base・mv と今の位置を決める。
 * posChanged＝位置を入れた（②）、mvGiven＝方向・速度を入れた（①） */
export function motionPatch(old, x, { posChanged, mvGiven }, t) {
  if (!canMove(x) || STOPPED.includes(x.status)) {
    const p = old && isMoving(old) && !posChanged ? drPos(old, t) : { lat: x.lat, lon: x.lon };
    return { lat: p.lat, lon: p.lon, base: canMove(x) ? { lat: p.lat, lon: p.lon, t } : null, mv: null };
  }
  if (posChanged) {
    const mv = mvGiven ? x.mv : (deriveMv(old || {}, x, t) || old?.mv || null);
    return { lat: x.lat, lon: x.lon, base: { lat: x.lat, lon: x.lon, t }, mv };
  }
  const p = old ? drPos(old, t) : { lat: x.lat, lon: x.lon };
  if (mvGiven) return { lat: p.lat, lon: p.lon, base: { lat: p.lat, lon: p.lon, t }, mv: x.mv };
  return { lat: p.lat, lon: p.lon, base: old?.base || { lat: p.lat, lon: p.lon, t }, mv: old?.mv || null };
}

/* ==== fixAge ==== 最後に分かった位置からの経過秒（動いていなければ NaN） */
export function fixAge(o, t) { return isMoving(o) ? Math.max(0, (t - o.base.t) / 1000) : NaN; }

/* ==== formatAge ==== 経過秒 → "+3:20"（1時間以上 "+1:02:03"）。無ければ空 */
export function formatAge(sec) {
  if (!Number.isFinite(sec)) return '';
  const s = Math.floor(sec);
  const mm = String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0');
  return `+${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`;
}
