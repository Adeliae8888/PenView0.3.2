/* ==== ui-draw.js ==== 書き込みの道具（0.3.0）：右の列の ✎ → 下の帯で道具・色を選ぶ
 * 線・矢印：タップで点を足し「完了」で確定（点は近くの NAVAID・STPT 等に吸い付く）／円：中心をタップ（半径 nm は入力欄）／文字：入力欄の文字をタップした所に／記号：タップした所に
 * 選択：タップで選ぶ → 指で動かす・入力欄で文字や半径を直す・削除 */
import { annotationsSvg, addAnnotation, updateAnnotation, removeAnnotation, moveAnnotation, hitAnnotation, findAnnotation, DRAW_COLORS, MARKS, DRAW_TYPES } from './annotations.js';
import { emit } from './state.js';

const $ = (id) => document.getElementById(id);
const D = { on: false, tool: 'line', color: 'red', mark: 'dot', draft: null, selected: null, drag: null };
let ctx = null;   // { view, snapAt, requestDraw }

export function drawOn() { return D.on; }

/* ==== drawSvg ==== 地図の最前面：書き込み（選択中は太く）と描きかけ */
export function drawSvg(view, show = true) {
  return show || D.on ? annotationsSvg(view, { selected: D.on ? D.selected : null, draft: D.draft }) : '';
}

function hint(t) { $('drawHint').textContent = t; }

function setTool(t) {
  finishDraft();
  D.tool = t;
  D.selected = null;
  renderDrawBar();
  hint({ select: 'タップで選ぶ → 指で動かす・下の欄で直す・削除', line: 'タップで点を足す →「完了」', arrow: 'タップで点を足す（最後の点が矢印）→「完了」', circle: '中心をタップ（半径 nm は下の欄。空なら 1nm）', text: '下の欄に文字を入れて、置く所をタップ', mark: '置く所をタップ' }[t]);
  ctx?.requestDraw();
}

/* ==== finishDraft ==== 描きかけの線を確定（2点以上） */
function finishDraft() {
  if (D.draft && D.draft.pts.length >= 2) D.selected = addAnnotation(D.draft).id;
  D.draft = null;
}

/* ==== onTap ==== 書き込み中のタップ。true＝受けた（地点情報を開かない） */
function onTap(sx, sy) {
  if (!D.on) return false;
  const v = ctx.view;
  if (D.tool === 'select') { D.selected = hitAnnotation(v, sx, sy); fillInput(); ctx.requestDraw(); return true; }
  const p = D.tool === 'line' || D.tool === 'arrow' ? ctx.snapAt(sx, sy) : v.screenToGeo(sx, sy);
  const base = { color: D.color, pts: [p] };
  if (D.tool === 'line' || D.tool === 'arrow') {
    D.draft ||= { type: D.tool, color: D.color, pts: [] };
    D.draft.pts.push(p);
    hint(`${D.draft.pts.length} 点。続けてタップ、終わったら「完了」`);
  } else if (D.tool === 'circle') {
    D.selected = addAnnotation({ ...base, type: 'circle', r: Number($('drawText').value) || 1 }).id;
  } else if (D.tool === 'text') {
    const text = $('drawText').value.trim();
    if (!text) { hint('先に下の欄に文字を入れてください'); return true; }
    D.selected = addAnnotation({ ...base, type: 'text', text }).id;
  } else {
    D.selected = addAnnotation({ ...base, type: 'mark', mark: D.mark }).id;
  }
  ctx.requestDraw();
  return true;
}

/* ==== fillInput ==== 選んだ書き込みの文字・半径を入力欄に */
function fillInput() {
  const a = findAnnotation(D.selected);
  $('drawText').value = a?.type === 'text' ? a.text : a?.type === 'circle' ? String(a.r) : '';
  hint(a ? `${DRAW_TYPES[a.type]}を選択中：指で動かす・下の欄で直す・削除` : 'タップで選ぶ');
}

/* ==== drawHandlers ==== 地図の操作のうち書き込みが受け持つ分（タップ・選んだものをつかんで動かす） */
export function drawHandlers() {
  return {
    onAnyTap: onTap,
    grab: (sx, sy) => {
      if (!D.on || D.tool !== 'select') return false;
      const id = hitAnnotation(ctx.view, sx, sy);
      if (!id) return false;
      D.selected = id;
      D.drag = ctx.view.screenToGeo(sx, sy);
      fillInput();
      return true;
    },
    dragTo: (sx, sy) => {
      const g = ctx.view.screenToGeo(sx, sy);
      moveAnnotation(D.selected, g.lat - D.drag.lat, g.lon - D.drag.lon);
      D.drag = g;
    },
    drop: () => { moveAnnotation(D.selected, 0, 0, true); D.drag = null; },
  };
}

/* ==== renderDrawBar ==== 下の帯：道具・色・記号 */
export function renderDrawBar() {
  $('drawBar').classList.toggle('hidden', !D.on);
  $('drawBtn').classList.toggle('active', D.on);
  if (!D.on) return;
  $('drawTools').innerHTML = [['select', '選択'], ...Object.entries(DRAW_TYPES)].map(([k, l]) => `<button type="button" class="btn sm${D.tool === k ? ' active' : ''}" data-dtool="${k}">${l}</button>`).join('')
    + (D.tool === 'mark' ? Object.entries(MARKS).map(([k, m]) => `<button type="button" class="btn sm${D.mark === k ? ' active' : ''}" data-dmark="${k}">${m}</button>`).join('') : '');
  $('drawColors').innerHTML = Object.entries(DRAW_COLORS).map(([k, c]) => `<button type="button" class="swatch${D.color === k ? ' active' : ''}" data-dcolor="${k}" style="background:${c}" aria-label="${k}"></button>`).join('');
  $('drawDone').classList.toggle('hidden', !(D.tool === 'line' || D.tool === 'arrow'));
}

/* ==== bindDraw ==== c：{ view, snapAt, requestDraw } */
export function bindDraw(c) {
  ctx = c;
  $('drawBtn').addEventListener('click', () => { D.on = !D.on; if (!D.on) { finishDraft(); D.selected = null; } else setTool(D.tool); renderDrawBar(); emit('draw'); });
  $('drawBar').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.dtool) setTool(b.dataset.dtool);
    if (b.dataset.dmark) { D.mark = b.dataset.dmark; renderDrawBar(); }
    if (b.dataset.dcolor) { D.color = b.dataset.dcolor; if (D.selected) updateAnnotation(D.selected, { color: D.color }); if (D.draft) D.draft.color = D.color; renderDrawBar(); ctx.requestDraw(); }
    if (b.id === 'drawDone') { finishDraft(); hint('確定しました。続けて新しい線を描けます'); ctx.requestDraw(); }
    if (b.id === 'drawDel') { if (D.draft) D.draft = null; else if (D.selected) { removeAnnotation(D.selected); D.selected = null; } ctx.requestDraw(); }
    if (b.id === 'drawClose') { D.on = false; finishDraft(); D.selected = null; renderDrawBar(); emit('draw'); }
  });
  $('drawText').addEventListener('change', () => {
    const a = findAnnotation(D.selected);
    if (a?.type === 'text' && $('drawText').value.trim()) updateAnnotation(a.id, { text: $('drawText').value.trim() });
    if (a?.type === 'circle' && Number($('drawText').value) > 0) updateAnnotation(a.id, { r: Number($('drawText').value) });
  });
}
