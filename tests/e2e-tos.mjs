// 2026-11-27 TOS の要求 GS：node tests/e2e-tos.mjs <URL> <スクリーンショット出力dir>
// TAC の地点カーソルで STPT に TOS → 帯の NEXT TOS・DEST TOS（GS 改行 TOS、速く＝赤・遅く＝黄）／ログの TOS・要求GS／NAV パネルの GS
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('dialog', (d) => d.accept());
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]');
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, ' ') || '', sel);
const ev = (fn, a) => page.evaluate(fn, a);

// ルート RJAH → HUC 360/40 → RJSN（機体なし）
await page.click('#routeBtn');
await page.click('[data-tab="route"]');
await page.click('[data-ract="new"]');
for (const [txt, alt] of [['RJAH'], ['RJSN'], ['HUC 360/40', 25000]]) {
  await page.fill('[data-add-input="points"]', txt);
  if (alt) await page.fill('[data-add-alt="points"]', String(alt));
  await page.click('[data-add="points"]');
}
await page.click('[data-close="dataSheet"]');
// 自機を STPT1 の南 30nm に、GS 400 で北へ（模擬飛行の時計で TOS を決める）
const plan = await ev(async () => {
  const r = (await import('/js/route.js')).activeRoute();
  const geo = await import('/js/geo.js');
  const { now, formatClock } = await import('/js/clock.js');
  const start = geo.destination(r.points[1], 180, 30);
  (await import('/js/gps.js')).startSim({ lat: start.lat, lon: start.lon, trk: 0, gs: 400, alt: 25000 });
  const hhmmss = (ms) => formatClock(ms).replace(/[:ZL]/g, '');
  return { stpt1: { lat: r.points[1].lat, lon: r.points[1].lon }, tosNext: hhmmss(now() + 6 * 60000), tosDest: hhmmss(now() + 3 * 3600000) };
});
await page.waitForTimeout(800);
await ev(async () => (await import('/js/gps.js')).stopSim());
await page.click('[data-mode="TAC"]');
// TAC：地図で STPT1 を選び TOS を入れる
await ev(async (p) => { const { state, emit } = await import('/js/state.js'); const r = (await import('/js/route.js')).activeRoute(); state.selection = { lat: p.lat, lon: p.lon, name: r.points[1].name, pointId: r.points[1].id }; emit('selection'); }, plan.stpt1);
await page.waitForTimeout(300);
check('TAC の地点カーソル（STPT）に TOS の欄', await page.locator('#tosInput').count() === 1);
await page.fill('#tosInput', '99');
await page.click('#tosSetBtn');
check('読めない TOS は入れない', (await text('#infoStatus')).includes('HHMMSS'));
await page.fill('#tosInput', plan.tosNext);
await page.click('#tosSetBtn');
await page.waitForTimeout(300);
const tos1 = await ev(async () => (await import('/js/route.js')).activeRoute().points[1].tos);
check('TOS が STPT に入る', tos1 === plan.tosNext, `${tos1}`);
await ev(async (v) => { const m = await import('/js/route.js'); m.activeRoute().points.at(-1).tos = v; m.saveRoutes(); (await import('/js/state.js')).emit('route'); }, plan.tosDest);
// 帯の欄 5・6 を NEXT TOS・DEST TOS に
await ev(async () => (await import('/js/state.js')).updateSettings({ tacStrip: ['ownBe', 'trk', 'gs', 'alt', 'nextTos', 'destTos'] }));
await page.waitForTimeout(1200);
const slot = (i) => page.evaluate((n) => { const b = document.querySelector(`#tacStrip [data-slot="${n}"]`); return { html: b.querySelector('span').innerHTML, cls: b.className, text: b.innerText.replace(/\s+/g, ' ') }; }, i);
const n5 = await slot(4);
const n6 = await slot(5);
check('帯 NEXT TOS：GS 改行 TOS hh:mm:ss', /^GS \d+<br>TOS \d\d:\d\d:\d\d$/.test(n5.html), n5.html);
check('NEXT：30nm を約 6 分 → 要求 GS 約 300（今 400 だと 30 秒以上早い＝黄）', /GS (29\d|30\d|31\d)/.test(n5.text) && n5.cls.includes('lv-early'), `${n5.text} ${n5.cls}`);
check('DEST：ルート沿いを 3 時間 → 早い＝黄', /GS \d+/.test(n6.text) && n6.cls.includes('lv-early'), n6.text);
await ev(async (v) => { const m = await import('/js/route.js'); m.activeRoute().points[1].tos = v; m.saveRoutes(); (await import('/js/state.js')).emit('route'); }, (() => { const d = new Date(Date.now() + 3 * 60000); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}`; })());
await page.waitForTimeout(1200);
const n5b = await slot(4);
check('TOS を早めると要求 GS が上がり、30 秒以上遅い＝赤', n5b.cls.includes('lv-late'), `${n5b.text} ${n5b.cls}`);
// 今の GS のまま着く時刻に TOS を合わせる → ±10 秒以内＝緑
const hms = (ms) => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}${String(d.getUTCSeconds()).padStart(2, '0')}`; };
const onMs = await ev(async () => { const { state } = await import('/js/state.js'); const r = (await import('/js/route.js')).activeRoute(); const d = (await import('/js/tos.js')).distAlong(r, null, state.own, r.activeIdx); return Date.now() + d / state.own.gs * 3600000; });
await ev(async (v) => { const m = await import('/js/route.js'); m.activeRoute().points[1].tos = v; m.saveRoutes(); (await import('/js/state.js')).emit('route'); }, hms(onMs));
await page.waitForTimeout(1200);
const n5c = await slot(4);
check('ずれ ±10 秒以内＝緑', n5c.cls.includes('lv-on'), `${n5c.text} ${n5c.cls}`);
await ev(async () => (await import('/js/state.js')).updateSettings({ tacStrip: ['ownBe', 'trk', 'gs', 'alt', 'tos', 'destTos'] }));
await page.waitForTimeout(1200);
const n5d = await slot(4);
check('帯の TOS とのずれは「TOS ERR」と表記', /^TOS ERR/.test(n5d.text), n5d.text);
await ev(async () => (await import('/js/state.js')).updateSettings({ tacStrip: ['ownBe', 'trk', 'gs', 'alt', 'nextTos', 'destTos'] }));
await page.screenshot({ path: `${outDir}/tos1_strip.png` });
// ログ
await page.click('#routeBtn');
await page.click('[data-tab="log"]');
const log = await text('#tab-log');
check('ログに TOS・要求GS の列と値', log.includes('TOS') && log.includes('要求GS') && /\d\d:\d\d:\d\dZ \d+/.test(log), log.slice(0, 200));
await page.screenshot({ path: `${outDir}/tos2_log.png` });
await page.click('[data-close="dataSheet"]');
// NAV パネル
await page.click('[data-mode="NAV"]');
await page.waitForTimeout(1200);
const panel = await text('#dataPanel');
check('NAV パネル：ETA の行と DEST の行に要求 GS', /ETA .*GS \d+/.test(panel) && /DEST .*GS \d+/.test(panel), panel);
await page.screenshot({ path: `${outDir}/tos3_nav.png` });

// D-TOS（2026-11-29）：ルート設定で全部の TOS を一括でずらす（オリジナル基準）
const toses = () => ev(async () => (await import('/js/route.js')).activeRoute().points.map((p) => p.tos).filter(Boolean));
const orig = await toses();
const sh = (t, sec) => { const v = (((Number(t.slice(0, 2)) * 3600 + Number(t.slice(2, 4)) * 60 + Number(t.slice(4, 6) || 0) + sec) % 86400) + 86400) % 86400; return [v / 3600 | 0, (v / 60 | 0) % 60, v % 60].map((n) => String(n).padStart(2, '0')).join(''); };
await page.click('#routeBtn');
await page.click('[data-tab="route"]');
check('ルート設定に D-TOS の行', await page.locator('.dtos-row').count() === 1 && (await text('#dtosVal')) === '±0:00', await text('.dtos-row'));
await page.click('[data-dtos="60"]');
await page.click('[data-dtos="10"]');
await page.waitForTimeout(200);
let now1 = await toses();
check('+1:00 と +0:10 → 全部の TOS が +1:10', (await text('#dtosVal')) === '+1:10' && now1.every((t, i) => t === sh(orig[i], 70)), `${orig} → ${now1}`);
await page.fill('#dtosIn', '-30');
await page.click('#dtosSet');
await page.waitForTimeout(200);
now1 = await toses();
check('SET −0:30 → オリジナルから −0:30（積み重ならない）', (await text('#dtosVal')) === '−0:30' && now1.every((t, i) => t === sh(orig[i], -30)), `${now1}`);
await page.fill('#dtosIn', '99');
await page.click('#dtosSet');
check('読めない D-TOS は入れない', (await text('#dtosStatus')).includes('MMSS'));
await page.click('[data-dtos="0"]');
await page.waitForTimeout(200);
check('0 → 元の TOS に戻る', JSON.stringify(await toses()) === JSON.stringify(orig) && (await text('#dtosVal')) === '±0:00', `${await toses()}`);
await page.click('[data-dtos="60"]');
await page.waitForTimeout(200);
await page.screenshot({ path: `${outDir}/tos4_dtos.png` });
await page.click('[data-dtos="0"]');
await page.click('[data-close="dataSheet"]');

console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
