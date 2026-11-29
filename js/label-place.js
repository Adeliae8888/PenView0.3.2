/* ==== label-place.js ==== 線の読み（Hook・2点 Hook・ルーラー）の置き場所：互いに重ならないように選ぶ（2026-11-29 ユーザー依頼）
 * 描くたびに beginLabels() で空にし、placeLabel が線に沿った候補（中点 → 前後、上側 → 下側、近く → 遠く）から
 * 置いた読み・線の端点と重ならない最初の所を選ぶ。どこも重なるなら重なりが一番小さい所 */

const ALONG = [0.5, 0.36, 0.64, 0.22, 0.78];   // 線のどこに置くか（a→b の割合）
const OFFSETS_PX = [16, 38];                   // 線から法線方向へのずれ
const GAP_PX = 3;                              // 読みどうしのすき間
const END_R_PX = 8;                            // 端点の円を避ける半径

let placed = [];   // {x0,y0,x1,y1}

export function beginLabels() { placed = []; }

/* ==== reserveEnds ==== 線の端点（円）を、ほかの読みが避ける所として先に入れる */
export function reserveEnds(...pts) {
  pts.forEach((p) => { if (p) placed.push({ x0: p.x - END_R_PX, y0: p.y - END_R_PX, x1: p.x + END_R_PX, y1: p.y + END_R_PX }); });
}

function overlap(r) {
  let s = 0;
  for (const q of placed) {
    const w = Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0) + GAP_PX;
    const h = Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0) + GAP_PX;
    if (w > 0 && h > 0) s += w * h;
  }
  return s;
}

/* ==== labelCandidates ==== 候補の中心点（上側を先に） */
export function labelCandidates(pa, pb) {
  const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
  let nx = -(pb.y - pa.y) / len;
  let ny = (pb.x - pa.x) / len;
  if (ny > 0) { nx = -nx; ny = -ny; }   // 上側へ
  const out = [];
  for (const off of OFFSETS_PX) for (const t of ALONG) for (const side of [1, -1]) {
    out.push({ x: pa.x + (pb.x - pa.x) * t + nx * off * side, y: pa.y + (pb.y - pa.y) * t + ny * off * side });
  }
  return out;
}

/* ==== placeLabel ==== 幅 w・高さ h の読みの中心 {x,y} を選んで、置いた所として覚える */
export function placeLabel(pa, pb, w, h) {
  let best = null;
  for (const c of labelCandidates(pa, pb)) {
    const r = { x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 };
    const s = overlap(r);
    if (!best || s < best.s) best = { c, r, s };
    if (s === 0) break;
  }
  placed.push(best.r);
  return best.c;
}
