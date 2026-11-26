/* ==== chart-import.js ==== 背景地図の PDF を読む（0.3.0）：地図の画像の範囲・文字（目盛り・縮尺・出典）・画像を TILE×TILE のタイルに
 * 画像は JPEG のタイル（1px 重ねる）。地図に貼るときタイルごとに3隅で合わせる（メルカトル → ランベルトの差を消す） */
import { tickLabels, fitTicks, scaleDenominator } from './chart-geo.js';

export const TILE_GRID = 4;           // 4×4 のタイル（1枚の行列だと端で 8m、4×4 で 1m 未満）
const MAX_PX = 8e6;                   // 画像の画素数の上限（タブレットのメモリ）
const MAX_RENDER_SCALE = 4;           // px/pt の上限
const JPEG_Q = 0.9;
const MIN_IMAGE_SHARE = 0.2;          // ページのこれ以上を占める画像を地図とみなす

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/* ==== imageRect ==== ページで一番大きい画像の範囲（pt、上が 0）。周りの余白・目盛りの文字は入れない */
export function imageRect(ops, OPS, vp) {
  const paint = new Set([OPS.paintImageXObject, OPS.paintJpegXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat].filter((v) => v !== undefined));
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let best = null;
  ops.fnArray.forEach((fn, i) => {
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, ops.argsArray[i]);
    else if (paint.has(fn)) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => vp.convertToViewportPoint(ctm[0] * u + ctm[2] * v + ctm[4], ctm[1] * u + ctm[3] * v + ctm[5]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      if (!best || r.w * r.h > best.w * best.h) best = r;
    }
  });
  return best && best.w * best.h > vp.width * vp.height * MIN_IMAGE_SHARE ? best : null;
}

/* ==== pageText ==== 文字と中心（pt、上が 0）。中心はフォントの上下寸法から（目盛りの文字の中心＝目盛り線） */
export async function pageText(page, vp) {
  const tc = await page.getTextContent();
  return tc.items.filter((it) => it.str && it.str.trim()).map((it) => {
    const st = tc.styles[it.fontName] || { ascent: 0.8, descent: -0.2 };
    const h = Math.hypot(it.transform[2], it.transform[3]);
    const base = vp.height - it.transform[5];
    return { s: it.str, cx: it.transform[4] + it.width / 2, cy: base - ((st.ascent + st.descent) / 2) * h };
  });
}

/* ==== renderTiles ==== 地図の範囲を描いて TILE×TILE の JPEG に分ける → { s（px/pt）, w, h, tiles:[{u0, v0, tw, th, blob}] } */
async function renderTiles(page, crop) {
  const s = Math.min(MAX_RENDER_SCALE, Math.sqrt(MAX_PX / (crop.w * crop.h)));
  const w = Math.round(crop.w * s);
  const h = Math.round(crop.h * s);
  const full = document.createElement('canvas');
  full.width = w; full.height = h;
  await page.render({ canvasContext: full.getContext('2d'), viewport: page.getViewport({ scale: s, offsetX: -crop.x * s, offsetY: -crop.y * s }) }).promise;
  const tiles = [];
  for (let j = 0; j < TILE_GRID; j += 1) {
    for (let i = 0; i < TILE_GRID; i += 1) {
      const u0 = Math.floor((w * i) / TILE_GRID);
      const v0 = Math.floor((h * j) / TILE_GRID);
      const tw = Math.min(w, Math.floor((w * (i + 1)) / TILE_GRID) + 1) - u0;   // 継ぎ目が出ないよう 1px 重ねる
      const th = Math.min(h, Math.floor((h * (j + 1)) / TILE_GRID) + 1) - v0;
      const c = document.createElement('canvas');
      c.width = tw; c.height = th;
      c.getContext('2d').drawImage(full, u0, v0, tw, th, 0, 0, tw, th);
      tiles.push({ u0, v0, tw, th, blob: await new Promise((res) => c.toBlob(res, 'image/jpeg', JPEG_Q)) });
    }
  }
  full.width = 1; full.height = 1;
  return { s, w, h, tiles };
}

/* ==== readChartPdf ==== PDF の1ページ目 → { meta（保存する情報）, tiles（JPEG）}。lib＝pdf.js */
export async function readChartPdf(file, lib) {
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const items = await pageText(page, vp);
    const crop = imageRect(await page.getOperatorList(), lib.OPS, vp) || { x: 0, y: 0, w: vp.width, h: vp.height };
    const r = await renderTiles(page, crop);
    const text = items.map((i) => i.s).join(' ');
    const meta = {
      name: file.name.replace(/\.pdf$/i, ''), crop, s: r.s, w: r.w, h: r.h, den: scaleDenominator(text), ticks: fitTicks(tickLabels(items)),
      credit: (text.match(/[^\s]*地理院[^\s]*/) || [''])[0], refs: [], visible: true, opacity: 1, tiles: r.tiles.map(({ blob, ...t }) => t), importedAt: Date.now(),
    };
    return { meta, blobs: r.tiles.map((t) => t.blob) };
  } finally {
    await doc.destroy();
  }
}
