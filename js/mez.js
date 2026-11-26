/* ==== mez.js ==== MEZ 警報（TAC 1版目）：自機が ACTIVE の動的オブジェクトの赤い円の内側にいる間、入った時刻を覚える（出たら消す）
 * 計算だけ。画面の帯は ui-objects.js renderMezBar */
import { distanceNm } from './geo.js';

const entered = new Map();   // id → 入った時刻 ms

/* ==== mezThreats ==== 警報の対象：動的・ACTIVE・赤い円あり。半径は赤い円のうち一番大きいもの */
export function mezThreats(list) {
  return list.filter((o) => o.kind === 'dynamic' && o.status === 'ACTIVE')
    .map((o) => ({ o, r: Math.max(0, ...o.rings.filter((g) => g.color === 'red').map((g) => g.r)) }))
    .filter((x) => x.r > 0);
}

/* ==== mezUpdate ==== 今の自機位置で判定し、警報中の行 [{id, name, desc, since}]（入った順）を返す。memo はテスト用に差し替え可 */
export function mezUpdate(own, list, t, memo = entered) {
  const inside = new Set();
  if (own && Number.isFinite(own.lat) && Number.isFinite(own.lon)) {
    mezThreats(list).forEach(({ o, r }) => { if (distanceNm(own, o) <= r) inside.add(o.id); });
  }
  [...memo.keys()].forEach((id) => { if (!inside.has(id)) memo.delete(id); });
  inside.forEach((id) => { if (!memo.has(id)) memo.set(id, t); });
  return [...memo.entries()].sort((a, b) => a[1] - b[1]).map(([id, since]) => {
    const o = list.find((x) => x.id === id);
    return { id, name: o.name, desc: o.desc, since };
  });
}

/* ==== mezIds ==== 今警報中の id（円を強調する） */
export function mezIds(memo = entered) { return new Set(memo.keys()); }

/* ==== formatElapsed ==== 秒 → 「MM:SS」（1時間以上は「H:MM:SS」） */
export function formatElapsed(sec) {
  const s = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

/* ==== mezRows ==== 今警報中の行（判定し直さない。下の帯の表示用） */
export function mezRows(list, memo = entered) {
  return [...memo.entries()].sort((a, b) => a[1] - b[1]).map(([id, since]) => ({ id, name: list.find((x) => x.id === id)?.name || '', since }));
}
