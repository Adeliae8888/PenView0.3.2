/* ==== obj-render.js ==== TAC オブジェクトの描画（TAC 1版目）：形＝種類、色＝陣営。円（最大3重）は DOWN で破線、DESTROYED は描かない
 * view（画面・印刷の視点）を受けて SVG の文字列を返すだけ */
import { destination } from './geo.js';
import { isMoving, drPos, fixAge, formatAge } from './motion.js';

const VECTOR_SEC = 60;   // 動く DOL の進行方向の線：この秒数先の DR 位置まで

const SIDE_COLORS = { hostile: '#ef4444', friendly: '#3b82f6', unknown: '#facc15', neutral: '#f8fafc', none: '#22c55e' };
export const RING_HEX = { red: '#ef4444', yellow: '#facc15', blue: '#60a5fa', green: '#22c55e' };
const SHAPES = {
  aircraft: 'M0-11L7 8 0 4-7 8Z',               // 尖った三角（自機の記号と同じ形）
  sam: 'M0-9L9 0 0 9-9 0Z',                     // ひし形
  ship: 'M-11-1H11L7 6H-7ZM-3-1V-6H4V-1',       // 艦形（船体＋艦橋）
  ground: 'M-11-6H11V6H-11Z',                   // 長方形
  point: 'M-6-6H6V6H-6Z',                       // 正方形
  target: 'M0-9L9 7H-9Z',                       // 三角
  mark: 'M-7-7L7 7M7-7L-7 7',                   // ×
};
const RING_SEGS = 72;
const VIEW_MARGIN_PX = 40;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function symbolPath(type) { return SHAPES[type] || SHAPES.point; }
export function sideColor(side) { return SIDE_COLORS[side] || SIDE_COLORS.unknown; }
const hidden = (o) => o.kind === 'dynamic' && o.status === 'DESTROYED';

/* ==== ringsSvg ==== 1つのオブジェクトの円。warn＝MEZ 警報中（赤い円を太く点滅） */
function ringsSvg(view, o, warn) {
  if (hidden(o) || !o.rings?.length) return '';
  const dash = o.kind === 'dynamic' && o.status === 'DOWN' ? ' stroke-dasharray="6 6"' : '';
  return o.rings.map((g) => {
    const pts = Array.from({ length: RING_SEGS + 1 }, (_, i) => view.geoToScreen(...latLonOf(destination(o, (i * 360) / RING_SEGS, g.r))));
    const d = `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}Z`;
    const cls = `tobj-ring${warn && g.color === 'red' ? ' mez' : ''}`;
    return `<path class="${cls}" d="${d}" stroke="${RING_HEX[g.color] || RING_HEX.red}"${dash}/>`;
  }).join('');
}
const latLonOf = (p) => [p.lat, p.lon];

/* ==== vectorSvg ==== 動く DOL：今の位置から VECTOR_SEC 秒先の DR 位置までの線 */
function vectorSvg(view, o, p, t) {
  if (!isMoving(o)) return '';
  const q = drPos(o, t + VECTOR_SEC * 1000);
  const e = view.geoToScreen(q.lat, q.lon);
  return `<path class="tobj-vec" d="M0 0L${(e.x - p.x).toFixed(1)} ${(e.y - p.y).toFixed(1)}" stroke="${sideColor(o.side)}"/>`;
}

/* ==== symbolSvg ==== 記号＋名前（説明があれば2行目）。sel＝選択中は枠。動く DOL は進行方向の線と最後の位置からの経過 */
function symbolSvg(view, o, sel, t) {
  const p = view.geoToScreen(o.lat, o.lon);
  if (p.x < -VIEW_MARGIN_PX || p.y < -VIEW_MARGIN_PX || p.x > view.width + VIEW_MARGIN_PX || p.y > view.height + VIEW_MARGIN_PX) return '';
  const col = sideColor(o.side);
  const line = o.type === 'mark' || o.type === 'ship';
  const fill = line ? 'none' : `${col}`;
  const status = o.kind === 'dynamic' && o.status !== 'ACTIVE' ? `<tspan x="13" dy="12" class="tobj-st">${esc(o.status)}</tspan>` : '';
  const desc = o.desc ? `<tspan x="13" dy="12">${esc(o.desc)}</tspan>` : '';
  const age = isMoving(o) ? `<tspan x="13" dy="12" class="tobj-age">${esc(formatAge(fixAge(o, t)))}</tspan>` : '';
  return `<g class="tobj tobj-${o.type}${sel ? ' sel' : ''}" data-obj="${esc(o.id)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})">`
    + `${vectorSvg(view, o, p, t)}${sel ? '<circle class="tobj-selring" r="15"/>' : ''}<path d="${symbolPath(o.type)}" fill="${fill}" fill-opacity="${line ? 0 : 0.35}" stroke="${col}"/>`
    + `<text x="13" y="-3" fill="${col}">${esc(o.name)}${desc}${status}${age}</text></g>`;
}

/* ==== objectsSvg ==== 円を先に、記号を後に（記号が円に隠れない）。warn＝MEZ 警報中の id の Set */
export function objectsSvg(view, list, { selected = null, warn = new Set(), t = Date.now() } = {}) {
  const shown = list.filter((o) => !hidden(o));
  return `<g class="tobjs">${shown.map((o) => ringsSvg(view, o, warn.has(o.id))).join('')}${shown.map((o) => symbolSvg(view, o, o.id === selected, t)).join('')}</g>`;
}

/* ==== objNearPoints ==== 画面の (sx,sy) から radius px 以内のオブジェクト（近い順）。地点カーソル・吸い付きに使う（map-render nearPoints と同じ形） */
export function objNearPoints(view, list, sx, sy, radius = 22) {
  return list.filter((o) => !hidden(o)).map((o) => {
    const p = view.geoToScreen(o.lat, o.lon);
    return { kind: 'obj', d: Math.hypot(p.x - sx, p.y - sy) - 6, label: `${o.name}${o.desc ? ` ${o.desc}` : ''}（${o.kind === 'dynamic' ? 'DOL' : 'SOL'}）`, name: o.name, lat: o.lat, lon: o.lon, objId: o.id };
  }).filter((h) => h.d < radius).sort((a, b) => a.d - b.d);
}
