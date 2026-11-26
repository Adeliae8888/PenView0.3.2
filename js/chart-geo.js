/* ==== chart-geo.js ==== 背景地図（PDF）の位置合わせの計算（0.2.9）。DOM・pdf.js に依存しない
 * 地図の形：北が上のメルカトル図法（国土地理院の地図を PDF にしたもの）。ページの座標（pt、y 下向き）と緯度経度の関係
 *   x = ax + bx × 経度（ラジアン）、y = ay + by × メルカトル（ln tan(45°+φ/2)）
 * ① 目盛り（「140°31′」「36°20′」の文字）が2本以上ずつ → 縦横別々に当てはめ（自動）
 * ② 目盛りが無い → 基準点：1点なら縮尺（「縮尺: 1 / 25,000」）から、2点以上なら縮尺も当てはめる（正角） */

const RAD = Math.PI / 180;
const R_EARTH_M = 6378137;
const PT_PER_M = 72 / 0.0254;          // 紙の 1m は 2834.6pt
const TICK_RE = /^(\d{1,3})\s*°\s*(\d{1,2}(?:\.\d+)?)\s*[′']\s*(?:([0-9.]+)\s*[″"])?$/;
const SAME_PT = 3;                     // 同じ行・同じ列とみなす差（pt）

export const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const invMerc = (m) => (2 * Math.atan(Math.exp(m)) - Math.PI / 2) / RAD;

/* ==== parseTick ==== 「140°31′」→ 140.5167（度）。合わなければ null */
export function parseTick(s) {
  const m = String(s).trim().match(TICK_RE);
  return m ? Number(m[1]) + Number(m[2]) / 60 + (Number(m[3]) || 0) / 3600 : null;
}

/* ==== tickLabels ==== 文字（{s, cx, cy}：中心）→ 目盛り。同じ高さに並ぶもの＝経度（x を使う）、同じ左右位置に縦に並ぶもの＝緯度（y を使う） */
export function tickLabels(items) {
  const t = items.map((i) => ({ ...i, v: parseTick(i.s) })).filter((i) => i.v !== null);
  const rowOf = (a) => t.filter((b) => Math.abs(b.cy - a.cy) < SAME_PT);
  const colOf = (a) => t.filter((b) => Math.abs(b.cx - a.cx) < SAME_PT);
  const row = t.map(rowOf).sort((a, b) => b.length - a.length)[0] || [];
  const col = t.map(colOf).sort((a, b) => b.length - a.length)[0] || [];
  const uniq = (arr) => [...new Map(arr.map((i) => [i.v, i])).values()];
  return { lon: uniq(row).map((i) => ({ p: i.cx, v: i.v })), lat: uniq(col).map((i) => ({ p: i.cy, v: i.v })) };
}

/* ==== lineFit ==== 最小二乗の直線 p = a + b·q → {a, b, rms} */
function lineFit(pts) {
  const n = pts.length;
  const mq = pts.reduce((s, p) => s + p.q, 0) / n;
  const mp = pts.reduce((s, p) => s + p.p, 0) / n;
  const sqq = pts.reduce((s, p) => s + (p.q - mq) ** 2, 0);
  const b = sqq > 0 ? pts.reduce((s, p) => s + (p.q - mq) * (p.p - mp), 0) / sqq : 0;
  const a = mp - b * mq;
  return { a, b, rms: Math.sqrt(pts.reduce((s, p) => s + (p.p - (a + b * p.q)) ** 2, 0) / n) };
}

/* ==== fitTicks ==== 目盛り（経度2本以上・緯度2本以上）→ モデル。足りなければ null。rmsPt＝当てはめのずれ（pt） */
export function fitTicks(ticks) {
  if (ticks.lon.length < 2 || ticks.lat.length < 2) return null;
  const fx = lineFit(ticks.lon.map((t) => ({ p: t.p, q: t.v * RAD })));
  const fy = lineFit(ticks.lat.map((t) => ({ p: t.p, q: merc(t.v) })));
  if (!(fx.b > 0) || !(fy.b < 0)) return null;     // 東が右・北が上でなければ使わない
  return { ax: fx.a, bx: fx.b, ay: fy.a, by: fy.b, how: 'ticks', rmsPt: Math.max(fx.rms, fy.rms) };
}

/* ==== nominalScale ==== 縮尺 1/den の地図の、緯度 lat での pt/ラジアン（経度方向） */
export function nominalScale(den, lat) {
  return (R_EARTH_M * Math.cos(lat * RAD) / den) * PT_PER_M;
}

/* ==== fitRefs ==== 基準点（{x, y, lat, lon}：ページの pt と緯度経度）→ モデル。1点は縮尺から、2点以上は縮尺も当てはめる（正角：bx = −by） */
export function fitRefs(refs, den) {
  if (!refs.length) return null;
  const L = refs.map((r) => r.lon * RAD);
  const M = refs.map((r) => merc(r.lat));
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const [xm, ym, lm, mm] = [mean(refs.map((r) => r.x)), mean(refs.map((r) => r.y)), mean(L), mean(M)];
  let k;
  if (refs.length >= 2) {
    const num = refs.reduce((s, r, i) => s + (r.x - xm) * (L[i] - lm) - (r.y - ym) * (M[i] - mm), 0);
    const den2 = refs.reduce((s, r, i) => s + (L[i] - lm) ** 2 + (M[i] - mm) ** 2, 0);
    k = den2 > 0 ? num / den2 : 0;
  }
  if (!(k > 0)) {
    if (!(den > 0)) return null;
    k = nominalScale(den, refs[0].lat);   // 基準点の緯度で縮尺どおり（メルカトル：x＝K·λ、その緯度の縮尺 K/(R cosφ)＝1/den）
  }
  return { ax: xm - k * lm, bx: k, ay: ym + k * mm, by: -k, how: refs.length >= 2 ? 'refs' : 'ref1' };
}

/* ==== pageToGeo ==== ページの pt → 緯度経度 */
export function pageToGeo(m, x, y) {
  return { lat: invMerc((y - m.ay) / m.by), lon: (x - m.ax) / m.bx / RAD };
}

/* ==== geoToPage ==== 緯度経度 → ページの pt */
export function geoToPage(m, lat, lon) {
  return { x: m.ax + m.bx * lon * RAD, y: m.ay + m.by * merc(lat) };
}

/* ==== refErrors ==== 基準点ごとのずれ（m、地上の距離）。2点以上で意味がある */
export function refErrors(m, refs, distanceNm) {
  return refs.map((r) => {
    const g = pageToGeo(m, r.x, r.y);
    return Math.round(distanceNm(g, r) * 1852);
  });
}

/* ==== imageAffine ==== 画像の一部（タイル：左上 u0,v0・幅 tw・高さ th、px）→ 世界座標（地図の投影 km）の行列 [a b c d e f]。タイルの3隅を通す
 * 画像1枚を1つの行列で貼ると、メルカトル → ランベルトの違いで端が 8m ずれる → 画像を 10×10 程度のタイルに分けて貼る
 * crop：画像がページのどこか {x, y}（pt）、s：px/pt */
export function imageAffine(m, crop, s, tile, proj) {
  const { u0, v0, tw, th } = tile;
  const at = (u, v) => { const g = pageToGeo(m, crop.x + u / s, crop.y + v / s); return proj.forward(g.lat, g.lon); };
  const p0 = at(u0, v0);
  const pu = at(u0 + tw, v0);
  const pv = at(u0, v0 + th);
  return [(pu.x - p0.x) / tw, (pu.y - p0.y) / tw, (pv.x - p0.x) / th, (pv.y - p0.y) / th, p0.x, p0.y];
}

/* ==== chartCorners ==== 画像の4隅と中心の緯度経度（地図へ移動・一覧の表示） */
export function chartCorners(m, crop, s, w, h) {
  const g = (u, v) => pageToGeo(m, crop.x + u / s, crop.y + v / s);
  return { nw: g(0, 0), ne: g(w, 0), sw: g(0, h), se: g(w, h), center: g(w / 2, h / 2) };
}

/* ==== scaleDenominator ==== 「縮尺: 1 / 25,000」→ 25000 */
export function scaleDenominator(text) {
  const m = String(text).match(/縮尺\s*[:：]?\s*1\s*[/／:：]\s*([\d,，]+)/) || String(text).match(/\b1\s*:\s*([\d,]{4,})\b/);
  return m ? Number(m[1].replace(/[,，]/g, '')) : null;
}
