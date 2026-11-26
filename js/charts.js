/* ==== charts.js ==== 背景地図（PDF）の一覧・保存・地図への貼り付け（0.3.0）。決定は SPEC.md §8e
 * 保存：一覧は 'charts'、タイルの JPEG は 'chart:<id>:<n>'（IndexedDB）
 * 地図：#geo の .charts-layer（陸地の上・空域の下）に、タイルごとの <image>（世界座標の行列）を置く */
import { load, save, del } from './store.js';
import { emit } from './state.js';
import { fitRefs, pageToGeo, imageAffine, chartCorners } from './chart-geo.js';
import { readChartPdf } from './chart-import.js';
import { pdfjs } from './aip-import.js';

const KEY = 'charts';
const list = [];
const urls = new Map();       // id → [objectURL]
const bitmaps = new Map();    // id → Promise<[ImageBitmap]>
const tileKey = (id, n) => `chart:${id}:${n}`;
const uid = () => `ch${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function charts() { return list; }
export function findChart(id) { return list.find((c) => c.id === id) || null; }

/* ==== chartModel ==== 位置合わせ：目盛りがあればそれ、無ければ基準点（1点は縮尺から）。決まらなければ null */
export function chartModel(c) {
  return c ? c.ticks || fitRefs(c.refs || [], c.den) : null;
}

/* ==== loadCharts ==== 起動時：一覧とタイルを読む */
export async function loadCharts() {
  const saved = await load(KEY, []);
  list.splice(0, list.length, ...saved);
  for (const c of list) await loadTiles(c);
  emit('charts');
}

async function loadTiles(c) {
  const blobs = await Promise.all(c.tiles.map((t, n) => load(tileKey(c.id, n), null)));
  urls.set(c.id, blobs.map((b) => (b ? URL.createObjectURL(b) : null)));
}

const saveList = () => save(KEY, list);

/* ==== importChartFiles ==== PDF を読んで一覧に足す。戻り値：[{ chart } | { file, error }] */
export async function importChartFiles(files) {
  const lib = await pdfjs();
  const out = [];
  for (const f of files) {
    try {
      const { meta, blobs } = await readChartPdf(f, lib);
      const c = { id: uid(), ...meta };
      for (let n = 0; n < blobs.length; n += 1) await save(tileKey(c.id, n), blobs[n]);
      list.push(c);
      urls.set(c.id, blobs.map((b) => URL.createObjectURL(b)));
      out.push({ chart: c });
    } catch (error) {
      out.push({ file: f.name, error: error.message || String(error) });
    }
  }
  await saveList();
  emit('charts');
  return out;
}

/* ==== updateChart ==== 表示・濃さ・名前・基準点を変える */
export async function updateChart(id, patch) {
  const c = findChart(id);
  if (!c) return;
  Object.assign(c, patch);
  await saveList();
  emit('charts');
}

/* ==== removeChart ==== 一覧とタイルを消す */
export async function removeChart(id) {
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) return;
  const [c] = list.splice(i, 1);
  (urls.get(id) || []).forEach((u) => u && URL.revokeObjectURL(u));
  urls.delete(id);
  bitmaps.delete(id);
  for (let n = 0; n < c.tiles.length; n += 1) await del(tileKey(id, n));
  await saveList();
  emit('charts');
}

/* ==== chartBitmaps ==== 印刷・位置合わせの画面用のタイルの画像（ImageBitmap） */
export function chartBitmaps(id) {
  if (!bitmaps.has(id)) {
    const c = findChart(id);
    bitmaps.set(id, Promise.all(c.tiles.map(async (t, n) => { const b = await load(tileKey(id, n), null); return b ? createImageBitmap(b) : null; })));
  }
  return bitmaps.get(id);
}

/* ==== chartsLayerSvg ==== 地図の .charts-layer の中身：表示中・位置の決まった地図のタイル（世界座標 km の行列で置く） */
export function chartsLayerSvg(proj) {
  return list.map((c) => {
    const m = c.visible ? chartModel(c) : null;
    const u = urls.get(c.id);
    if (!m || !u) return '';
    const tiles = c.tiles.map((t, n) => {
      if (!u[n]) return '';
      const a = imageAffine(m, c.crop, c.s, t, proj).map((v) => +v.toPrecision(12));
      return `<image href="${u[n]}" x="0" y="0" width="${t.tw}" height="${t.th}" preserveAspectRatio="none" transform="matrix(${a.join(' ')})"/>`;
    }).join('');
    return `<g class="chart" data-chart="${c.id}" opacity="${c.opacity}">${tiles}</g>`;
  }).join('');
}

/* ==== chartInfo ==== 一覧・移動用：四隅と中心の緯度経度（位置が決まっていなければ null） */
export function chartInfo(c) {
  const m = chartModel(c);
  return m ? chartCorners(m, c.crop, c.s, c.w, c.h) : null;
}

/* ==== chartAt ==== 位置合わせの画面：画像の px → ページの pt（基準点の x, y） */
export function imagePxToPage(c, u, v) {
  return { x: c.crop.x + u / c.s, y: c.crop.y + v / c.s };
}

export function pageToImagePx(c, x, y) {
  return { u: (x - c.crop.x) * c.s, v: (y - c.crop.y) * c.s };
}

export function chartGeoAt(c, u, v) {
  const m = chartModel(c);
  if (!m) return null;
  const p = imagePxToPage(c, u, v);
  return pageToGeo(m, p.x, p.y);
}

/* ==== chartsDenominator ==== 表示中の背景地図の縮尺（印刷の既定。無ければ null） */
export function chartsDenominator() {
  return list.find((c) => c.visible && c.den && chartModel(c))?.den || null;
}
