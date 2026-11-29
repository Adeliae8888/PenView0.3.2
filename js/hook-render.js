/* ==== hook-render.js ==== TAC 2版目：Hook と 2点 Hook の線（破線）と線の中ほどの読み。描くたびに端点の今の位置を引く */
import { esc } from './map-render.js';
import { placeLabel, reserveEnds } from './label-place.js';
import { hookTarget, hooks2, resolveRef, measureBr, formatBr } from './hooks.js';

const HOOK_COLOR = '#facc15';
const LABEL_H_PX = 20;
const CHAR_PX = 7.4;

/* ==== hookLabel ==== 線の脇に読み。ほかの読みと重ならない所を label-place.js が選ぶ（まず中点の上側） */
function hookLabel(pa, pb, text, color) {
  const w = text.length * CHAR_PX + 12;
  const { x, y } = placeLabel(pa, pb, w, LABEL_H_PX);
  return `<g class="hook-lbl" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="${(-w / 2).toFixed(1)}" y="-10" width="${w.toFixed(1)}" height="20" rx="4" stroke="${color}"/><text text-anchor="middle" y="4.5">${esc(text)}</text></g>`;
}

/* ==== hookLineSvg ==== a→b の破線と読み。どちらかが無い・隠れているときは描かない */
export function hookLineSvg(view, a, b, { cls, color, text }) {
  if (!a || !b || a.hidden || b.hidden) return '';
  const pa = view.geoToScreen(a.lat, a.lon);
  const pb = view.geoToScreen(b.lat, b.lon);
  return `<g class="${cls}"><path class="hook-line" stroke="${color}" d="M${pa.x.toFixed(1)} ${pa.y.toFixed(1)}L${pb.x.toFixed(1)} ${pb.y.toFixed(1)}"/>`
    + `<circle class="hook-end" cx="${pb.x.toFixed(1)}" cy="${pb.y.toFixed(1)}" r="5" stroke="${color}"/>${hookLabel(pa, pb, text, color)}</g>`;
}

/* ==== pendingSvg ==== 2点 Hook の1点目を置いた後：カーソルまで点線 */
function pendingSvg(view, first, cursor) {
  if (!first) return '';
  const pa = view.geoToScreen(first.lat, first.lon);
  const ring = `<circle class="hook-end" cx="${pa.x.toFixed(1)}" cy="${pa.y.toFixed(1)}" r="7" stroke="#e2e8f0"/>`;
  if (!cursor) return `<g class="hook2 pending">${ring}</g>`;
  const pb = view.geoToScreen(cursor.lat, cursor.lon);
  return `<g class="hook2 pending">${ring}<path class="hook-line" stroke="#e2e8f0" d="M${pa.x.toFixed(1)} ${pa.y.toFixed(1)}L${pb.x.toFixed(1)} ${pb.y.toFixed(1)}"/></g>`;
}

/* ==== hooksSvg ==== Hook（自機 → 対象、黄）＋2点 Hook（色は順）＋2P の仮の線。ctx は resolveRef と同じ */
export function hooksSvg(view, ctx, variation, { pendingFirst = null, cursor = null } = {}) {
  const own = resolveRef({ kind: 'own' }, ctx);
  const ref = hookTarget();
  const t = ref && resolveRef(ref, ctx);
  const lines = hooks2().map((p) => ({ a: resolveRef(p.a, ctx), b: resolveRef(p.b, ctx), p })).filter((l) => l.a && l.b && !l.a.hidden && !l.b.hidden);
  if (t && own && !t.hidden) lines.unshift({ a: own, b: t });   // Hook の読みを先に置く（一番よい所）
  // 先に全部の端点を「避ける所」に入れてから読みを置く
  lines.forEach((l) => reserveEnds(view.geoToScreen(l.a.lat, l.a.lon), view.geoToScreen(l.b.lat, l.b.lon)));
  const svg = lines.map((l) => {
    const br = formatBr(measureBr(l.a, l.b, variation));
    if (!l.p) return hookLineSvg(view, l.a, l.b, { cls: 'hook1', color: HOOK_COLOR, text: br });
    return hookLineSvg(view, l.a, l.b, { cls: 'hook2', color: l.p.color, text: `${l.a.name} → ${l.b.name} ${br}` });
  });
  const pend = pendingFirst ? pendingSvg(view, resolveRef(pendingFirst, ctx), cursor) : '';
  return `<g class="hooks">${svg.slice(1).join('')}${svg[0] || ''}${pend}</g>`;
}
