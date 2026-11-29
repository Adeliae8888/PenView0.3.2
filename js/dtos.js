/* ==== dtos.js ==== D-TOS（2026-11-29 ユーザー決定）：ルートに入れた全部の TOS を一括でずらす
 * いつもオリジナルの TOS（tosOrig）を基準に ±秒。表示・計算に使う TOS（tos）＝ tosOrig ＋ route.dTos。何度変えても積み重ならない。0 で元に戻る
 * D-TOS が 0 でないときに1点の TOS を手で直したら、入れた値を tos に、tosOrig ＝ 入れた値 − D-TOS にする */

const DAY_SEC = 86400;
export const DTOS_MAX_SEC = 3 * 3600;   // ずらせる幅 ±3 時間

/* ==== clockSec ==== "HHMMSS"・"HHMM"・"HH:MM:SS" → その日の秒。読めなければ null */
export function clockSec(text) {
  const m = String(text || '').trim().match(/^(\d{1,2}):?(\d{2})(?::?(\d{2}))?$/);
  if (!m) return null;
  const [h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
  return h > 23 || mi > 59 || s > 59 ? null : h * 3600 + mi * 60 + s;
}

/* ==== shiftClock ==== 時刻の文字を sec ずらして "HHMMSS"（日をまたげば回る）。読めなければそのまま */
export function shiftClock(text, sec) {
  const base = clockSec(text);
  if (base === null) return text;
  const t = (((base + Math.round(sec)) % DAY_SEC) + DAY_SEC) % DAY_SEC;
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((n) => String(n).padStart(2, '0')).join('');
}

/* ==== parseDTos ==== 入力 "+130"・"-45"・"1:30"・"-0:10" → 秒（MMSS か M:SS、符号は任意）。読めなければ null */
export function parseDTos(text) {
  const m = String(text ?? '').trim().replace(/^＋/, '+').replace(/^[−–]/, '-').match(/^([+-]?)(?:(\d{1,3}):(\d{2})|(\d{1,5}))$/);
  if (!m) return null;
  let mi; let s;
  if (m[4] !== undefined) { const n = m[4].padStart(3, '0'); mi = Number(n.slice(0, -2)); s = Number(n.slice(-2)); } else { mi = Number(m[2]); s = Number(m[3]); }
  if (s > 59) return null;
  const v = (mi * 60 + s) * (m[1] === '-' ? -1 : 1);
  return Math.abs(v) <= DTOS_MAX_SEC ? v : null;
}

/* ==== formatDTos ==== 秒 → "+1:30"・"−0:10"・"±0:00" */
export function formatDTos(sec) {
  const v = Math.round(sec || 0);
  const a = Math.abs(v);
  const body = `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
  return v === 0 ? `±${body}` : `${v > 0 ? '+' : '−'}${body}`;
}

/* ==== applyDTos ==== ルート（本経路と代替）の全部の TOS を、オリジナル ＋ sec にする。範囲外は端で止める */
export function applyDTos(route, sec) {
  const v = Math.max(-DTOS_MAX_SEC, Math.min(DTOS_MAX_SEC, Math.round(sec || 0)));
  [...(route.points || []), ...(route.alternate || [])].forEach((p) => {
    if (!p.tos && !p.tosOrig) return;
    if (!p.tosOrig) p.tosOrig = p.tos;
    p.tos = v ? shiftClock(p.tosOrig, v) : p.tosOrig;
    if (!v) delete p.tosOrig;
  });
  route.dTos = v;
  return v;
}

/* ==== setPointTos ==== 1点の TOS を手で入れる（空で消す）。D-TOS 中はオリジナルも合わせる */
export function setPointTos(route, p, value) {
  const v = String(value || '').trim() || null;
  p.tos = v;
  if (v && route?.dTos) p.tosOrig = shiftClock(v, -route.dTos);
  else delete p.tosOrig;
}
