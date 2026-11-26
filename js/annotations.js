/* ==== annotations.js ==== 書き込み（0.3.0）：線・矢印・円（半径 nm）・文字・記号。緯度経度で持つ（地図・印刷の両方に出す）
 * 保存：'annotations'。描画は view（地図・印刷の視点）を受けて SVG の文字列にする */
import { load, save } from './store.js';
import { emit } from './state.js';
import { destination } from './geo.js';

const KEY = 'annotations';
export const DRAW_COLORS = { red: '#e11d48', blue: '#2563eb', black: '#111827', magenta: '#c026d3', green: '#16a34a', orange: '#ea580c' };
export const MARKS = { dot: '●', tri: '▲', x: '✕', sq: '■' };
export const DRAW_TYPES = { line: '線', arrow: '矢印', circle: '円', text: '文字', mark: '記号' };
const HIT_PX = 16;
const CIRCLE_SEGS = 72;
const list = [];
const uid = () => `an${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function annotations() { return list; }
export function findAnnotation(id) { return list.find((a) => a.id === id) || null; }

export async function loadAnnotations() {
  list.splice(0, list.length, ...(await load(KEY, [])));
  emit('draw');
}

const persist = () => { save(KEY, list); emit('draw'); };

/* ==== addAnnotation ==== {type, pts:[{lat,lon}], color, r?, text?, mark?} → 追加した書き込み */
export function addAnnotation(a) {
  const x = { id: uid(), color: 'red', ...a, pts: a.pts.map((p) => ({ lat: p.lat, lon: p.lon })) };
  list.push(x);
  persist();
  return x;
}

export function updateAnnotation(id, patch) {
  const a = findAnnotation(id);
  if (a) { Object.assign(a, patch); persist(); }
}

export function removeAnnotation(id) {
  const i = list.findIndex((a) => a.id === id);
  if (i >= 0) { list.splice(i, 1); persist(); }
}

/* ==== moveAnnotation ==== すべての点を dLat・dLon ずらす（指で動かす）。save＝指を離したときに保存 */
export function moveAnnotation(id, dLat, dLon, saveNow = false) {
  const a = findAnnotation(id);
  if (!a) return;
  a.pts = a.pts.map((p) => ({ lat: p.lat + dLat, lon: p.lon + dLon }));
  if (saveNow) persist(); else emit('draw');
}

/* ==== circlePts ==== 円（半径 nm）の点 */
function circlePts(c, r) {
  return Array.from({ length: CIRCLE_SEGS + 1 }, (_, i) => destination(c, (i * 360) / CIRCLE_SEGS, r));
}

const xy = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;

/* ==== shapeSvg ==== 1つの書き込みの SVG（画面・印刷の px）。sel＝選択中は太く */
function shapeSvg(view, a, sel) {
  const col = DRAW_COLORS[a.color] || a.color || DRAW_COLORS.red;
  const w = (a.w || 2.5) + (sel ? 1.5 : 0);
  const S = (p) => view.geoToScreen(p.lat, p.lon);
  if (a.type === 'line' || a.type === 'arrow') {
    const pts = a.pts.map(S);
    if (pts.length < 2) return pts.length ? `<circle cx="${pts[0].x}" cy="${pts[0].y}" r="4" fill="${col}"/>` : '';
    return `<path d="M${pts.map(xy).join('L')}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>${a.type === 'arrow' ? arrowHead(pts.at(-2), pts.at(-1), col, w) : ''}`;
  }
  if (a.type === 'circle') {
    const pts = circlePts(a.pts[0], Number(a.r) || 1).map(S);
    const c = S(a.pts[0]);
    return `<path d="M${pts.map(xy).join('L')}Z" fill="${col}" fill-opacity="0.08" stroke="${col}" stroke-width="${w}"/><path d="M${c.x - 4} ${c.y}h8M${c.x} ${c.y - 4}v8" stroke="${col}" stroke-width="1.5"/>`;
  }
  const p = S(a.pts[0]);
  if (a.type === 'text') {
    return `<text class="anno-text" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" style="fill:${col};font-size:${a.size || 16}px"${sel ? ' text-decoration="underline"' : ''}>${esc(a.text || '')}</text>`;
  }
  return `<text class="anno-mark" x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" style="fill:${col};font-size:${(a.size || 16) + (sel ? 4 : 0)}px" text-anchor="middle" dominant-baseline="central">${MARKS[a.mark] || MARKS.dot}</text>`;
}

function arrowHead(a, b, col, w) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const L = 10 + w * 2;
  const p1 = { x: b.x - L * Math.cos(ang - 0.45), y: b.y - L * Math.sin(ang - 0.45) };
  const p2 = { x: b.x - L * Math.cos(ang + 0.45), y: b.y - L * Math.sin(ang + 0.45) };
  return `<path d="M${xy(p1)}L${xy(b)}L${xy(p2)}Z" fill="${col}" stroke="${col}" stroke-width="1"/>`;
}

/* ==== annotationsSvg ==== 全部の書き込み＋描きかけ（draft）。地図の最前面・印刷に使う */
export function annotationsSvg(view, { selected = null, draft = null } = {}) {
  const body = list.map((a) => shapeSvg(view, a, a.id === selected)).join('');
  const d = draft && draft.pts.length ? `<g class="anno-draft" opacity="0.85">${shapeSvg(view, draft, false)}</g>` : '';
  return `<g class="annotations">${body}${d}</g>`;
}

/* ==== hitAnnotation ==== 画面の (sx,sy) の近く（16px）の書き込み（後に描いたものを優先） */
export function hitAnnotation(view, sx, sy) {
  const S = (p) => view.geoToScreen(p.lat, p.lon);
  const segDist = (a, b) => {
    const dx = b.x - a.x; const dy = b.y - a.y; const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((sx - a.x) * dx + (sy - a.y) * dy) / l2)) : 0;
    return Math.hypot(a.x + dx * t - sx, a.y + dy * t - sy);
  };
  const dist = (a) => {
    if (a.type === 'line' || a.type === 'arrow') { const p = a.pts.map(S); return Math.min(...p.slice(1).map((q, i) => segDist(p[i], q))); }
    if (a.type === 'circle') { const p = circlePts(a.pts[0], Number(a.r) || 1).map(S); return Math.min(Math.hypot(S(a.pts[0]).x - sx, S(a.pts[0]).y - sy), ...p.slice(1).map((q, i) => segDist(p[i], q))); }
    const p = S(a.pts[0]);
    if (a.type === 'text') {   // 文字の箱（左下が置いた点）
      const w = String(a.text || '').length * (a.size || 16) * 0.95;
      const h = a.size || 16;
      return Math.hypot(Math.max(p.x - sx, 0, sx - (p.x + w)), Math.max(p.y - h - sy, 0, sy - p.y));
    }
    return Math.hypot(p.x - sx, p.y - sy);
  };
  let best = null;
  list.forEach((a) => { const d = dist(a); if (d <= HIT_PX && (!best || d <= best.d)) best = { id: a.id, d }; });
  return best?.id || null;
}
