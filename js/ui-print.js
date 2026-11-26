/* ==== ui-print.js ==== 印刷用 PDF の書き出し（0.3.0）：右の列の「PDF」→ 下の帯で用紙・向き・縮尺・枚数・画質 → 地図の枠（中心の ◎ を指で動かす）→ 書き出し
 * 決定は SPEC.md §8e。複数ページは隣と 1cm 重ねる。200dpi（300dpi も可） */
import { layoutPages, frameOutline, SCALES, MAX_PAGES, PAPERS } from './print-layout.js';
import { renderPrintPage } from './print-render.js';
import { buildPdf } from './pdf-writer.js';
import { charts, chartModel, chartBitmaps, chartsDenominator } from './charts.js';

const $ = (id) => document.getElementById(id);
const HANDLE_PX = 34;
const P = { on: false, paper: 'A4', landscape: false, den: null, nx: 1, ny: 1, dpi: 200, title: '', center: null, drag: false, busy: false };
let ctx = null;   // { view, requestDraw, source() → print-render の src, version }

export function printOn() { return P.on; }
const layout = () => layoutPages({ paper: P.paper, landscape: P.landscape, den: P.den, nx: P.nx, ny: P.ny, center: P.center });

/* ==== printSvg ==== 地図に印刷の範囲：ページごとの枠（番号）と、動かす ◎ */
export function printSvg(view) {
  if (!P.on || !P.center) return '';
  const xy = (p) => { const s = view.geoToScreen(p.lat, p.lon); return `${s.x.toFixed(1)} ${s.y.toFixed(1)}`; };
  const pages = frameOutline(layout()).map((f) => {
    const c = f.corners.map((p) => view.geoToScreen(p.lat, p.lon));
    const mid = { x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 };
    return `<path class="print-page" d="M${f.corners.map(xy).join('L')}Z"/><text class="print-no" x="${mid.x.toFixed(1)}" y="${mid.y.toFixed(1)}" text-anchor="middle">${f.n}</text>`;
  }).join('');
  const h = view.geoToScreen(P.center.lat, P.center.lon);
  return `<g class="print-frame">${pages}<g class="print-handle${P.drag ? ' drag' : ''}" transform="translate(${h.x.toFixed(1)} ${h.y.toFixed(1)})"><circle r="16"/><circle r="3"/></g></g>`;
}

/* ==== printHandlers ==== 印刷の枠の ◎ をつかんで動かす */
export function printHandlers() {
  return {
    grab: (sx, sy) => {
      if (!P.on || !P.center) return false;
      const h = ctx.view.geoToScreen(P.center.lat, P.center.lon);
      if (Math.hypot(h.x - sx, h.y - sy) > HANDLE_PX) return false;
      P.drag = true;
      return true;
    },
    dragTo: (sx, sy) => { P.center = ctx.view.screenToGeo(sx, sy); ctx.requestDraw(); },
    drop: () => { P.drag = false; ctx.requestDraw(); },
  };
}

/* ==== renderPrintBar ==== 下の帯 */
export function renderPrintBar() {
  $('printBar').classList.toggle('hidden', !P.on);
  $('printBtn').classList.toggle('active', P.on);
  if (!P.on) return;
  const opt = (v, l, cur) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`;
  $('prPaper').innerHTML = Object.keys(PAPERS).map((k) => opt(k, k, P.paper)).join('');
  $('prOrient').innerHTML = opt('p', '縦', P.landscape ? 'l' : 'p') + opt('l', '横', P.landscape ? 'l' : 'p');
  const dens = [...new Set([...SCALES, ...charts().map((c) => c.den).filter(Boolean)])].sort((a, b) => a - b);
  $('prScale').innerHTML = dens.map((d) => opt(d, `1:${d.toLocaleString()}`, P.den)).join('');
  $('prNx').value = P.nx;
  $('prNy').value = P.ny;
  $('prDpi').innerHTML = opt(200, '200dpi', P.dpi) + opt(300, '300dpi', P.dpi);
  $('prTitle').value = P.title;
  const L = layout();
  $('prInfo').textContent = `${L.pages.length} ページ・地図の範囲 ${(L.mapW * L.den / 1e6).toFixed(1)}×${(L.mapH * L.den / 1e6).toFixed(1)}km／ページ`;
}

/* ==== openPrint ==== 枠の中心＝今の地図の中心。縮尺の既定＝表示中の背景地図の縮尺（無ければ 1:50,000） */
function openPrint() {
  P.on = !P.on;
  if (P.on) {
    P.center ||= ctx.view.center();
    P.den ||= chartsDenominator() || 50000;
    P.title ||= charts().find((c) => c.visible && chartModel(c))?.name || 'PenView';
  }
  renderPrintBar();
  ctx.requestDraw();
}

/* ==== exportPdf ==== 全ページを描いて PDF にしてダウンロード */
async function exportPdf() {
  if (P.busy) return;
  P.busy = true;
  $('prExport').disabled = true;
  try {
    const L = layout();
    const list = [];
    for (const c of charts()) {
      const m = c.visible ? chartModel(c) : null;
      if (m) list.push({ c, m, bitmaps: await chartBitmaps(c.id) });
    }
    const src = await ctx.source();
    const info = { title: P.title, date: new Date().toISOString().slice(0, 10), version: ctx.version, credit: [...new Set(list.map((x) => x.c.credit).filter(Boolean))].join('・') };
    const pages = [];
    for (const pg of L.pages) {
      $('prStatus').textContent = `${pg.n} / ${L.pages.length} ページを作っています…`;
      const r = await renderPrintPage(L, pg, src, list, info, P.dpi);
      pages.push({ wMm: L.paperW, hMm: L.paperH, ...r });
    }
    const pdf = buildPdf(pages, { title: `PenView ${L.paper} 1-${L.den}` });
    download(new Blob([pdf], { type: 'application/pdf' }), `PenView_${safeName(P.title)}_${L.paper}${L.landscape ? 'L' : 'P'}_1-${L.den}_${L.pages.length}p.pdf`);
    $('prStatus').textContent = `書き出しました（${L.pages.length} ページ・${(pdf.length / 1048576).toFixed(1)}MB）。印刷は「実際のサイズ」で`;
  } catch (e) {
    console.error(e);
    $('prStatus').textContent = `書き出せませんでした：${e.message || e}`;
  } finally {
    P.busy = false;
    $('prExport').disabled = false;
  }
}

const safeName = (s) => String(s || 'map').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
  window.__lastPdf = { name, blob };   // テスト用
}

/* ==== bindPrint ==== c：{ view, requestDraw, source, version } */
export function bindPrint(c) {
  ctx = c;
  $('printBtn').addEventListener('click', openPrint);
  const upd = () => {
    P.paper = $('prPaper').value; P.landscape = $('prOrient').value === 'l'; P.den = Number($('prScale').value);
    P.nx = Math.max(1, Math.min(6, Number($('prNx').value) || 1)); P.ny = Math.max(1, Math.min(6, Number($('prNy').value) || 1));
    while (P.nx * P.ny > MAX_PAGES) P.ny -= 1;
    P.dpi = Number($('prDpi').value); P.title = $('prTitle').value;
    renderPrintBar(); ctx.requestDraw();
  };
  ['prPaper', 'prOrient', 'prScale', 'prNx', 'prNy', 'prDpi', 'prTitle'].forEach((id) => $(id).addEventListener('change', upd));
  $('prCenter').addEventListener('click', () => { P.center = ctx.view.center(); ctx.requestDraw(); });
  $('prExport').addEventListener('click', exportPdf);
  $('prClose').addEventListener('click', () => { P.on = false; renderPrintBar(); ctx.requestDraw(); });
}
