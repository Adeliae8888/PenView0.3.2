/* ==== icp.js ==== F-16 の ICP に似たテンキー（ユーザー依頼 2026-11-26）。タッチ端末で数字・座標の欄を押すと画面下に出る
 * 対象：input[type=number]（数字）と input[data-kp="coord"]（座標）。OS のキーボードは出さない（inputmode="none"）
 * 入力はスクラッチパッドに貯め、ENTR で欄に入れて change を出す（data-kp-enter="#ボタン" があればそのボタンも押す）
 * 座標：LAT 行 → ENTR → LNG 行 → ENTR。空の LAT で 2＝N・8＝S、空の LNG で 4＝W・6＝E（他の数字なら N／E を補う）
 *       B/E キーで方位／距離の2行に切り替え、ABC で OS のキーボードへ（地点名・MGRS 用） */
import { state } from './state.js';

const TARGET = 'input[type="number"], input[data-kp="coord"]';
const SUB = { 1: 'T-ILS', 2: 'ALOW', 3: '', 4: 'STPT', 5: 'CRUS', 6: 'TIME', 7: 'MARK', 8: 'FIX', 9: 'A-CAL', 0: 'M-SEL' };
const HEMI = { 2: 'N', 8: 'S', 4: 'W', 6: 'E' };
const MAX_LEN = 14;
const BRG_DIGITS = 3;      // B/E の方位は3桁（000〜359）。3桁目で距離の行へ進む
const RNG_MAX_LEN = 5;     // 距離 nm（例 120.5）
let el = null;
const k = { input: null, mode: 'num', lines: [''], labels: [''], row: 0 };

/* ==== icpEnabled ==== 設定 icpKeypad（既定 ON）かつ指で操作する端末 */
export function icpEnabled() {
  return state.settings.icpKeypad !== false && !!globalThis.matchMedia?.('(pointer: coarse)').matches;
}

function keyHtml(key, cls = '') {
  if (key === 'RCL') return `<button type="button" class="icp-key ${cls} bs" data-icp="RCL" aria-label="1文字消す（RCL）"><small>RCL</small><span>⌫</span></button>`;   // バックスペース（2026-11-29）
  const hemi = { 2: 'N', 4: 'W', 6: 'E', 8: 'S' }[key];
  const sub = SUB[key] !== undefined ? `<small>${hemi ? `<b>${hemi}</b> ` : ''}${SUB[key]}</small>` : '';
  return `<button type="button" class="icp-key ${cls}" data-icp="${key}">${sub}<span>${key}</span></button>`;
}

/* ==== ensure ==== 初回にテンキーの部品を作る */
function ensure() {
  if (el) return el;
  el = document.createElement('div');
  el.className = 'icp hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'テンキー（ICP）');
  el.innerHTML = `<div class="icp-head"><span class="icp-title"></span><button type="button" class="icp-close" data-icp="close" aria-label="閉じる">×</button></div>
    <div class="icp-ded"></div>
    <div class="icp-grid">${['1', '2', '3'].map((x) => keyHtml(x)).join('')}${keyHtml('RCL', 'fn')}
      ${['4', '5', '6'].map((x) => keyHtml(x)).join('')}${keyHtml('ENTR', 'fn enter')}
      ${['7', '8', '9'].map((x) => keyHtml(x)).join('')}<button type="button" class="icp-key fn" data-icp="alt"></button>
      <button type="button" class="icp-key fn" data-icp="left"></button>${keyHtml('0')}${keyHtml('.')}<button type="button" class="icp-key fn" data-icp="abc">ABC</button></div>`;
  el.addEventListener('pointerdown', (e) => e.preventDefault());   // 欄のフォーカスを奪わない
  el.addEventListener('click', (e) => { const key = e.target.closest('[data-icp]')?.dataset.icp; if (key) press(key); });
  document.body.appendChild(el);
  return el;
}

/* ==== setMode ==== 数字（1行）／座標（LAT・LNG）／B/E（BRG・RNG） */
function setMode(mode) {
  k.mode = mode;
  k.lines = mode === 'num' ? [''] : ['', ''];
  k.labels = { num: [''], coord: ['LAT', 'LNG'], be: ['BRG', 'RNG'] }[mode];
  el.classList.toggle('be', mode === 'be');
  k.row = 0;
  el.querySelector('[data-icp="alt"]').textContent = mode === 'num' ? 'CLR' : mode === 'coord' ? 'B/E' : 'LAT';
  el.querySelector('[data-icp="left"]').textContent = mode === 'num' ? '−' : 'CLR';
  el.querySelector('[data-icp="abc"]').classList.toggle('hidden', mode === 'num');
  render();
}

/* ==== pretty ==== 表示用：座標の数字に ° ′ ″ を補う（入れる値は数字のまま） */
export function prettyAngle(buf, isLat, format = state.settings.coordFormat) {
  const m = buf.match(/^([NSEW]?)(\d*)(\.?\d*)$/);
  if (!m || m[3]) return buf;
  const [, h, digits] = m;
  const d = isLat ? 2 : 3;
  if (digits.length <= d) return `${h}${digits}`;
  const deg = digits.slice(0, d);
  const rest = digits.slice(d);
  if (format === 'DD') return `${h}${deg}.${rest}°`;
  if (format === 'DMS') return `${h}${deg}°${rest.slice(0, 2)}′${rest.length > 2 ? `${rest.slice(2, 4)}${rest.length > 4 ? `.${rest.slice(4)}` : ''}″` : ''}`;
  return `${h}${deg}°${rest.slice(0, 2)}${rest.length > 2 ? `.${rest.slice(2)}` : ''}′`;
}

/* ==== beShown ==== B/E の表示：方位は「045°」、距離は「30nm」 */
function beShown(v, i) {
  if (!v) return '';
  return i === 0 ? `${v}${v.length === BRG_DIGITS ? '°' : ''}` : `${v}nm`;
}

/* ==== render ==== DED 風の表示：今の行を * * で囲む。B/E は上にブルズアイの名前と入れる値（045/30） */
function render() {
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const head = k.mode === 'be' ? `<div class="icp-behead">${esc(state.settings.bullseye?.name || 'BULL')} から　磁方位 / 距離　<b>${esc(beValue() || '---/--')}</b></div>` : '';
  el.querySelector('.icp-ded').innerHTML = head + k.lines.map((v, i) => {
    const shown = k.mode === 'coord' ? prettyAngle(v, i === 0) : k.mode === 'be' ? beShown(v, i) : v;
    const act = i === k.row;
    return `<div class="icp-line${act ? ' act' : ''}"><b>${k.labels[i]}</b><span>${act ? '*' : '&nbsp;'}${esc(shown) || '&nbsp;'}${act ? '*' : '&nbsp;'}</span></div>`;
  }).join('');
}

/* ==== beValue ==== B/E の入れる値「045/30」（方位は3桁にそろえる）。方位が無ければ空 */
function beValue() {
  const [b, r] = k.lines;
  return b ? `${b.padStart(BRG_DIGITS, '0')}/${r}` : '';
}

/* ==== typeBe ==== B/E：方位は数字3桁まで（360 以上は受け付けない）、3桁で距離へ。距離は数字と小数点 */
function typeBe(key) {
  const v = k.lines[k.row];
  if (k.row === 0) {
    if (!/\d/.test(key) || v.length >= BRG_DIGITS || Number(v + key) * 10 ** (BRG_DIGITS - 1 - v.length) >= 360) return;
    k.lines[0] = v + key;
    if (k.lines[0].length === BRG_DIGITS) k.row = 1;
  } else {
    if (v.length >= RNG_MAX_LEN || (key === '.' && v.includes('.'))) return;
    k.lines[1] = v + key;
  }
  render();
}

/* ==== typeKey ==== 数字・小数点・符号を今の行へ（座標の行頭は半球） */
function typeKey(key) {
  if (k.mode === 'be') { typeBe(key); return; }
  let v = k.lines[k.row];
  if (v.length >= MAX_LEN) return;
  if (k.mode === 'coord' && v === '' && /\d/.test(key)) {
    const h = HEMI[key];
    const ok = k.row === 0 ? (h === 'N' || h === 'S') : (h === 'E' || h === 'W');
    v = ok ? h : (k.row === 0 ? 'N' : 'E') + key;
  } else if (key === '.' && v.includes('.')) return;
  else if (key === '−') v = v.startsWith('-') ? v.slice(1) : `-${v}`;
  else v += key;
  k.lines[k.row] = v;
  render();
}

/* ==== press ==== キー1つ */
function press(key) {
  if (key === 'close') { closeIcp(); return; }
  if (key === 'abc') { toKeyboard(); return; }
  if (key === 'ENTR') { enter(); return; }
  if (key === 'RCL') {
    if (k.lines[k.row]) k.lines[k.row] = k.lines[k.row].slice(0, -1); else if (k.row > 0) k.row -= 1;
    render();
    return;
  }
  const label = el.querySelector(`[data-icp="${key}"]`)?.textContent;
  if (key === 'alt') { if (label === 'CLR') { k.lines[k.row] = ''; render(); } else setMode(label === 'B/E' ? 'be' : 'coord'); return; }
  if (key === 'left') { if (label === 'CLR') { k.lines[k.row] = ''; render(); } else typeKey('−'); return; }
  typeKey(key);
}

/* ==== enter ==== ENTR：座標・B/E は1行目なら次の行へ、最後の行なら欄に入れる */
function enter() {
  if (k.mode !== 'num' && k.row === 0) {
    if (k.lines[0]) { k.row = 1; render(); } else closeIcp();
    return;
  }
  const value = k.mode === 'num' ? k.lines[0] : k.mode === 'be' ? beValue() : `${k.lines[0]} ${k.lines[1]}`;
  const input = k.input;
  if (input && (k.mode !== 'num' ? k.lines[1] : value !== '')) {
    input.value = value.replace(/^-$/, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const go = input.dataset.kpEnter && document.querySelector(input.dataset.kpEnter);
    const next = nextField(input);
    closeIcp();
    go?.click();
    next?.focus();   // B/E の方位のあとは距離の欄へ（開き直す）
    return;
  }
  closeIcp();
}

/* ==== nextField ==== data-kp-next="選択子"：ENTR（Enter）のあとに移る欄（同じ行の中から探す。B/E の方位 → 距離） */
export function nextField(input) {
  const sel = input?.dataset?.kpNext;
  return sel ? input.closest('tr, .dol-row, .row')?.querySelector(sel) || null : null;
}

/* ==== toKeyboard ==== ABC：この欄だけ OS のキーボードで入力する */
function toKeyboard() {
  const input = k.input;
  closeIcp();
  if (!input) return;
  input.dataset.kpOff = '1';
  input.setAttribute('inputmode', 'text');
  input.blur();
  setTimeout(() => input.focus(), 0);
}

/* ==== openIcp ==== 欄に合わせて開く（題は欄のラベルか placeholder） */
export function openIcp(input) {
  ensure();
  k.input = input;
  const label = input.closest('label')?.childNodes[0]?.textContent?.trim() || input.getAttribute('aria-label') || input.placeholder || '';
  el.querySelector('.icp-title').textContent = label;
  setMode(input.dataset.kp === 'coord' ? 'coord' : 'num');
  el.classList.remove('hidden');
  input.classList.add('icp-target');
  input.scrollIntoView?.({ block: 'start' });   // テンキー（画面の半分）の下に隠れないように
}

export function closeIcp() {
  if (!el) return;
  el.classList.add('hidden');
  unlock(k.input);
  k.input?.classList.remove('icp-target');
  k.input?.blur();
  k.input = null;
}

export function icpOpen() { return !!el && !el.classList.contains('hidden'); }

/* ==== lock / unlock ==== テンキーで入れる間は欄を読み取り専用にする（inputmode="none" だけでは Android で OS のキーボードが出ることがある。2026-11-29 実機） */
function lock(input) {
  input.setAttribute('inputmode', 'none');
  if (!input.readOnly) { input.readOnly = true; input.dataset.kpRo = '1'; }
}

function unlock(input) {
  if (input?.dataset.kpRo) { input.readOnly = false; delete input.dataset.kpRo; }
}

/* ==== bindIcp ==== 押す前に OS のキーボードを止め（読み取り専用＋inputmode="none"）、フォーカスで開く。ABC を押した欄は離れたら元に戻す */
export function bindIcp() {
  const hit = (e) => e.target instanceof HTMLInputElement && e.target.matches(TARGET) && !e.target.dataset.kpOff && icpEnabled();
  document.addEventListener('pointerdown', (e) => { if (hit(e)) lock(e.target); }, true);
  document.addEventListener('focusin', (e) => { if (hit(e)) { lock(e.target); openIcp(e.target); } });
  document.addEventListener('keydown', (e) => {   // PC のキーボード：B/E の方位で Enter → 距離へ
    const next = e.key === 'Enter' && nextField(e.target);
    if (next) { e.preventDefault(); e.target.dispatchEvent(new Event('change', { bubbles: true })); next.focus(); next.select?.(); }
  });
  document.addEventListener('focusout', (e) => {
    const t = e.target;
    if (t === k.input) closeIcp();   // ほかを押した（テンキーのキーはフォーカスを奪わない）
    if (t instanceof HTMLInputElement && t.dataset.kpOff) { delete t.dataset.kpOff; t.removeAttribute('inputmode'); }
  });
}
