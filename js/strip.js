/* ==== strip.js ==== TAC 2版目：画面下の帯（ユーザーが選んだ項目を並べる。ForeFlight の下の帯のようなもの。2026-11-27 ユーザー依頼）
 * 項目の定義と値の計算だけ（画面は ui-strip.js）。値はすべて文字。分からないときは --- */
import { tosLevel } from './tos.js';
import { formatBearing, toMagnetic, distanceNm } from './geo.js';
import { formatBe, formatLatLon } from './coords.js';
import { formatClock, formatDuration } from './clock.js';
import { measureBr, formatBr } from './hooks.js';
import { formatElapsed } from './mez.js';

export const STRIP_MIN = 4;
export const STRIP_MAX = 8;
export const STRIP_DEFAULT = ['ownBe', 'trk', 'gs', 'alt', 'hook', 'threat'];   // TAC パネルの内容（OWN B/E・TRK・GS・ALT）＋HOOK・THREAT

/* 項目：key → [帯の見出し, 一覧での説明, グループ] */
export const STRIP_ITEMS = {
  gs: ['GS', '対地速度 kt', '自機'], alt: ['ALT', 'GPS 高度 ft', '自機'], trk: ['TRK', '航跡（磁）', '自機'],
  ownBe: ['OWN B/E', '自機の B/E', '自機'], bull: ['BULL', 'ブルズアイの名前と座標', '自機'], pos: ['POS', '自機の座標', '自機'], clock: ['TIME', '時刻', '自機'],
  next: ['NEXT', 'NEXT の名前', '航法'], nextBr: ['NEXT BR', 'NEXT への磁方位/距離', '航法'], nextEte: ['NEXT ETE', 'NEXT までの ETE', '航法'],
  nextEta: ['NEXT ETA', 'NEXT の ETA', '航法'], destEta: ['DEST ETA', '目的地の ETA', '航法'], destEte: ['DEST ETE', '目的地までの ETE', '航法'],
  xtk: ['XTK', '横ずれ nm', '航法'], tos: ['TOS ERR', 'NEXT の TOS とのずれ（早い −／遅い +）', '航法'],
  nextTos: ['NEXT TOS', 'NEXT の TOS に合わせる GS と TOS', '航法'], destTos: ['DEST TOS', '目的地の TOS に合わせる GS と TOS', '航法'],
  est: ['EST', '推定燃料 lb', '燃料'], bingoMargin: ['>BINGO', 'BINGO までの余裕（EST − BINGO）', '燃料'],
 hook: ['HOOK', 'Hook の対象と BR', 'TAC'], hookBe: ['HOOK B/E', 'Hook の対象の B/E', 'TAC'], threat: ['THREAT', '一番近い脅威と BR', 'TAC'], mez: ['MEZ', 'MEZ の状態と経過', 'TAC'],
  sel: ['SEL', '選んだ点への BR', 'TAC'], elapsed: ['T/O+', '離陸からの経過', '時間'], stopwatch: ['SW', 'ストップウォッチ（タップで開始/停止/0）', '時間'],
};

/* ==== normalizeStrip ==== 保存値 → 4〜8 個の既知の項目（足りなければ既定で補う） */
export function normalizeStrip(list) {
  if (!Array.isArray(list)) return [...STRIP_DEFAULT];
  const known = list.filter((k) => STRIP_ITEMS[k]).slice(0, STRIP_MAX);
  const fill = STRIP_DEFAULT.concat(Object.keys(STRIP_ITEMS)).filter((k) => !known.includes(k));
  while (known.length < STRIP_MIN) known.push(fill.shift());
  return known;
}

/* ==== nearestThreat ==== 一番近い脅威：敵の SAM か赤い円を持つもの。DOWN・DESTROYED は除く。{ o, m } か null */
export function nearestThreat(own, list, variation) {
  if (!Number.isFinite(own?.lat)) return null;
  const threats = list.filter((o) => o.side === 'hostile' && !['DOWN', 'DESTROYED'].includes(o.status)
    && (o.type === 'sam' || o.rings.some((g) => g.color === 'red')));
  let best = null;
  threats.forEach((o) => { const d = distanceNm(own, o); if (!best || d < best.d) best = { o, d }; });
  return best ? { o: best.o, m: measureBr(own, best.o, variation) } : null;
}

const num = (v, d = 0) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const or = (v, s = '---') => (v === null || v === undefined || v === '' ? s : String(v));
const lb = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : '---');

/* ==== ownValue ==== 自機・時間の項目 */
function ownValue(key, e) {
  const own = e.own || {};
  if (key === 'gs') return or(num(own.gs));
  if (key === 'alt') return or(num(own.alt));
  if (key === 'trk') return Number.isFinite(own.trk) ? `${formatBearing(toMagnetic(own.trk, e.variation))}°` : '---';
  if (key === 'ownBe') return Number.isFinite(own.lat) ? formatBe(own, e.bullseye, e.variation) : '---/--';
  if (key === 'bull') return e.bullseye ? `${e.bullseye.name && e.bullseye.name !== 'BULL' ? `${e.bullseye.name} ` : ''}${formatLatLon(e.bullseye.lat, e.bullseye.lon, e.coordFormat)}` : '---';   // 欄名が BULL なので名前が BULL なら省く
  if (key === 'pos') return Number.isFinite(own.lat) ? formatLatLon(own.lat, own.lon, e.coordFormat) : '---';
  if (key === 'clock') return formatClock(e.t);
  if (key === 'elapsed') return e.takeoffAt ? formatElapsed((e.t - e.takeoffAt) / 1000) : '--:--';
  if (key === 'stopwatch') return formatElapsed((e.stopwatchMs || 0) / 1000);
  return null;
}

/* ==== navValue ==== 航法・燃料の項目（ルートが無ければ ---） */
function navValue(key, e) {
  const l = e.live;
  if (!l) return '---';
  if (key === 'next') return or(l.target?.name);
  if (key === 'nextBr') return formatBr(Number.isFinite(l.dist) ? { brg: l.brg, nm: l.dist } : null);
  if (key === 'nextEte') return formatDuration(l.ete);
  if (key === 'nextEta') return formatClock(l.eta);
  if (key === 'destEta') return l.destName ? formatClock(l.destEta) : formatClock(l.eta);
  if (key === 'destEte') return formatDuration(l.destName ? l.destEte : l.ete);
  if (key === 'xtk') return Number.isFinite(l.xtk) ? `${Math.abs(l.xtk).toFixed(1)}${l.xtk > 0 ? 'R' : 'L'}` : '---';
  if (key === 'tos') return Number.isFinite(l.tosDelta) ? `${l.tosDelta > 0 ? '+' : '−'}${formatElapsed(Math.abs(l.tosDelta))}` : '---';
  if (key === 'nextTos' || key === 'destTos') return tosText(key === 'nextTos' ? l.tosNext : l.tosDest);
  if (key === 'est') return lb(l.est);
  if (key === 'bingoMargin') return Number.isFinite(l.est) && Number.isFinite(e.bingo) ? lb(l.est - e.bingo) : '---';
  return '---';
}

/* ==== tosText ==== 「GS 420」改行「TOS 12:34:56」（ユーザー指定の形）。TOS が無ければ --- */
function tosText(x) {
  if (!x) return 'GS ---\nTOS --:--:--';
  const gs = Number.isFinite(x.req) ? Math.round(x.req) : '---';
  return `GS ${gs}\nTOS ${Number.isFinite(x.tos) ? formatClock(x.tos).replace(/[ZL]$/, '') : '--:--:--'}`;
}

/* ==== stripLevel ==== 欄の色：TOS とのずれ ±10 秒以内＝on（緑）、30 秒以上早い＝early（黄）、遅い＝late（赤）、ほかは白 */
export function stripLevel(key, e) {
  if (key === 'tos') return tosLevel(e.live?.tosDelta);
  if (key === 'nextTos') return e.live?.tosNext?.level || '';
  if (key === 'destTos') return e.live?.tosDest?.level || '';
  return '';
}

/* ==== tacValue ==== TAC の項目 */
function tacValue(key, e) {
  if (key === 'hook') return e.hook ? `${e.hook.name} ${e.hook.br}` : '---';
  if (key === 'hookBe') return e.hook?.target && !e.hook.target.hidden ? formatBe(e.hook.target, e.bullseye, e.variation) : '---/--';
  if (key === 'threat') return e.threat ? `${e.threat.o.name} ${formatBr(e.threat.m)}` : '---';
  if (key === 'mez') return e.mez?.length ? `${e.mez[0].name} ${formatElapsed((e.t - e.mez[0].since) / 1000)}` : 'CLR';
  if (key === 'sel') return e.sel && Number.isFinite(e.own?.lat) ? `${or(e.sel.name, 'PT')} ${formatBr(measureBr(e.own, e.sel, e.variation))}` : '---';
  return null;
}

/* ==== stripValue ==== 項目の値（文字）。e：{ own, variation, bullseye, coordFormat, t, takeoffAt, stopwatchMs, live, bingo, hook, threat, mez, sel } */
export function stripValue(key, e) {
  const group = STRIP_ITEMS[key]?.[2];
  if (!group) return '---';
  if (group === '航法' || group === '燃料') return navValue(key, e);
  return ownValue(key, e) ?? tacValue(key, e) ?? '---';
}
