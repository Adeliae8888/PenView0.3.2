/* ==== print-render.js ==== 印刷用 PDF の1ページを描く（0.3.0）
 * 重ね順：白 → 陸地 → 背景地図（PDF の画像。メルカトルどうしなので行列でそのまま）→ 空域・NAV データ・ルート・飛行場等・書き込み → 枠（目盛り・題名・縮尺・出典）
 * 地図の記号・文字は画面と同じ描画関数を「印刷用の視点」（用紙の mm → 0.25mm＝1px）で呼んで SVG にし、画像にして重ねる */
import { geoToPageMm, pageMmToGeo, MARGIN_MM, tickStepMin, OVERLAP_MM } from './print-layout.js';
import { pageToGeo } from './chart-geo.js';
import { buildGeoLayer, applyGeoVisibility, drawOverlay } from './map-render.js';

export const PX_MM = 0.25;                 // 印刷の記号・文字の 1px＝0.25mm（画面の約 1px と同じ見た目）
const JPEG_Q = 0.92;
const SVG_NS = 'http://www.w3.org/2000/svg';
const PRINT_CSS = `:root{--bg:#ffffff;--text:#111111;background:none;}
#geo .land{fill:#f3f0e6;stroke:#b8b19a;}
#overlay text{fill:#111;stroke:#fff;stroke-width:3px;paint-order:stroke;}
.anno-text,.anno-mark{stroke:#fff;stroke-width:3px;paint-order:stroke;font-family:system-ui,sans-serif;font-weight:700;}`;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/* ==== printView ==== 印刷用の視点：緯度経度 → 用紙の px（PX_MM 単位、左上が 0）。地図の描画関数が使う分だけ */
export function printView(L, pg) {
  const kmPx = 1e6 / L.den / PX_MM;     // 地上 1km が紙の何 px
  return {
    width: L.paperW / PX_MM, height: L.paperH / PX_MM, scale: kmPx, rot: 0, insetTop: 0,
    geoToScreen: (lat, lon) => { const m = geoToPageMm(L, pg, lat, lon); return { x: m.x / PX_MM, y: m.y / PX_MM }; },
    screenToGeo: (x, y) => pageMmToGeo(L, pg, x * PX_MM, y * PX_MM),
    screenAngle: (lat, lon, brg) => brg,            // 北が上の正角図法：画面の向き＝真方位
  };
}

/* ==== printProj ==== 地図の世界座標の代わり：用紙の mm（y は上向きにするため負） */
function printProj(L, pg) {
  return {
    forward: (lat, lon) => { const m = geoToPageMm(L, pg, lat, lon); return { x: m.x, y: -m.y }; },
    inverse: (x, y) => pageMmToGeo(L, pg, x, -y),
    convergence: () => 0,
  };
}

/* ==== geoSvg ==== 陸地・空域（地図の #geo と同じ作り方）。part＝'land' か 'airspace' */
function geoSvg(L, pg, data, settings, part, hideOpenAip) {
  const g = document.createElementNS(SVG_NS, 'g');
  buildGeoLayer(g, printProj(L, pg), data);
  applyGeoVisibility(g, settings, hideOpenAip);
  g.querySelector('.charts-layer')?.remove();
  if (part === 'land') [...g.children].forEach((c) => { if (!c.classList.contains('land')) c.remove(); });
  else g.querySelector('.land')?.remove();
  return `<g id="geo" transform="scale(${1 / PX_MM} ${-1 / PX_MM})">${g.innerHTML}</g>`;
}

/* ==== mapLayersSvg ==== 地図の上の記号（地図と同じ関数）＋書き込み。src：{ state, nav, variation, win, navGeo(proj), navSvg(view), procSvg(view), annoSvg(view), hideOpenAip } */
function mapLayersSvg(L, pg, src) {
  const view = printView(L, pg);
  const s = src.state.settings;
  const st = { ...src.state, settings: { ...s, layers: { ...s.layers, grid: false } }, own: {}, selection: null, directArm: null };
  const sink = {};
  drawOverlay(sink, view, st, src.variation, src.nav, { navSvg: src.navSvg(view, st) + (s.layers.procedures ? src.procSvg(view) : ''), hideObstacles: src.hideObstacles });
  const navg = src.navGeo ? `<g id="navgeo" transform="scale(${1 / PX_MM} ${-1 / PX_MM})">${src.navGeo(printProj(L, pg))}</g>` : '';
  return `${geoSvg(L, pg, src.state.data, s, 'airspace', src.hideOpenAip)}${navg}<g id="overlay">${sink.innerHTML}</g>${s.layers.draw ? src.annoSvg(view) : ''}`;
}

/* ==== svgDoc ==== 用紙全体の SVG（地図の範囲で切る）。css＝アプリの CSS＋印刷用の上書き */
function svgDoc(L, css, body, clip = true) {
  const W = L.paperW / PX_MM;
  const H = L.paperH / PX_MM;
  const r = { x: MARGIN_MM.left / PX_MM, y: MARGIN_MM.top / PX_MM, w: L.mapW / PX_MM, h: L.mapH / PX_MM };
  return `<svg xmlns="${SVG_NS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><style><![CDATA[${css}\n${PRINT_CSS}]]></style>`
    + `<defs><clipPath id="mapclip"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/></clipPath></defs>`
    + `<g${clip ? ' clip-path="url(#mapclip)"' : ''}>${body}</g></svg>`;
}

/* ==== rasterize ==== SVG の文字列を画像にして canvas に描く（用紙全体） */
async function rasterize(g, svg, L) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    g.drawImage(img, 0, 0, L.paperW, L.paperH);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ==== drawCharts ==== 背景地図のタイル：画像の px → ページの pt → 緯度経度 → 用紙の mm（どちらもメルカトルなので3隅の行列で正確） */
function drawCharts(g, L, pg, list, dpmm) {
  list.forEach(({ c, m, bitmaps }) => {
    g.globalAlpha = c.opacity ?? 1;
    c.tiles.forEach((t, n) => {
      const bmp = bitmaps[n];
      if (!bmp) return;
      const at = (u, v) => { const q = pageToGeo(m, c.crop.x + u / c.s, c.crop.y + v / c.s); return geoToPageMm(L, pg, q.lat, q.lon); };
      const p0 = at(t.u0, t.v0);
      const pu = at(t.u0 + t.tw, t.v0);
      const pv = at(t.u0, t.v0 + t.th);
      g.setTransform(dpmm * (pu.x - p0.x) / t.tw, dpmm * (pu.y - p0.y) / t.tw, dpmm * (pv.x - p0.x) / t.th, dpmm * (pv.y - p0.y) / t.th, dpmm * p0.x, dpmm * p0.y);
      g.drawImage(bmp, 0, 0);
    });
  });
  g.globalAlpha = 1;
  g.setTransform(dpmm, 0, 0, dpmm, 0, 0);
}

/* ==== renderPrintPage ==== 1ページ → { jpeg, px, py }。info：{ title, date, credit, version } */
export async function renderPrintPage(L, pg, src, charts, info, dpi) {
  const dpmm = dpi / 25.4;
  const cv = document.createElement('canvas');
  cv.width = Math.round(L.paperW * dpmm);
  cv.height = Math.round(L.paperH * dpmm);
  const g = cv.getContext('2d');
  g.setTransform(dpmm, 0, 0, dpmm, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, L.paperW, L.paperH);
  if (src.state.settings.layers.land) await rasterize(g, svgDoc(L, src.css, geoSvg(L, pg, src.state.data, src.state.settings, 'land')), L);
  g.save();
  g.beginPath();
  g.rect(MARGIN_MM.left, MARGIN_MM.top, L.mapW, L.mapH);
  g.clip();
  drawCharts(g, L, pg, charts, dpmm);
  g.restore();
  await rasterize(g, svgDoc(L, src.css, mapLayersSvg(L, pg, src)), L);
  await rasterize(g, svgDoc(L, '', frameSvg(L, pg, info), false), L);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', JPEG_Q));
  const out = { jpeg: new Uint8Array(await blob.arrayBuffer()), px: cv.width, py: cv.height };
  cv.width = 1; cv.height = 1;
  return out;
}

/* ==== tickLabel ==== 36°15′ ／ 140°31.5′ */
function tickLabel(v, w) {
  const a = Math.abs(v) + 1e-9;
  const d = Math.floor(a);
  const m = (a - d) * 60;
  return `${String(d).padStart(w, '0')}°${Number.isInteger(Math.round(m * 10) / 10) ? Math.round(m) : m.toFixed(1)}′`;
}

/* ==== ticksSvg ==== 地図の枠の外側の緯度経度の目盛り（px 単位） */
function ticksSvg(L, pg) {
  const step = tickStepMin(L) / 60;
  const nw = pageMmToGeo(L, pg, MARGIN_MM.left, MARGIN_MM.top);
  const se = pageMmToGeo(L, pg, MARGIN_MM.left + L.mapW, MARGIN_MM.top + L.mapH);
  const P = (v) => (v / PX_MM).toFixed(1);
  const top = MARGIN_MM.top; const bot = MARGIN_MM.top + L.mapH; const lft = MARGIN_MM.left; const rgt = MARGIN_MM.left + L.mapW;
  let out = '';
  for (let lon = Math.ceil(nw.lon / step) * step; lon <= se.lon; lon += step) {
    const x = geoToPageMm(L, pg, (nw.lat + se.lat) / 2, lon).x;
    out += `<path d="M${P(x)} ${P(top - 2)}V${P(top)}M${P(x)} ${P(bot)}V${P(bot + 2)}" stroke="#000" stroke-width="1.2"/>`
      + `<text x="${P(x)}" y="${P(top - 2.4)}" text-anchor="middle" class="tk">${tickLabel(lon, 3)}</text><text x="${P(x)}" y="${P(bot + 5.2)}" text-anchor="middle" class="tk">${tickLabel(lon, 3)}</text>`;
  }
  for (let lat = Math.ceil(se.lat / step) * step; lat <= nw.lat; lat += step) {
    const y = geoToPageMm(L, pg, lat, (nw.lon + se.lon) / 2).y;
    out += `<path d="M${P(lft - 2)} ${P(y)}H${P(lft)}M${P(rgt)} ${P(y)}H${P(rgt + 2)}" stroke="#000" stroke-width="1.2"/>`
      + `<text x="${P(lft - 2.4)}" y="${P(y + 1)}" text-anchor="end" class="tk">${tickLabel(lat, 2)}</text><text x="${P(rgt + 2.4)}" y="${P(y + 1)}" class="tk">${tickLabel(lat, 2)}</text>`;
  }
  return out;
}

/* ==== scaleBarSvg ==== 縮尺の表示とスケールバー（km と nm） */
function scaleBarSvg(L) {
  const mmPerKm = 1e6 / L.den;
  const nice = (mm) => [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].reduce((b, v) => (v * mm <= 70 ? v : b), 0.1);
  const km = nice(mmPerKm);
  const nm = nice(mmPerKm * 1.852);
  const P = (v) => (v / PX_MM).toFixed(1);
  const x0 = MARGIN_MM.left;
  const y0 = MARGIN_MM.top + L.mapH + 8;
  const bar = (y, len, label) => `<path d="M${P(x0)} ${P(y)}h${P(len)}M${P(x0)} ${P(y - 1)}v${P(2)}M${P(x0 + len)} ${P(y - 1)}v${P(2)}" stroke="#000" stroke-width="2"/><text x="${P(x0 + len + 2)}" y="${P(y + 1)}" class="sm">${label}</text>`;
  return `${bar(y0, km * mmPerKm, `${km} km`)}${bar(y0 + 4.5, nm * mmPerKm * 1.852, `${nm} nm`)}`;
}

/* ==== frameSvg ==== 枠：地図の範囲の線・目盛り・題名・ページ・縮尺・出典 */
function frameSvg(L, pg, info) {
  const P = (v) => (v / PX_MM).toFixed(1);
  const total = L.pages.length;
  const style = '<style>text{font-family:system-ui,"Hiragino Sans","Noto Sans JP",sans-serif;fill:#000;} .tk{font-size:11px;} .sm{font-size:10px;} .tt{font-size:20px;font-weight:700;} .md{font-size:12px;}</style>';
  const head = `<text x="${P(MARGIN_MM.left)}" y="${P(6.8)}" class="tt">${esc(info.title || 'PenView')}</text>`
    + `<text x="${P(L.paperW - MARGIN_MM.right)}" y="${P(6.8)}" text-anchor="end" class="md">${total > 1 ? `${pg.n} / ${total}（${pg.row} 行・${pg.col} 列）` : ''}</text>`
    + `<text x="${P(MARGIN_MM.left)}" y="${P(10.2)}" class="sm">縮尺 1:${L.den.toLocaleString()}　${L.paper} ${L.landscape ? '横' : '縦'}${total > 1 ? `　のりしろ ${OVERLAP_MM / 10}cm` : ''}　印刷は「実際のサイズ（拡大縮小なし）」で</text>`;
  const foot = `<text x="${P(L.paperW - MARGIN_MM.right)}" y="${P(MARGIN_MM.top + L.mapH + 8.5)}" text-anchor="end" class="sm">${esc(info.credit || '')}</text>`
    + `<text x="${P(L.paperW - MARGIN_MM.right)}" y="${P(MARGIN_MM.top + L.mapH + 12.5)}" text-anchor="end" class="sm">作成 ${esc(info.date)}　PenView ${esc(info.version || '')}　航法の参考用（公式の航空図の代わりにはならない）</text>`;
  const neat = `<rect x="${P(MARGIN_MM.left)}" y="${P(MARGIN_MM.top)}" width="${P(L.mapW)}" height="${P(L.mapH)}" fill="none" stroke="#000" stroke-width="1.5"/>`;
  return `${style}${neat}${ticksSvg(L, pg)}${scaleBarSvg(L)}${head}${foot}`;
}
