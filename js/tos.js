/* ==== tos.js ==== TOS に合わせるための要求 GS（2026-11-27 ユーザー決定）
 * 要求 GS ＝ 残りの距離 ÷ TOS までの残り時間（途中は一定の GS と仮定）。NEXT＝今の位置 → アクティブな STPT、DEST＝今の位置 → 目的地（最後の STPT）のルート沿い
 * TOS が無い・過ぎた・距離が分からないときは NaN。
 * 色（2026-11-29 ユーザー決定）：今の GS のままの到着と TOS のずれで ±10 秒以内＝緑、30 秒未満＝白、30 秒以上早い＝黄、30 秒以上遅い＝赤 */
import { distanceNm } from './geo.js';
import { parseClock } from './clock.js';

export const TOS_GS_TOL_KT = 5;        // 今の GS との差がこれ以内なら色を付けない
export const TOS_ON_SEC = 10;          // ずれがこれ以内なら緑
export const TOS_OFF_SEC = 30;         // ずれがこれ以上なら黄（早い）・赤（遅い）
const MAX_REQ_GS_KT = 2000;            // これを超える要求 GS は表示しない（TOS 直前の割り算の暴れ）

/* ==== requiredGs ==== 距離 nm と TOS（ms）から要求 GS kt */
export function requiredGs(distNm, tosMs, t) {
  if (!Number.isFinite(distNm) || !Number.isFinite(tosMs) || tosMs <= t) return NaN;
  const gs = distNm / ((tosMs - t) / 3600000);
  return gs <= MAX_REQ_GS_KT ? gs : NaN;
}

/* ==== gsLevel ==== 要求 GS と今の GS：'fast'（もっと速く＝赤）／'slow'（もっと遅く＝黄）／''（ほぼ同じ・不明） */
export function gsLevel(req, cur) {
  if (!Number.isFinite(req) || !Number.isFinite(cur) || cur <= 0) return '';
  if (req > cur + TOS_GS_TOL_KT) return 'fast';
  if (req < cur - TOS_GS_TOL_KT) return 'slow';
  return '';
}

/* ==== tosLevel ==== TOS とのずれ（秒、正＝遅れ）の色：'on'（緑）／''（白）／'early'（黄）／'late'（赤）。不明なら '' */
export function tosLevel(delta) {
  if (!Number.isFinite(delta)) return '';
  const a = Math.abs(delta);
  if (a <= TOS_ON_SEC) return 'on';
  if (a < TOS_OFF_SEC) return '';
  return delta > 0 ? 'late' : 'early';
}

/* ==== tosError ==== 今の GS のまま飛んだときの到着と TOS のずれ（秒、正＝遅れ）。GS か距離が分からなければ NaN */
export function tosError(distNm, gs, tosMs, t) {
  if (!Number.isFinite(distNm) || !Number.isFinite(tosMs) || !(gs > 0)) return NaN;
  return distNm / gs * 3600 - (tosMs - t) / 1000;
}

/* ==== legDist ==== 区間（→ toIndex）の距離：計画の区間があればそれ（手順の旋回を含む）、無ければ直線 */
function legDist(route, plan, toIndex) {
  const leg = plan?.legs?.find((l) => l.toIndex === toIndex);
  if (leg && Number.isFinite(leg.dist)) return leg.dist;
  let prev = toIndex - 1;
  while (prev >= 0 && route.points[prev].skipped) prev -= 1;
  return prev >= 0 ? distanceNm(route.points[prev], route.points[toIndex]) : 0;
}

/* ==== distAlong ==== 今の位置 → アクティブな STPT → … → idx のルート沿いの距離。idx がアクティブより前（通過済み）なら NaN */
export function distAlong(route, plan, own, idx) {
  const a = route.activeIdx;
  if (idx < a || !Number.isFinite(own?.lat)) return NaN;
  let d = distanceNm(own, route.points[a]);
  for (let i = a + 1; i <= idx; i += 1) if (!route.points[i].skipped) d += legDist(route, plan, i);
  return d;
}

/* ==== distFromDep ==== 出発点 → idx のルート沿いの距離（離陸前のログ用） */
export function distFromDep(route, plan, idx) {
  let d = 0;
  for (let i = 1; i <= idx; i += 1) if (!route.points[i].skipped) d += legDist(route, plan, i);
  return d;
}

/* ==== tosTarget ==== 1つの STPT の { name, tos（ms）, req（要求 GS）, delta（ずれ秒）, level }。TOS が無ければ null */
function tosTarget(route, plan, own, idx, t) {
  const p = route.points[idx];
  if (!p?.tos) return null;
  const tos = parseClock(p.tos, t);
  const dist = distAlong(route, plan, own, idx);
  const delta = tosError(dist, own?.gs, tos, t);
  return { name: p.name, tos, req: requiredGs(dist, tos, t), delta, level: tosLevel(delta) };
}

/* ==== tosInfo ==== データパネル・帯用：{ tosNext, tosDest }（どちらも TOS が無ければ null） */
export function tosInfo(nav, own, t) {
  const { route, plan } = nav;
  if (!route || route.points.length < 2) return { tosNext: null, tosDest: null };
  return { tosNext: tosTarget(route, plan, own, route.activeIdx, t), tosDest: tosTarget(route, plan, own, route.points.length - 1, t) };
}

/* ==== logReqGs ==== ログの行（→ idx）の要求 GS：飛行中は今の位置から、離陸前は計画離陸時刻と出発点から */
export function logReqGs(route, plan, own, idx, t, baseMs) {
  const p = route.points[idx];
  if (!p?.tos) return { tos: null, req: NaN };
  const airborne = !!route.flight?.takeoffAt && Number.isFinite(own?.lat);
  if (airborne) { const tos = parseClock(p.tos, t); return { tos, req: requiredGs(distAlong(route, plan, own, idx), tos, t) }; }
  if (!baseMs) return { tos: parseClock(p.tos, t), req: NaN };
  const tos = parseClock(p.tos, baseMs);
  return { tos, req: requiredGs(distFromDep(route, plan, idx), tos, baseMs) };
}
