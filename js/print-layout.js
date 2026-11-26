/* ==== print-layout.js ==== 印刷用 PDF のページ割り（0.3.0）。DOM に依存しない
 * 投影：北が上のメルカトル。縮尺は枠全体の中心の緯度で正確（全ページ同じ投影なので、のりしろで隣と正しく重なる）
 * 単位：紙の mm（左上が 0、y 下向き）。地図の範囲＝用紙 − 余白。複数ページは隣と OVERLAP_MM 重ねる */
import { merc } from './chart-geo.js';

const RAD = Math.PI / 180;
const R_EARTH_M = 6378137;
export const PAPERS = { A4: { w: 210, h: 297 }, A3: { w: 297, h: 420 } };
export const MARGIN_MM = { top: 16, bottom: 15, left: 13, right: 13 };
export const OVERLAP_MM = 10;          // のりしろ 1cm
export const SCALES = [10000, 25000, 50000, 100000, 200000, 250000, 500000];
export const MAX_PAGES = 12;
const invMerc = (m) => (2 * Math.atan(Math.exp(m)) - Math.PI / 2) / RAD;

/* ==== layoutPages ==== {paper, landscape, den, nx, ny, center} → 用紙・地図の範囲・ページごとの中心と範囲（緯度経度） */
export function layoutPages({ paper = 'A4', landscape = false, den = 25000, nx = 1, ny = 1, center }) {
  const p = PAPERS[paper] || PAPERS.A4;
  const paperW = landscape ? p.h : p.w;
  const paperH = landscape ? p.w : p.h;
  const mapW = paperW - MARGIN_MM.left - MARGIN_MM.right;
  const mapH = paperH - MARGIN_MM.top - MARGIN_MM.bottom;
  const k = (R_EARTH_M * Math.cos(center.lat * RAD) / den) * 1000;   // 紙の mm / ラジアン（メルカトル）
  const lam0 = center.lon * RAD;
  const m0 = merc(center.lat);
  const stepX = mapW - OVERLAP_MM;
  const stepY = mapH - OVERLAP_MM;
  const L = { paper, landscape, den, nx, ny, center, paperW, paperH, mapW, mapH, k, lam0, m0, pages: [] };
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const ox = (i - (nx - 1) / 2) * stepX;   // ページの地図の中心（枠の中心から mm）
      const oy = (j - (ny - 1) / 2) * stepY;
      L.pages.push({ row: j + 1, col: i + 1, n: j * nx + i + 1, ox, oy });
    }
  }
  return L;
}

/* ==== frameMmToGeo ==== 枠の中心からの mm（右・下が正）→ 緯度経度 */
export function frameMmToGeo(L, x, y) {
  return { lat: invMerc(L.m0 - y / L.k), lon: (L.lam0 + x / L.k) / RAD };
}

/* ==== geoToFrameMm ==== 緯度経度 → 枠の中心からの mm */
export function geoToFrameMm(L, lat, lon) {
  return { x: (lon * RAD - L.lam0) * L.k, y: (L.m0 - merc(lat)) * L.k };
}

/* ==== geoToPageMm ==== 緯度経度 → そのページの用紙の mm（左上が 0。地図の範囲は MARGIN の内側） */
export function geoToPageMm(L, pg, lat, lon) {
  const f = geoToFrameMm(L, lat, lon);
  return { x: MARGIN_MM.left + L.mapW / 2 + f.x - pg.ox, y: MARGIN_MM.top + L.mapH / 2 + f.y - pg.oy };
}

/* ==== pageMmToGeo ==== 用紙の mm → 緯度経度 */
export function pageMmToGeo(L, pg, x, y) {
  return frameMmToGeo(L, x - MARGIN_MM.left - L.mapW / 2 + pg.ox, y - MARGIN_MM.top - L.mapH / 2 + pg.oy);
}

/* ==== pageBounds ==== ページの地図の範囲の緯度経度（北西・南東） */
export function pageBounds(L, pg) {
  return { nw: pageMmToGeo(L, pg, MARGIN_MM.left, MARGIN_MM.top), se: pageMmToGeo(L, pg, MARGIN_MM.left + L.mapW, MARGIN_MM.top + L.mapH) };
}

/* ==== frameOutline ==== 全ページを合わせた外枠と、ページごとの枠（緯度経度の四隅）：地図に印刷範囲を出す */
export function frameOutline(L) {
  const corners = (pg) => [[0, 0], [L.mapW, 0], [L.mapW, L.mapH], [0, L.mapH]].map(([x, y]) => frameMmToGeo(L, pg.ox - L.mapW / 2 + x, pg.oy - L.mapH / 2 + y));
  return L.pages.map((pg) => ({ n: pg.n, row: pg.row, col: pg.col, corners: corners(pg) }));
}

/* ==== tickStepMin ==== 目盛りの間隔（分）：縮尺に応じて、紙の上でおよそ 30mm 以上 */
export function tickStepMin(L) {
  const mmPerMin = (L.k * RAD) / 60;   // 経度 1′ の mm
  return [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => s * mmPerMin >= 30) || 60;
}

/* ==== groundPerMm ==== 紙の 1mm が地上で何 m か（中心の緯度で）。スケールバー用 */
export function groundPerMm(L) {
  return L.den / 1000;
}
