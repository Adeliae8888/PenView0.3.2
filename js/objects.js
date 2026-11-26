/* ==== objects.js ==== TAC のオブジェクト（TAC 1版目）：SOL＝静的／DOL＝動的。計算と保存だけ（画面は ui-objects.js、描画は obj-render.js）
 * 形：{ id, kind:'static'|'dynamic', type, side, name, desc（種類の自由入力 例 SA-6）, lat, lon, rings:[{r nm, color}]（最大3）, status（動的のみ） }
 * 保存：'tacObjects' */
import { load, save } from './store.js';
import { emit } from './state.js';
import { destination, toTrue } from './geo.js';

const KEY = 'tacObjects';
export const OBJ_KINDS = { static: '静的（SOL）', dynamic: '動的（DOL）' };
export const OBJ_TYPES = { aircraft: '航空機', sam: 'SAM／対空', ship: '艦船', ground: '地上部隊', point: '地点', target: '目標', mark: 'MARK' };
export const OBJ_SIDES = { hostile: '敵', friendly: '味方', unknown: '不明', neutral: '中立', none: 'なし（地点など）' };
export const OBJ_STATUS = ['ACTIVE', 'ASLEEP', 'DOWN', 'DESTROYED'];
export const RING_COLORS = { red: '赤', yellow: '黄', blue: '青', green: '緑' };
export const MAX_RINGS = 3;
const MAX_RING_NM = 500;
const NAME_MAX = 16;
const list = [];
const uid = () => `ob${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function objects(kind = null) { return kind ? list.filter((o) => o.kind === kind) : list; }
export function findObject(id) { return list.find((o) => o.id === id) || null; }

export async function loadObjects() {
  const saved = await load(KEY, []);
  list.splice(0, list.length, ...(Array.isArray(saved) ? saved.map(normalizeObject) : []));
  emit('objects');
}

const persist = () => { save(KEY, list); emit('objects'); };

/* ==== normalizeRings ==== 半径が正の数のものだけ、最大3つ。色は赤・黄・青・緑（既定 赤） */
export function normalizeRings(rings) {
  return (Array.isArray(rings) ? rings : [])
    .map((g) => ({ r: Number(g?.r), color: RING_COLORS[g?.color] ? g.color : 'red' }))
    .filter((g) => Number.isFinite(g.r) && g.r > 0 && g.r <= MAX_RING_NM)
    .slice(0, MAX_RINGS);
}

/* ==== normalizeObject ==== 足りない項目を既定値で補う。状態は動的だけが持つ（新しい動的は 赤い円があれば ACTIVE、なければ ASLEEP） */
export function normalizeObject(o) {
  const type = OBJ_TYPES[o.type] ? o.type : 'point';
  const side = OBJ_SIDES[o.side] ? o.side : (type === 'point' ? 'none' : 'unknown');
  const x = {
    id: o.id || uid(), kind: o.kind === 'dynamic' ? 'dynamic' : 'static', type, side,
    name: String(o.name || '').trim().slice(0, NAME_MAX) || OBJ_TYPES[type], desc: String(o.desc || '').trim().slice(0, NAME_MAX),
    lat: Number(o.lat), lon: Number(o.lon), rings: normalizeRings(o.rings),
  };
  if (x.kind === 'dynamic') x.status = OBJ_STATUS.includes(o.status) ? o.status : (x.rings.some((g) => g.color === 'red') ? 'ACTIVE' : 'ASLEEP');
  return x;
}

/* ==== addObject ==== 位置が無いものは入れない。追加したオブジェクトを返す */
export function addObject(o) {
  const x = normalizeObject({ ...o, id: null });
  if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon)) return null;
  list.push(x);
  persist();
  return x;
}

/* ==== updateObject ==== 項目を直す（静的⇔動的の入れ替えも。状態は動的になったときに補う） */
export function updateObject(id, patch) {
  const i = list.findIndex((o) => o.id === id);
  if (i < 0) return null;
  const merged = { ...list[i], ...patch, id };
  if (merged.kind !== 'dynamic') delete merged.status;
  list[i] = normalizeObject(merged);
  persist();
  return list[i];
}

export function removeObject(id) {
  const i = list.findIndex((o) => o.id === id);
  if (i >= 0) { list.splice(i, 1); persist(); }
}

/* ==== beToGeo ==== ブルズアイからの磁方位・距離 → 位置 */
export function beToGeo(bull, magBrg, distNm, variation) {
  return destination(bull, toTrue(Number(magBrg) || 0, variation), Math.max(0, Number(distNm) || 0));
}

/* ==== markObject ==== MARK：その位置に動的の × を即置き（名前は MK1, MK2 …） */
export function markObject(geo) {
  const n = list.filter((o) => o.type === 'mark').length + 1;
  return addObject({ kind: 'dynamic', type: 'mark', side: 'unknown', name: `MK${n}`, lat: geo.lat, lon: geo.lon });
}

/* ==== mergeObjects ==== 読込：同じ id は上書き、無いものは追加 */
export function mergeObjects(items) {
  (Array.isArray(items) ? items : []).forEach((o) => {
    const x = normalizeObject(o);
    if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon)) return;
    const i = list.findIndex((y) => y.id === x.id);
    if (i >= 0) list[i] = x; else list.push(x);
  });
  persist();
}
