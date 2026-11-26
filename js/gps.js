/* ==== gps.js ==== 自機位置の取得：GPS（端末の位置情報）／模擬飛行（PC での確認用）／手動設定 */
import { state, emit, updateSettings } from './state.js';
import { bearingTrue, distanceNm, destination, FT_PER_M, KT_PER_MPS } from './geo.js';

const STALE_MS = 5000;              // これ以上更新が無ければ LOST
const MIN_MOVE_NM = 0.01;           // 端末が針路を出さないとき、これ以上動いたら位置差から針路を出す
const MIN_SPEED_FOR_TRACK_KT = 2;
const SIM_STEP_MS = 1000;

let watchId = null;
let lastFix = null;
let simTimer = null;
let staleTimer = null;
const diag = { error: null, permission: null };   // 最後のエラー（code・message）と権限の状態（granted／prompt／denied）。設定の画面に出す（2026-11-26 実機で「GPS 不可」の原因が分からなかったため）
const ERR_TEXT = { 1: '権限がありません（PERMISSION_DENIED）', 2: '位置を取得できません（POSITION_UNAVAILABLE）', 3: '時間切れ（TIMEOUT）' };

function setOwn(patch) {
  Object.assign(state.own, patch, { time: Date.now() });
  emit('own', state.own);
}

function setStatus(status) {
  if (state.gpsStatus === status) return;
  state.gpsStatus = status;
  emit('gpsStatus', status);
}

/* ==== handleFix ==== 位置情報1回分。針路・速度が無い端末は前回位置との差から求める */
function handleFix(pos) {
  const c = pos.coords;
  const here = { lat: c.latitude, lon: c.longitude };
  let trk = Number.isFinite(c.heading) && c.speed > MIN_SPEED_FOR_TRACK_KT / KT_PER_MPS ? c.heading : null;
  let gs = Number.isFinite(c.speed) ? c.speed * KT_PER_MPS : null;
  if (lastFix) {
    const moved = distanceNm(lastFix, here);
    const hours = (pos.timestamp - lastFix.t) / 3600000;
    if (gs === null && hours > 0) gs = moved / hours;
    if (trk === null && moved > MIN_MOVE_NM) trk = bearingTrue(lastFix, here);
  }
  if (trk === null && Number.isFinite(state.own.trk)) trk = state.own.trk;
  lastFix = { ...here, t: pos.timestamp };
  setOwn({ ...here, trk, gs, alt: Number.isFinite(c.altitude) ? c.altitude * FT_PER_M : null, acc: c.accuracy, source: 'gps' });
  setStatus('ok');
}

/* ==== watchPermission ==== 位置情報の権限の状態を覚えておく（変わったら設定の画面を更新） */
function watchPermission() {
  navigator.permissions?.query({ name: 'geolocation' }).then((p) => {
    diag.permission = p.state;
    p.onchange = () => { diag.permission = p.state; emit('gpsStatus', state.gpsStatus); };
    emit('gpsStatus', state.gpsStatus);
  }).catch(() => {});
}

/* ==== onGpsError ==== 権限が無いときは受信をやめる（ボタンは「受信開始」に戻る）。時間切れ・取得できないときは受信を続ける */
function onGpsError(err) {
  diag.error = { code: err.code, message: err.message || '' };
  if (err.code === 1) {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    clearInterval(staleTimer);
    updateSettings({ gpsOn: false });
    setStatus('denied');
    emit('gpsStatus', 'denied');
    return;
  }
  setStatus('lost');
}

/* ==== startGps ==== 受信開始。https（または localhost）でないとブラウザが位置情報を出さない */
export function startGps() {
  diag.error = null;
  if (!globalThis.isSecureContext) { diag.error = { code: 0, message: 'insecure' }; setStatus('insecure'); return; }
  if (!('geolocation' in navigator)) { diag.error = { code: 0, message: 'no geolocation' }; setStatus('denied'); return; }
  stopSim();
  setStatus('acquiring');
  watchPermission();
  updateSettings({ gpsOn: true });
  watchId = navigator.geolocation.watchPosition(handleFix, onGpsError, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  clearInterval(staleTimer);
  staleTimer = setInterval(() => {
    if (state.gpsStatus === 'ok' && Date.now() - state.own.time > STALE_MS) setStatus('lost');
    emit('tick');
  }, 1000);
}

export function stopGps() {
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); updateSettings({ gpsOn: false }); }
  watchId = null;
  lastFix = null;
  clearInterval(staleTimer);
  setStatus('off');
}

export function isGpsOn() {
  return watchId !== null;
}

let simStep = null;

/* ==== startSim ==== 模擬飛行：1秒ごとに進める。step があればそれが次の状態を返す（ルートの自動飛行。null を返したら動かさない）、無ければ指定の針路・速度でまっすぐ */
export function startSim({ lat, lon, trk = 0, gs = 420, alt = 20000, step = null }) {
  stopGps();
  stopSim();
  simStep = step;
  setOwn({ lat, lon, trk, gs, alt, source: 'sim' });
  setStatus('sim');
  simTimer = setInterval(() => {
    const next = simStep ? simStep(state.own) : destination(state.own, state.own.trk, (state.own.gs * SIM_STEP_MS) / 3600000);
    if (next) setOwn(next);
  }, SIM_STEP_MS);
}

/* ==== setSimStep ==== 模擬飛行の進め方を替える（null＝今の針路・速度でまっすぐ。自動飛行を手で外したとき） */
export function setSimStep(step) {
  simStep = step;
}

export function updateSim(patch) {
  if (simTimer) setOwn(patch);
}

export function stopSim() {
  if (simTimer) { clearInterval(simTimer); simTimer = null; simStep = null; setStatus('off'); }
}

export function isSimOn() {
  return simTimer !== null;
}

/* ==== setManualOwn ==== GPS なしで自機位置を手で置く */
export function setManualOwn(lat, lon) {
  stopGps();
  stopSim();
  setOwn({ lat, lon, trk: null, gs: null, alt: null, source: 'manual' });
}

/* ==== gpsDiagnosis ==== 「GPS 不可」などのときの原因と直し方（設定の画面・帯に出す） */
export function gpsDiagnosis() {
  const e = diag.error;
  if (state.gpsStatus === 'insecure' || e?.message === 'insecure') {
    const where = location.protocol === 'content:' || location.protocol === 'file:' ? '端末のファイルとして開いています' : `${location.protocol}//${location.host}`;
    return `このページは https ではありません（${where}）。ブラウザは https のページにしか位置情報を出しません（確認も出さずに断ります）。GitHub Pages の https://〜 で開き、Chrome のメニュー →「アプリをインストール」（ホーム画面に追加）すると、以後はオフラインでも GPS が使えます`;
  }
  if (state.gpsStatus === 'denied' || e?.code === 1) {
    return 'ブラウザが位置情報を断りました。①Android の 設定 → アプリ → Chrome（ホーム画面のアプリなら同じく Chrome）→ 権限 → 位置情報 を「アプリの使用中のみ許可」、「正確な位置情報」を ON ②Chrome でこのページを開き、アドレスバー左の鍵 → 権限 → 位置情報 を「許可」 ③もう一度「GPS 受信開始」';
  }
  const perm = diag.permission ? `権限：${{ granted: '許可', prompt: '未確認（開始で確認が出ます）', denied: '拒否' }[diag.permission] || diag.permission}` : '';
  const err = e ? `最後のエラー：${ERR_TEXT[e.code] || e.message}` : '';
  return [perm, err].filter(Boolean).join(' · ');
}

/* ==== resumeGps ==== 前回 GPS を受信していたら、起動時に受信を再開する */
export function resumeGps() {
  if (state.settings.gpsOn) startGps();
  else watchPermission();
}
