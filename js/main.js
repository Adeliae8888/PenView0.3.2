/* ==== main.js ==== 起動と全体の配線：設定読込 → データ読込 → 地図構築 → UI 結線 → Service Worker 登録 */
import { renderDolList, bindDolList } from './ui-dol.js';
import { bindRec, recMez } from './ui-rec.js';
import { bindPlayback, startPlayback, trailSvg } from './ui-playback.js';
import { state, on, emit, loadSettings, currentVariation, updateSettings, SETTINGS_KEY } from './state.js';
import { setStoreErrorHandler, requestPersistence, saveLater } from './store.js';
import { createProjection } from './projection.js';
import { createView, attachGestures } from './map-view.js';
import { buildGeoLayer, applyGeoVisibility, drawOverlay, scaleBar, hitTest, nearPoints } from './map-render.js';
import { bindUi, renderDataPanel, renderTopBar, renderInfo, renderSettings, renderCursor, renderPickList, showBanner, renderDemoBar } from './ui.js';
import { setManualOwn, resumeGps, gpsDiagnosis } from './gps.js';
import { loadAircraft } from './aircraft.js';
import { loadRoutes, activeRoute } from './route.js';
import { loadUserPoints, setPointSources } from './points.js';
import { navContext, onOwnUpdate, validityWindow } from './nav.js';
import { loadNavData, navIndex, airacExpired, navItems as navItemsOf } from './navdata.js';
import { buildNavGeo, drawNavOverlay, navHits, navNearPoints, navCatalogPoints, officialHides } from './nav-render.js';
import { now } from './clock.js';
import { bindNavUi, renderNavOverlays } from './ui-nav.js';
import { renderRouteTab, bindRouteTab, renderLogTab } from './ui-route.js';
import { renderAircraftTab, bindAircraftTab, renderPointsTab, bindPointsTab, bindUserPointEditor } from './ui-data.js';
import { renderProcTab, bindProcTab, fillFromMap } from './ui-proc.js';
import { loadProcedures } from './procedures.js';
import { loadAipRunways } from './aip-import.js';
import { procSvg, bindLabelDrag, bumpProcContext, syncProcRoutes } from './proc-wire.js';
import { initAndroid } from './android.js';
import { rulerOn, toggleRuler, rulerTap, rulerGrab, rulerDrag, rulerDrop, rulerSvg } from './ruler.js';
import { loadCharts, chartsLayerSvg } from './charts.js';
import { loadAnnotations } from './annotations.js';
import { bindCharts, renderChartsList } from './ui-charts.js';
import { bindDraw, drawSvg, drawHandlers } from './ui-draw.js';
import { bindPrint, printSvg, printHandlers } from './ui-print.js';
import { loadObjects, objects, findObject, advanceObjects, objectsOverridden } from './objects.js';
import { loadHooks, dropDeadHooks, refOfHit } from './hooks.js';
import { hooksSvg } from './hook-render.js';
import { beginLabels } from './label-place.js';
import { bindHooks, hook2Handlers, hook2Pending, hookCtx, renderHookTab, bindHookTab, cancelHook2 } from './ui-hooks.js';
import { bindStrip, renderStrip, renderStripSettings, fitMapCtrl } from './ui-strip.js';
import { objectsSvg, objNearPoints } from './obj-render.js';
import { mezIds } from './mez.js';
import { bindIcp } from './icp.js';
import { setInputFormat } from './coords.js';
import { bindObjects, renderSolTab, renderDolTab, bindObjTab, refreshMez, objTabEditing } from './ui-objects.js';

const $ = (id) => document.getElementById(id);
const DATA_FILES = ['land', 'airspace', 'airports', 'navaids', 'obstacles'];
let view;
let lastHits = null;
let drawPending = false;
let gestureActive = false;          // 指・ボタン操作中は地図を回さない（指の下で地図が回るのを防ぐ）
let openTab = 'route';
const TABS = {
  route: [renderRouteTab, bindRouteTab], log: [renderLogTab, null], aircraft: [renderAircraftTab, bindAircraftTab],
  points: [renderPointsTab, bindPointsTab], proc: [renderProcTab, bindProcTab],
  sol: [renderSolTab, bindObjTab], dol: [renderDolTab, bindObjTab], hook: [renderHookTab, bindHookTab],
};
const WIDE_SCALE = 1.0;              // px/km 未満を「広域」とする
const NAVGEO_REFRESH_MS = 60000;      // SUP/NOTAM の有効期間で区域を出し入れするため1分ごとに作り直す
let proj;
let win = { start: Date.now(), end: Date.now() };
let navGeoKey = '';

async function loadData() {
  const results = await Promise.all(DATA_FILES.map((name) => fetch(`data/${name}.json`).then((r) => {
    if (!r.ok) throw new Error(`${name}.json ${r.status}`);
    return r.json();
  })));
  DATA_FILES.forEach((name, i) => { state.data[name] = name === 'land' ? results[i] : results[i].items; });
}

/* ==== requestDraw ==== 描画は1フレームに1回へまとめる */
function requestDraw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    $('geo').setAttribute('transform', view.transform());
    $('navgeo').setAttribute('transform', view.transform());
    // 広域ではルート線（TACAN 以外）を隠す
    $('map').classList.toggle('zoom-wide', view.scale < WIDE_SCALE);
    const hides = officialHides(state.settings);
    beginLabels();
    drawOverlay($('overlay'), view, state, currentVariation().value, navContext(), { navSvg: drawNavOverlay(view, state, win) + procSvg(view), hideObstacles: hides.obstacles, objSvg: trailSvg(view) + objLayerSvg() + hookLayerSvg(), topSvg: drawSvg(view, state.settings.layers.draw) + printSvg(view) + rulerSvg(view, currentVariation().value, state.cursor) });
    const bar = scaleBar(view);
    $('scaleBar').style.width = `${bar.px}px`;
    $('scaleLabel').textContent = `${bar.nm} nm`;
    const c = view.center();
    $('compassNeedle').setAttribute('transform', `rotate(${view.screenAngle(c.lat, c.lon, 0).toFixed(1)})`);
  });
}

/* ==== objLayerSvg ==== TAC オブジェクトの層（レイヤー OFF なら空）。選択中は枠、MEZ 警報中は赤い円を強調 */
function objLayerSvg() {
  if (!state.settings.layers.objects) return '';
  return objectsSvg(view, objects(), { selected: state.selection?.objId || null, warn: mezIds(), t: now() });
}

/* ==== onObjMove ==== 動く DOL が進んだ（毎秒）：A-DOL・DOL タブの値と地図を直す（入力中の欄は作り直さない） */
function onObjMove() {
  renderDolList();
  const tab = $('tab-dol');
  if (openTab === 'dol' && $('dataSheet').classList.contains('open') && !tab?.contains(document.activeElement)) renderTab();
  requestDraw();
}

/* ==== hookLayerSvg ==== Hook・2点 Hook（TAC のときだけ） */
function hookLayerSvg() {
  if (state.settings.mode !== 'TAC') return '';
  return hooksSvg(view, hookCtx(), currentVariation().value, { pendingFirst: hook2Pending(), cursor: state.cursor });
}

/* ==== objHits ==== 画面の (sx,sy) の近くの TAC オブジェクト（レイヤー OFF なら無し） */
function objHits(sx, sy, radius) {
  return state.settings.layers.objects ? objNearPoints(view, objects(), sx, sy, radius) : [];
}

/* ==== applyOrientation ==== ◎ ON は自機を中央に固定。向き：track＝航跡（Track）を上（針路不明・静止中は North-up）／north＝真北を上／free＝回さない */
function applyOrientation() {
  if (gestureActive) return;
  const own = state.own;
  const following = state.settings.follow && Number.isFinite(own.lat);
  const orient = state.settings.orient || (state.settings.follow ? 'track' : 'north');
  if (orient !== 'free') {
    const ref = following ? own : view.center();
    const upBearing = orient === 'track' && following && Number.isFinite(own.trk) ? own.trk : 0;
    // 画面上の向きを測って、その分だけ回す（図法の子午線収束も自動で吸収）
    const angle = view.screenAngle(ref.lat, ref.lon, upBearing);
    if (Math.abs(angle) > 0.05) view.setRotation(view.rot - angle);
  }
  if (following) view.centerOn(own.lat, own.lon);
}

/* ==== データシート（ルート・ログ・機体・ポイント・共有） ==== */
function renderTab() {
  if (!$('dataSheet').classList.contains('open')) return;
  document.querySelectorAll('#dataSheet [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === openTab)));
  Object.keys(TABS).forEach((k) => $(`tab-${k}`).classList.toggle('hidden', k !== openTab));
  TABS[openTab][0]($(`tab-${openTab}`));
}

const TAC_TABS = ['sol', 'dol', 'hook'];
let lastTacTab = 'dol';

/* ==== openSheet ==== データシートを開く。tacOnly＝TAC の OBJ ボタンから（SOL・DOL・HOOK のタブだけ出す） */
function openSheet(tab = openTab, tacOnly = false) {
  openTab = tab;
  if (TAC_TABS.includes(tab)) lastTacTab = tab;
  $('dataSheet').classList.toggle('tac-tabs', tacOnly || ($('dataSheet').classList.contains('tac-tabs') && TAC_TABS.includes(tab)));
  $('settingsSheet').classList.remove('open');
  $('infoSheet').classList.remove('open');
  $('dataSheet').classList.add('open');
  renderTab();
}

function bindDataSheet() {
  Object.entries(TABS).forEach(([k, [, bind]]) => bind?.($(`tab-${k}`), renderTab));
  document.querySelectorAll('#dataSheet [data-tab]').forEach((b) => b.addEventListener('click', () => openSheet(b.dataset.tab)));
  $('routeBtn').addEventListener('click', () => {
    const sheet = $('dataSheet');
    if (sheet.classList.contains('open') && !sheet.classList.contains('tac-tabs')) { sheet.classList.remove('open'); return; }
    sheet.classList.remove('tac-tabs');
    openSheet(TAC_TABS.includes(openTab) ? 'route' : openTab);
  });
  // TAC：右の列の OBJ で SOL・DOL・HOOK を直接開く（ROUTE を通らない。2026-11-29 ユーザー依頼）
  $('tacSheetBtn').addEventListener('click', () => {
    const sheet = $('dataSheet');
    if (sheet.classList.contains('open') && sheet.classList.contains('tac-tabs')) { sheet.classList.remove('open'); return; }
    openSheet(lastTacTab, true);
  });
}

/* ==== followAnchor ==== 追従中は自機の画面位置を拡大縮小の中心にする（追従が外れない） */
function followAnchor() {
  return state.settings.follow && Number.isFinite(state.own.lat) ? view.geoToScreen(state.own.lat, state.own.lon) : null;
}

/* ==== measureInsets ==== 上部バーの高さ（グリッドのラベルを隠さないため） */
function measureInsets() {
  view.insetTop = document.querySelector('.topbar').getBoundingClientRect().bottom;
}

function rememberView() {
  const c = view.center();
  state.settings.view = { lat: c.lat, lon: c.lon, scale: view.scale };
  saveLater(SETTINGS_KEY, () => state.settings, 1000);
}

/* ==== refreshNavGeo ==== 読み込みデータの区域・線を、表示グループと有効期間の時間帯で作り直す */
function refreshNavGeo(force = false) {
  win = validityWindow();
  const minute = (t) => Math.floor(t / NAVGEO_REFRESH_MS);
  const key = JSON.stringify([navIndex().map((r) => r.group + r.importedAt), state.settings.mode, Object.entries(state.settings.layers).filter(([k]) => k.startsWith('nd:')), minute(win.start), minute(win.end)]);
  if (force || key !== navGeoKey) {
    navGeoKey = key;
    buildNavGeo($('navgeo'), proj, state.settings, win);
  }
  applyGeoVisibility($('geo'), state.settings, officialHides(state.settings).airspace);
  const t = now();
  const expired = navIndex().filter((r) => airacExpired(r, t));
  $('airacChip').classList.toggle('hidden', !expired.length);
  if (expired.length) $('airacChip').textContent = `AIRAC 期限切れ ${expired.length} 件`;
}

/* ==== mergeOfficialNavaids ==== 公式 NAVAID のチャンネルを OpenAIP の同じ局に補う（OpenAIP に無い場合） */
function mergeOfficialNavaids() {
  const byId = new Map(navItemsOf('aip-navaid').map((it) => [it.n, it]));
  state.data.navaids.forEach((n) => { const o = byId.get(n.ident); if (o && !n.ch && o.a.CH) n.ch = o.a.CH; });
}

function refreshCatalog() {
  mergeOfficialNavaids();
  const known = new Set([...state.data.navaids.map((n) => n.ident), ...state.data.airports.map((a) => a.icao)]);
  setPointSources({ waypoints: navCatalogPoints(known) });
  bumpProcContext();
}

function selectHit(hit, geo) {
  state.selection = hit ? { lat: hit.lat, lon: hit.lon, name: hit.name, pointId: hit.pointId, elev: hit.elev, objId: hit.objId, userId: hit.userId } : geo;
  state.cursor = { lat: state.selection.lat, lon: state.selection.lon };
  renderCursor();
  renderInfo(lastHits);
  requestDraw();
}

/* ==== snapAt ==== ルーラーの端点：画面の (sx,sy) から設定の範囲（rulerSnapPx）内で一番近い点に吸い付く。無ければその位置 */
function snapAt(sx, sy) {
  const hit = snapHit(sx, sy);
  return hit ? { lat: hit.lat, lon: hit.lon, name: hit.name } : view.screenToGeo(sx, sy);
}

/* ==== snapHit ==== 吸い付く範囲で一番近いもの（点・オブジェクト・TAC では自機とブルズアイも）。無ければ null */
function snapHit(sx, sy) {
  const radius = Number(state.settings.rulerSnapPx) || 0;
  if (radius <= 0) return null;
  const near = [...nearPoints(view, state, sx, sy, navContext(), radius), ...navNearPoints(view, state, sx, sy, win, radius), ...objHits(sx, sy, radius), ...tacRefHits(sx, sy, radius)];
  near.sort((a, b) => a.d - b.d);
  return near[0] || null;
}

/* ==== tacRefHits ==== TAC の吸い付き候補：自機とブルズアイ（参照つき＝動けば追従） */
function tacRefHits(sx, sy, radius) {
  if (state.settings.mode !== 'TAC') return [];
  const own = state.own;
  const bull = state.settings.bullseye;
  const cand = [...(Number.isFinite(own.lat) ? [{ lat: own.lat, lon: own.lon, name: 'OWN', ref: { kind: 'own' } }] : []), { lat: bull.lat, lon: bull.lon, name: bull.name || 'BULL', ref: { kind: 'bull' } }];
  return cand.map((c) => { const p = view.geoToScreen(c.lat, c.lon); return { ...c, d: Math.hypot(p.x - sx, p.y - sy) - 4 }; }).filter((c) => c.d < radius);
}

/* ==== snapRef ==== 2点 Hook の端点：吸い付いたもの（オブジェクト・自機・ブルズアイは参照、点は固定）か、その位置 */
function snapRef(sx, sy) {
  const hit = snapHit(sx, sy);
  const geo = view.screenToGeo(sx, sy);
  return refOfHit(hit || { lat: geo.lat, lon: geo.lon, name: 'PT' });
}

/* ==== rulerHandlers ==== 地図操作のうちルーラーが受け持つ分（端点を置く・つかむ・動かす） */
function rulerHandlers() {
  return {
    onAnyTap: (sx, sy) => { if (!rulerTap(snapAt(sx, sy))) return false; requestDraw(); return true; },
    grab: (sx, sy) => { if (!rulerGrab(view, sx, sy)) return false; requestDraw(); return true; },
    dragTo: (sx, sy) => { rulerDrag(snapAt(sx, sy)); requestDraw(); },
    drop: () => { rulerDrop(); requestDraw(); },
  };
}

/* ==== toolHandlers ==== 地図の道具（印刷の枠・書き込み・ルーラー）：タップは順に聞き、つかんだ道具にドラッグを渡す（0.3.0） */
function toolHandlers() {
  const tools = [printHandlers(), drawHandlers(), hook2Handlers(), rulerHandlers()];
  let active = null;
  return {
    onAnyTap: (sx, sy) => tools.some((t) => t.onAnyTap?.(sx, sy)),
    grab: (sx, sy) => { active = tools.find((t) => t.grab?.(sx, sy)) || null; return !!active; },
    dragTo: (sx, sy) => { active?.dragTo(sx, sy); requestDraw(); },
    drop: () => { active?.drop(); active = null; requestDraw(); },
  };
}

/* ==== printSource ==== 印刷：地図と同じ描画に要るもの（アプリの CSS・NAV データ・手順・書き込み） */
async function printSource() {
  const css = await fetch('./css/app.css').then((r) => r.text()).catch(() => '');
  const hides = officialHides(state.settings);
  return {
    css, state, nav: navContext(), variation: currentVariation().value, hideObstacles: hides.obstacles, hideOpenAip: hides.airspace,
    navSvg: (v, st) => drawNavOverlay(v, st, win),
    navGeo: (pproj) => { const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); buildNavGeo(g, pproj, state.settings, win); return g.innerHTML; },
    procSvg: (v) => procSvg(v),
    annoSvg: (v) => drawSvg(v, true),
  };
}

/* ==== handleTap ==== 地点カーソル＋オプション（PC はクリック、タッチは長押し）。近くに複数あればリストで選ぶ */
function handleTap(sx, sy) {
  const geo = view.screenToGeo(sx, sy);
  const nav = navContext();
  lastHits = hitTest(view, state, sx, sy, geo, nav);
  const extra = navHits(view, state, sx, sy, geo, win);
  const seen = new Set();
  lastHits.near = [...objHits(sx, sy), ...lastHits.near, ...extra.near].sort((a, b) => a.d - b.d).filter((h) => !seen.has(h.label) && seen.add(h.label));
  lastHits.airspaces = [...lastHits.airspaces, ...extra.areas];
  $('dataSheet').classList.remove('open');
  $('settingsSheet').classList.remove('open');
  if (lastHits.near.length >= 2) { renderPickList(lastHits.near.slice(0, 8), geo, (hit) => selectHit(hit, geo)); return; }
  selectHit(lastHits.near[0], geo);
}

function wireEvents() {
  view.onChange(() => { requestDraw(); rememberView(); });
  attachGestures($('map'), view, {
    onTap: handleTap,
    onLongPress: handleTap,
    // スワイプ：◎ の中央固定を外し、Track-up ならその時の向きのまま止める（◎ を押すまで戻らない）
    onUserMove: () => {
      gestureActive = true;
      if (state.settings.follow) updateSettings({ follow: false, orient: state.settings.orient === 'north' ? 'north' : 'free' });
    },
    // 2本指の回転：向きは手動に（◎ の中央固定は保つ）
    onUserRotate: () => { gestureActive = true; if (state.settings.orient !== 'free') updateSettings({ orient: 'free' }); },
    onGestureEnd: () => { if (gestureActive) { gestureActive = false; applyOrientation(); } },
    onPoint: (sx, sy) => { state.cursor = view.screenToGeo(sx, sy); renderCursor(); if (rulerOn() || hook2Pending()) requestDraw(); },
    zoomAnchor: followAnchor,
    ...toolHandlers(),
  });
  $('rulerBtn').addEventListener('click', () => { $('rulerBtn').classList.toggle('active', toggleRuler()); requestDraw(); });
  on('own', (own) => { onOwnUpdate(own); applyOrientation(); renderDataPanel(); refreshMez(); renderStrip(); requestDraw(); });
  // SOL・DOL の一覧で直したときは一覧を作り直さない（方位から距離へ移る間に入力が消えないように）
  on('objects', () => { if (!objectsOverridden()) dropDeadHooks(findObject);   // 再生中（REC）は今の Hook を消さない
    refreshMez(); renderStrip(); renderDolList(); if (!objTabEditing()) renderTab(); requestDraw(); });
  on('objmove', onObjMove);
  on('hooks', () => { renderDataPanel(); renderStrip(); if (openTab === 'hook') renderTab(); requestDraw(); });
  on('route', () => { bumpProcContext(); syncProcRoutes(); renderDataPanel(); renderNavOverlays(); renderTab(); refreshNavGeo(); requestDraw(); });
  on('navdata', () => { refreshCatalog(); refreshNavGeo(true); if (syncProcRoutes()) emit('route'); requestDraw(); });
  on('proc', () => { bumpProcContext(); if (syncProcRoutes()) emit('route'); requestDraw(); });   // 手順の作図を直したら、それを使う手順（TRANSITION 等）・ルートの点も直す
  on('toEditor', (text) => { if (fillFromMap(text)) openSheet('proc'); });
  bindLabelDrag($('map'), requestDraw);
  $('compass').addEventListener('click', () => updateSettings({ follow: false, orient: 'north' }));
  setInterval(() => { refreshNavGeo(); requestDraw(); }, NAVGEO_REFRESH_MS);
  on('alert', renderNavOverlays);
  setInterval(() => { advanceObjects(); renderNavOverlays(); renderDataPanel(); recMez(refreshMez()); renderStrip(); }, 1000);   // 動く DOL は毎秒 DR 位置へ
  on('tick', () => { renderDataPanel(); requestDraw(); });
  on('demo', renderDemoBar);
  on('charts', () => { const g = $('geo').querySelector('.charts-layer'); if (g) g.innerHTML = chartsLayerSvg(proj); renderChartsList(); requestDraw(); });
  on('draw', requestDraw);
  on('gpsStatus', (st) => { if (st === 'denied' || st === 'insecure') showBanner(`GPS 不可：${gpsDiagnosis()}`); renderTopBar(); renderDataPanel(); if ($('settingsSheet').classList.contains('open')) renderSettings(); });
  on('selection', () => { renderInfo(lastHits); requestDraw(); });
  on('settings', () => {
    setInputFormat(state.settings.coordFormat);
    if (state.settings.mode !== 'TAC') cancelHook2();
    renderStrip(); renderDolList();
    if ($('settingsSheet').classList.contains('open')) renderStripSettings();
    renderTopBar();
    renderDataPanel();
    fitMapCtrl();
    refreshNavGeo();
    refreshMez();
    applyOrientation();
    if (state.selection) renderInfo(lastHits);
    requestDraw();
  });
  window.addEventListener('resize', () => { measureInsets(); view.resize(); renderStrip(); fitMapCtrl(); });
}

/* ==== bindTacUi ==== TAC の画面の結線（オブジェクト・Hook・下の帯） */
function bindTacUi() {
  bindObjects();
  bindHooks({ snapRef, requestDraw });
  bindStrip();
  bindDolList((o) => selectHit({ lat: o.lat, lon: o.lon, name: o.name, objId: o.id }));
  bindPlayback({ requestDraw });
  bindRec(startPlayback);
}

async function boot() {
  setStoreErrorHandler((what, error) => {
    console.error(what, error);
    showBanner(`保存に失敗しました（${what}）。設定は再起動で失われる可能性があります`);
  });
  requestPersistence();
  document.title = `${self.APP_NAME} ${self.APP_VERSION}`;
  document.querySelectorAll('[data-app-ver]').forEach((el) => { el.textContent = `${self.APP_NAME} ${self.APP_VERSION}`; });   // 設定・管理の一番上に小さく
  await loadSettings();
  await Promise.all([loadAircraft(), loadRoutes(), loadUserPoints(), loadNavData(), loadProcedures(), loadAipRunways()]);
  const s = state.settings;
  proj = createProjection();
  view = createView($('map'), proj);
  measureInsets();
  view.resize();
  view.setScale(s.view.scale);
  view.centerOn(s.view.lat, s.view.lon);
  $('dataPanel').innerHTML = '<div class="dp-empty">地図データ読込中…</div>';
  try {
    await loadData();
  } catch (error) {
    showBanner(`地図データを読み込めませんでした（${error.message}）`);
  }
  setPointSources({ airports: state.data.airports, navaids: state.data.navaids, routePoints: () => activeRoute()?.points || [] });
  buildGeoLayer($('geo'), proj, state.data);
  await Promise.all([loadCharts(), loadAnnotations(), loadObjects(), loadHooks()]);
  refreshCatalog();
  refreshNavGeo(true);
  syncProcRoutes();
  bindUi({
    zoom: (f) => {
      const a = followAnchor() || { x: view.width / 2, y: view.height / 2 };
      view.zoomAt(f, a.x, a.y);
    },
    center: () => view.center(),
    goTo: (p) => { state.settings.follow = false; view.centerOn(p.lat, p.lon); renderTopBar(); },
    redraw: requestDraw,
  });
  bindNavUi({ openSheet });
  bindCharts({ goTo: (p) => { state.settings.follow = false; view.centerOn(p.lat, p.lon); renderTopBar(); } });
  bindDraw({ view, snapAt, requestDraw });
  bindPrint({ view, requestDraw, source: printSource, version: self.APP_VERSION || '' });
  bindTacUi();
  bindIcp();
  bindUserPointEditor();
  setInputFormat(s.coordFormat);
  bindDataSheet();
  wireEvents();
  emit('charts');   // 起動時に読んだ背景地図を地図へ
  renderNavOverlays();
  if (s.manualOwn) setManualOwn(s.manualOwn.lat, s.manualOwn.lon);
  resumeGps();   // 前回 GPS を受信していたら再開（手動位置より後＝GPS が優先）
  renderTopBar();
  renderDataPanel();
  renderStrip(); renderDolList();
  applyOrientation();
  requestDraw();
  initAndroid();
  document.body.dataset.ready = 'true';
}

boot();

/* ==== Service Worker ==== オフライン起動の要 */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((error) => {
      showBanner(`オフライン機能を有効にできませんでした（${error.message}）`);
    });
  });
}
