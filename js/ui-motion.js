/* ==== ui-motion.js ==== DOL の移動の欄（A-DOL・DOL タブ共通、2026-11-29）：方向（磁方位）・速度 kt・最後の位置からの経過
 * B/E の方位 → 距離 は2つそろってから1回だけ位置として入れる（方位だけで途中の位置を入れると速度の補完が狂うため） */
import { state, currentVariation } from './state.js';
import { esc } from './map-render.js';
import { updateObject, beToGeo } from './objects.js';
import { toMagnetic, toTrue, formatBearing } from './geo.js';
import { canMove, validSpeed, fixAge, formatAge, MOVE_MAX_KT } from './motion.js';
import { now } from './clock.js';

/* ==== mvFieldsHtml ==== 動ける DOL の欄：HDG（磁方位）・SPD kt・経過。動けない種類は空 */
export function mvFieldsHtml(o) {
  if (!canMove(o)) return '';
  const hdg = o.mv ? formatBearing(toMagnetic(o.mv.crs, currentVariation().value)) : '';
  const spd = o.mv ? Math.round(o.mv.spd) : '';
  return `<span class="mv-f"><label>HDG<input type="number" class="num3" min="0" max="359" inputmode="numeric" data-mvf="hdg" data-kp-next="[data-mvf=spd]" value="${esc(hdg)}" /></label>`
    + `<label>SPD<input type="number" class="num4" min="0" max="${MOVE_MAX_KT[o.type]}" inputmode="numeric" data-mvf="spd" value="${esc(spd)}" /></label>`
    + `<span class="mv-age">${esc(formatAge(fixAge(o, now())))}</span></span>`;
}

/* ==== applyMvFields ==== 行の HDG・SPD を入れる。SPD が上限を超える・HDG が読めないときは入れずに欄を赤く */
export function applyMvFields(row, id, type) {
  const h = row.querySelector('[data-mvf="hdg"]');
  const s = row.querySelector('[data-mvf="spd"]');
  const hdg = Number(h.value);
  const spd = Number(s.value);
  const okH = h.value !== '' && hdg >= 0 && hdg <= 360;   // 360＝北
  const okS = s.value !== '' && validSpeed({ type }, spd);
  h.classList.toggle('bad', !okH && s.value !== '' && spd > 0);
  s.classList.toggle('bad', s.value !== '' && !okS);
  if (s.value === '' || !okS || (spd > 0 && !okH)) return false;
  updateObject(id, { mv: { crs: toTrue(okH ? hdg % 360 : 0, currentVariation().value), spd } });
  return true;
}

/* ==== beFromRow ==== 行の B/E（brgSel・distSel の欄）→ 位置 */
function beFromRow(row, brgSel, distSel) {
  return beToGeo(state.settings.bullseye, row.querySelector(brgSel).value, row.querySelector(distSel).value, currentVariation().value);
}

/* ==== beCommit ==== B/E の欄を直したとき：方位なら、すぐ距離へ移るときは待つ（距離の確定か、距離から離れたときに入れる） */
export function beCommit(target, row, id, brgSel, distSel) {
  const apply = () => { delete row.dataset.bePending; const g = beFromRow(row, brgSel, distSel); if (Number.isFinite(g?.lat)) updateObject(id, { lat: g.lat, lon: g.lon }); };
  if (target.matches(distSel)) { apply(); return; }
  row.dataset.bePending = '1';
  setTimeout(() => { if (row.dataset.bePending && document.activeElement !== row.querySelector(distSel)) apply(); }, 0);
  const dist = row.querySelector(distSel);
  dist?.addEventListener('focusout', () => { if (row.dataset.bePending) apply(); }, { once: true });
}
