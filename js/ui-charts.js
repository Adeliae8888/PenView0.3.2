/* ==== ui-charts.js ==== 背景地図（PDF）の設定の欄と、位置合わせの画面（0.3.0）
 * 位置合わせ：画像を指で動かし（2本指・ホイールで拡大）、十字の中心を知っている場所に合わせて座標・地点名を入れる */
import { charts, findChart, chartModel, importChartFiles, updateChart, removeChart, chartBitmaps, chartInfo, imagePxToPage, pageToImagePx, chartGeoAt } from './charts.js';
import { pageToGeo } from './chart-geo.js';
import { resolvePoint } from './points.js';
import { parseLatLon } from './aip-parse.js';
import { formatLatLon } from './coords.js';
import { distanceNm } from './geo.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AL = { c: null, u: 0, v: 0, z: 1, bmps: null };
const MIN_Z = 0.02;
const MAX_Z = 16;
let goTo = null;

/* ==== badge ==== 位置合わせの状態 */
function badge(c) {
  if (c.ticks) return '<span class="tag ok">自動（目盛り）</span>';
  if (c.refs?.length) return `<span class="tag ref">基準点 ${c.refs.length}${c.refs.length === 1 ? '（縮尺から）' : ''}</span>`;
  return '<span class="tag unverified">位置未設定</span>';
}

/* ==== renderChartsList ==== 設定の「背景地図（PDF）」の一覧 */
export function renderChartsList() {
  const list = charts();
  $('chartsList').innerHTML = list.length ? list.map((c) => `<div class="chart-row" data-chart="${c.id}">
    <div><b>${esc(c.name)}</b> ${badge(c)} <span class="muted small">${c.w}×${c.h}px${c.den ? `・1:${c.den.toLocaleString()}` : ''}</span></div>
    <div class="row wrap"><label><input type="checkbox" data-ch="vis" ${c.visible ? 'checked' : ''}> 表示</label>
      <label>濃さ <input type="range" min="0.1" max="1" step="0.05" value="${c.opacity}" data-ch="op"></label>
      <button type="button" class="btn sm" data-ch="go" ${chartModel(c) ? '' : 'disabled'}>この地図へ</button>
      <button type="button" class="btn sm" data-ch="align">位置合わせ</button>
      <button type="button" class="btn sm danger" data-ch="del">削除</button></div></div>`).join('') : '<p class="muted small">まだありません</p>';
}

async function onListEvent(e) {
  const row = e.target.closest('[data-chart]');
  const act = e.target.dataset.ch;
  if (!row || !act) return;
  const c = findChart(row.dataset.chart);
  if (act === 'vis') await updateChart(c.id, { visible: e.target.checked });
  else if (act === 'op' && e.type === 'change') await updateChart(c.id, { opacity: Number(e.target.value) });
  else if (act === 'go' && e.type === 'click') { const i = chartInfo(c); if (i) { goTo?.(i.center); $('settingsSheet').classList.remove('open'); } }
  else if (act === 'align' && e.type === 'click') openAlign(c);
  else if (act === 'del' && e.type === 'click' && confirm(`${c.name} を削除しますか？`)) await removeChart(c.id);
}

/* ==== onFiles ==== PDF を読む → 結果を表示。目盛りで合った地図へ移動 */
async function onFiles(files) {
  $('chartsStatus').textContent = `${files.length} 件を読んでいます…`;
  const res = await importChartFiles(files);
  $('chartsStatus').innerHTML = res.map((r) => (r.error ? `${esc(r.file)}：読めませんでした（${esc(r.error)}）`
    : `${esc(r.chart.name)}：${r.chart.ticks ? '目盛りで自動で位置を合わせました' : '目盛りがありません →「位置合わせ」で基準点を入れてください'}`)).join('<br>');
  const auto = res.find((r) => r.chart?.ticks);
  if (auto) goTo?.(chartInfo(auto.chart).center);
}

/* ==== openAlign ==== 位置合わせの画面を開く */
async function openAlign(c) {
  Object.assign(AL, { c, u: c.w / 2, v: c.h / 2, bmps: null });
  $('alignSheet').classList.add('open');
  $('alignName').textContent = c.name;
  AL.bmps = await chartBitmaps(c.id);
  sizeAlign();
  AL.z = Math.min($('alignCanvas').clientWidth / c.w, $('alignCanvas').clientHeight / c.h) * 2;
  drawAlign();
  renderRefs();
}

function sizeAlign() {
  const cv = $('alignCanvas');
  const d = window.devicePixelRatio || 1;
  cv.width = Math.round(cv.clientWidth * d);
  cv.height = Math.round(cv.clientHeight * d);
}

/* ==== drawAlign ==== 画像（タイル）・基準点・十字 */
function drawAlign() {
  const { c, bmps } = AL;
  if (!c || !bmps) return;
  const cv = $('alignCanvas');
  const g = cv.getContext('2d');
  const d = window.devicePixelRatio || 1;
  const cw = cv.width / d;
  const ch = cv.height / d;
  g.setTransform(d, 0, 0, d, 0, 0);
  g.fillStyle = '#111'; g.fillRect(0, 0, cw, ch);
  g.setTransform(d * AL.z, 0, 0, d * AL.z, d * (cw / 2 - AL.u * AL.z), d * (ch / 2 - AL.v * AL.z));
  c.tiles.forEach((t, n) => { if (bmps[n]) g.drawImage(bmps[n], t.u0, t.v0); });
  g.setTransform(d, 0, 0, d, 0, 0);
  (c.refs || []).forEach((r, i) => {
    const p = pageToImagePx(c, r.x, r.y);
    const x = cw / 2 + (p.u - AL.u) * AL.z;
    const y = ch / 2 + (p.v - AL.v) * AL.z;
    g.strokeStyle = '#22d3ee'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 9, 0, 2 * Math.PI); g.stroke();
    g.fillStyle = '#22d3ee'; g.font = 'bold 13px system-ui'; g.fillText(String(i + 1), x + 11, y - 9);
  });
  g.strokeStyle = '#f43f5e'; g.lineWidth = 1.5; g.beginPath();
  [[-30, 0, -4, 0], [4, 0, 30, 0], [0, -30, 0, -4], [0, 4, 0, 30]].forEach(([a, b, e, f]) => { g.moveTo(cw / 2 + a, ch / 2 + b); g.lineTo(cw / 2 + e, ch / 2 + f); });
  g.stroke();
  const geo = chartGeoAt(c, AL.u, AL.v);
  $('alignInfo').textContent = geo ? `十字の位置（今の位置合わせ）：${formatLatLon(geo.lat, geo.lon, 'DDM')}` : '十字の位置：まだ位置が決まっていません';
}

/* ==== renderRefs ==== 基準点の一覧と、ずれ（m） */
function renderRefs() {
  const c = AL.c;
  const m = chartModel(c);
  const refs = c.refs || [];
  const err = (r) => { const g = pageToGeo(m, r.x, r.y); return Math.round(distanceNm(g, r) * 1852); };
  const showErr = m && (c.ticks || refs.length >= 2);
  const head = c.ticks ? '<p class="muted small">目盛りで自動で合わせています。基準点は確認用（ずれ m）。</p>' : refs.length === 1 ? '<p class="muted small">1点：縮尺から合わせています。2点目を入れるとずれ（m）が出ます。</p>' : '';
  $('alignRefs').innerHTML = head + refs.map((r, i) => `<div class="ref-row"><span>${i + 1}. ${esc(r.label)}</span><span>${showErr ? `ずれ ${err(r)}m ` : ''}<button type="button" class="btn sm danger" data-refdel="${i}">×</button></span></div>`).join('');
}

/* ==== addRef ==== 十字の位置＝入力した地点 */
async function addRef() {
  const c = AL.c;
  const text = $('alignText').value;
  const p = resolvePoint(text) || parseLatLon(text);
  if (!p) { $('alignInfo').textContent = '座標・地点名が読めません（例：N3611.595 E14025.107、361135.68N 1402506.45E、RJAH）'; return; }
  const at = imagePxToPage(c, AL.u, AL.v);
  const label = `${p.name && !/^[NS]\d/.test(p.name) ? `${p.name} ` : ''}${formatLatLon(p.lat, p.lon, 'DDM')}`;
  await updateChart(c.id, { refs: [...(c.refs || []), { x: at.x, y: at.y, lat: p.lat, lon: p.lon, label }] });
  $('alignText').value = '';
  renderRefs();
  drawAlign();
}

/* ==== attachAlignGestures ==== 位置合わせの画面：1本指＝移動、2本指・ホイール＝拡大 */
function attachAlignGestures(cv) {
  const pts = new Map();
  let pinch = null;
  const zoomAt = (f, sx, sy) => {
    const cw = cv.clientWidth; const ch = cv.clientHeight;
    const u = AL.u + (sx - cw / 2) / AL.z; const v = AL.v + (sy - ch / 2) / AL.z;
    AL.z = Math.min(MAX_Z, Math.max(MIN_Z, AL.z * f));
    AL.u = u - (sx - cw / 2) / AL.z; AL.v = v - (sy - ch / 2) / AL.z;
    drawAlign();
  };
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } });
  cv.addEventListener('pointermove', (e) => {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.offsetX, y: e.offsetY };
    pts.set(e.pointerId, cur);
    if (pts.size === 1) { AL.u -= (cur.x - prev.x) / AL.z; AL.v -= (cur.y - prev.y) / AL.z; drawAlign(); return; }
    const [a, b] = [...pts.values()];
    const dd = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) zoomAt(dd / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch = dd;
  });
  const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.pow(1.0015, -e.deltaY), e.offsetX, e.offsetY); }, { passive: false });
}

/* ==== bindCharts ==== actions：{ goTo(p) } */
export function bindCharts(actions) {
  goTo = actions.goTo;
  $('chartFile').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onFiles(f); });
  ['click', 'change'].forEach((t) => $('chartsList').addEventListener(t, onListEvent));
  attachAlignGestures($('alignCanvas'));
  $('alignAdd').addEventListener('click', addRef);
  $('alignText').addEventListener('keydown', (e) => { if (e.key === 'Enter') addRef(); });
  $('alignClose').addEventListener('click', () => { $('alignSheet').classList.remove('open'); AL.c = null; });
  $('alignRefs').addEventListener('click', async (e) => {
    const i = e.target.dataset.refdel;
    if (i === undefined) return;
    await updateChart(AL.c.id, { refs: AL.c.refs.filter((_, k) => k !== Number(i)) });
    renderRefs(); drawAlign();
  });
  addEventListener('resize', () => { if (AL.c) { sizeAlign(); drawAlign(); } });
}

export const alignState = AL;   // テスト用
export { openAlign, addRef };
