// TAC 2版目の画面検証：node tests/e2e-tac2.mjs <URL> <スクリーンショット出力dir>
// ・Hook：長押し（右クリック）→ HOOK → データパネルに BR と B/E・黄色い線／自機・対象を動かすと追従／DESTROYED で ---・削除で消える
// ・2点 Hook：2P → SAM とブルズアイ → 「SA6 → BULL」の線と BR／オブジェクトを動かすと追従／HOOK タブで × と全消去／再読込で残る／NAV では描かない
// ・下の帯：TAC で出る・NAV で出ない／欄を押して項目を選ぶ／設定で欄の数／ストップウォッチ／Hook・脅威の値
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };
const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const ready = async () => { await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 }); await page.waitForTimeout(500); };
await page.goto(url, { waitUntil: 'load' });
await ready();

const ev = (fn, arg) => page.evaluate(fn, arg);
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, ' ') || '', sel);
const geoAt = (x, y) => ev(async ([a, b]) => { const r = document.getElementById('map').getBoundingClientRect(); return { x: a - r.left, y: b - r.top }; }, [x, y]);
const screenOf = (lat, lon) => ev(async ([a, b]) => {
  // 地図の SVG 上の位置 → ページ座標（オブジェクトの記号の位置を探す）
  const g = document.querySelector(`#overlay [data-obj]`); void g; return null;
}, [lat, lon]);
void geoAt; void screenOf;
const objPos = (name) => ev((n) => {
  const el = [...document.querySelectorAll('#overlay .tobj')].find((g) => g.querySelector('text')?.textContent.startsWith(n));
  if (!el) return null;
  const r = el.querySelector('path').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, name);
async function press(x, y, pick = null) {
  await page.mouse.click(x, y, { button: 'right' });
  await page.waitForTimeout(300);
  if (await page.locator('#infoSheet [data-pick]').count()) {
    await (pick ? page.locator('#infoSheet [data-pick]', { hasText: pick }).first() : page.locator('#infoSheet [data-pick="raw"]')).click();
    await page.waitForTimeout(200);
  }
}
const setOwn = (lat, lon) => ev(async ([a, b]) => { (await import('/js/gps.js')).setManualOwn(a, b); }, [lat, lon]);

/* ---- 準備：TAC、自機、SAM（SA6・敵・赤い円 15nm）をブルズアイ 090/40 に ---- */
await page.click('[data-mode="TAC"]');
await ev(async () => {
  const { state, updateSettings } = await import('/js/state.js');
  updateSettings({ follow: false, orient: 'north', view: state.settings.view });
  const { addObject, beToGeo } = await import('/js/objects.js');
  const b = state.settings.bullseye;
  const p = beToGeo(b, 90, 40, -8);
  addObject({ kind: 'dynamic', type: 'sam', side: 'hostile', name: 'SA6', desc: 'SA-6', lat: p.lat, lon: p.lon, rings: [{ r: 15, color: 'red' }] });
});
await setOwn(36.35, 140.6);
await ev(async () => { const { state } = await import('/js/state.js'); const m = await import('/js/main.js').catch(() => null); void m; void state; });
// 地図の中心をブルズアイ付近へ（設定の view を変えて再読込しない＝ボタンで移動）
await ev(async () => { const { state } = await import('/js/state.js'); state.settings.follow = false; });
await page.evaluate(async () => {
  const { state } = await import('/js/state.js');
  document.getElementById('coordInput') && void 0;
  window.__bull = state.settings.bullseye;
});
check('下の帯：TAC で出る', await page.locator('#tacStrip:not(.hidden) .ts-slot').count() === 6, String(await page.locator('#tacStrip .ts-slot').count()));
check('2P ボタン：TAC で出る', await page.locator('#hook2Btn').isVisible());
/* ---- OBJ ボタン：ROUTE を通らずに SOL・DOL・HOOK（2026-11-29） ---- */
const visTabs = () => page.evaluate(() => [...document.querySelectorAll('#dataSheet [data-tab]')].filter((t) => t.offsetParent).map((t) => t.dataset.tab));
await page.click('#tacSheetBtn');
check('OBJ：DOL が開き、タブは SOL・DOL・HOOK だけ', JSON.stringify(await visTabs()) === '["sol","dol","hook"]' && !(await page.locator('#tab-dol.hidden').count()), JSON.stringify(await visTabs()));
await page.click('#dataSheet [data-tab="hook"]');
await page.click('[data-close="dataSheet"]');
await page.click('#tacSheetBtn');
check('OBJ：前に見たタブ（HOOK）で開く', !(await page.locator('#tab-hook.hidden').count()));
await page.click('#routeBtn');
check('ROUTE：全部のタブとルート', (await visTabs()).length === 8 && !(await page.locator('#tab-route.hidden').count()), JSON.stringify(await visTabs()));
await page.click('[data-close="dataSheet"]');
await page.waitForTimeout(400);   // シートが閉じ切るまで

/* ---- Hook ---- */
let sam = await objPos('SA6');
check('SAM が地図に見える', !!sam, JSON.stringify(sam));
await press(sam.x, sam.y, 'SA6');
check('地点カーソル（TAC）に HOOK', await page.locator('#infoSheet [data-act="hook"]').count() === 1);
await page.click('#infoSheet [data-act="hook"]');
await page.waitForTimeout(400);
let panel = await text('#tacStrip');
check('TAC パネルは帯に統合（パネルは隠れる）', !(await page.locator('#dataPanel').isVisible()));
check('帯に HOOK SA6 と BR', /HOOK SA6 \d{3}\/\d+(\.\d)?/.test(panel) && /OWN B\/E \d{3}\/\d+/.test(panel), panel);
check('自機から黄色い Hook の線', await page.locator('#overlay .hook1 .hook-line').count() === 1);
const br1 = panel.match(/SA6 (\d{3}\/[\d.]+)/)?.[1];
await setOwn(36.35, 140.9);
await page.waitForTimeout(400);
panel = await text('#tacStrip');
const br2 = panel.match(/SA6 (\d{3}\/[\d.]+)/)?.[1];
check('自機を動かすと BR が変わる', br1 && br2 && br1 !== br2, `${br1} → ${br2}`);
await ev(async () => { const { objects, updateObject, beToGeo } = await import('/js/objects.js'); const { state } = await import('/js/state.js'); const o = objects()[0]; const p = beToGeo(state.settings.bullseye, 100, 20, -8); updateObject(o.id, { lat: p.lat, lon: p.lon }); });
await page.waitForTimeout(400);
panel = await text('#tacStrip');
const br3 = panel.match(/SA6 (\d{3}\/[\d.]+)/)?.[1];
check('対象（DOL）を動かすと BR が変わる', br3 && br3 !== br2, `${br2} → ${br3}`);
await page.click('#tacStrip [data-slot="5"]');
await page.click('#stripPicker [data-pick="hookBe"]');
await page.waitForTimeout(200);
check('帯：HOOK B/E（対象の B/E）', /HOOK B\/E 100\/20/.test(await text('#tacStrip')), await text('#tacStrip'));
await ev(async () => (await import('/js/state.js')).updateSettings({ tacStripOn: false }));
await page.waitForTimeout(300);
panel = await text('#dataPanel');
check('帯を OFF：左下のパネルに戻り HOOK の行', await page.locator('#dataPanel').isVisible() && /HOOK SA6 \d{3}\/[\d.]+ B\/E 100\/20/.test(panel), panel);
await ev(async () => (await import('/js/state.js')).updateSettings({ tacStripOn: true, tacStrip: null }));
const strip = await text('#tacStrip');
check('下の帯：HOOK と THREAT の値', /HOOK SA6 \d{3}\//.test(strip) && /THREAT SA6 \d{3}\//.test(strip), strip);
await page.screenshot({ path: `${outDir}/t2_1_hook.png` });

/* ---- 2点 Hook：SAM → ブルズアイ（吸い付けるように SAM を 090/40 に戻す） ---- */
await ev(async () => { const { objects, updateObject, beToGeo } = await import('/js/objects.js'); const { state } = await import('/js/state.js'); const p = beToGeo(state.settings.bullseye, 90, 40, -8); updateObject(objects()[0].id, { lat: p.lat, lon: p.lon }); });
await page.waitForTimeout(300);
await page.click('#hook2Btn');
check('2P：1点目の案内', (await text('#hook2Status')).includes('1点目'));
sam = await objPos('SA6');
await page.mouse.click(sam.x, sam.y);
await page.waitForTimeout(200);
const bull = await ev(() => { const c = document.querySelector('#overlay .bull circle, #overlay .bull'); const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const st1 = await text('#hook2Status');
await page.mouse.click(bull.x, bull.y);
await page.waitForTimeout(400);
void st1;
let lbl = await ev(() => [...document.querySelectorAll('#overlay .hook2 .hook-lbl text')].map((t) => t.textContent));
check('2点 Hook：SA6 → BULL の線と BR', lbl.length === 1 && /^SA6 → BULL \d{3}\/40$/.test(lbl[0]), JSON.stringify(lbl));
check('2P：1本で道具が終わる', !(await page.locator('#hook2Btn.active').count()) && await page.locator('#hook2Status.hidden').count() === 1);
await ev(async () => { const { objects, updateObject, beToGeo } = await import('/js/objects.js'); const { state } = await import('/js/state.js'); const p = beToGeo(state.settings.bullseye, 100, 30, -8); updateObject(objects()[0].id, { lat: p.lat, lon: p.lon }); });
await page.waitForTimeout(400);
lbl = await ev(() => [...document.querySelectorAll('#overlay .hook2 .hook-lbl text')].map((t) => t.textContent));
check('2点 Hook：オブジェクトを動かすと追従', /^SA6 → BULL \d{3}\/30$/.test(lbl[0] || ''), JSON.stringify(lbl));
await page.screenshot({ path: `${outDir}/t2_2_hook2.png` });

/* ---- 読みの重なりを避ける（2026-11-29）：同じ2点の逆向き・ルーラーを重ねても読みが重ならない ---- */
const hcount = await ev(async () => { const h = await import('/js/hooks.js'); const p = h.hooks2()[0]; h.addHook2(p.b, p.a); h.addHook2(p.a, p.b); (await import('/js/state.js')).emit('hooks'); return h.hooks2().length; });
await page.waitForTimeout(400);
const boxes = await ev(() => [...document.querySelectorAll('#overlay .hook-lbl rect, #overlay .ruler-lbl rect')].map((r) => { const b = r.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }));
const crossing = boxes.some((p, i) => boxes.some((q, j) => j > i && p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]));
check('Hook・2点 Hook の読みは互いに重ならない', boxes.length >= hcount + 1 && !crossing, JSON.stringify(boxes.map((b) => b.map(Math.round))));
await page.screenshot({ path: `${outDir}/t2_8_labels.png` });
await ev(async () => { const h = await import('/js/hooks.js'); h.hooks2().slice(1).forEach((p) => h.removeHook2(p.id)); (await import('/js/state.js')).emit('hooks'); });
await page.waitForTimeout(300);

/* ---- DESTROYED で ---・削除で消える ---- */
await ev(async () => { const { objects, updateObject } = await import('/js/objects.js'); updateObject(objects()[0].id, { status: 'DESTROYED' }); });
await page.waitForTimeout(400);
panel = await text('#tacStrip');
check('DESTROYED：Hook は --- で線は隠れる', /HOOK SA6 ---\/--/.test(panel) && await page.locator('#overlay .hook1').count() === 0 && await page.locator('#overlay .hook2').count() === 0, panel);
await ev(async () => { const { objects, updateObject } = await import('/js/objects.js'); updateObject(objects()[0].id, { status: 'ACTIVE' }); });

/* ---- 再読込で残る ---- */
await page.waitForTimeout(600);
await page.reload({ waitUntil: 'load' });
await ready();
const kept = await ev(async () => { const h = await import('/js/hooks.js'); return { hook: !!h.hookTarget(), pairs: h.hooks2().length }; });
check('再読込で Hook・2点 Hook が残る', kept.hook && kept.pairs === 1, JSON.stringify(kept));

/* ---- HOOK タブ：× と全消去 ---- */
await page.click('#routeBtn');
await page.click('[data-tab="hook"]');
check('HOOK タブ：Hook と 2点 Hook の一覧', (await text('#tab-hook')).includes('OWN → SA6') && (await text('#tab-hook')).includes('SA6 → BULL'));
await page.screenshot({ path: `${outDir}/t2_3_hooktab.png` });
await page.click('#tab-hook [data-hk-del]');
await page.waitForTimeout(200);
check('HOOK タブ：× で 2点 Hook が消える', await ev(async () => (await import('/js/hooks.js')).hooks2().length) === 0);
await page.click('#tab-hook [data-hk-all]');
await page.waitForTimeout(200);
check('HOOK タブ：全部消す', await ev(async () => !(await import('/js/hooks.js')).hookTarget()));
await page.click('[data-close="dataSheet"]');

/* ---- 削除で Hook も消える ---- */
await ev(async () => { const { objects } = await import('/js/objects.js'); (await import('/js/hooks.js')).setHook({ kind: 'obj', id: objects()[0].id }); });
await page.waitForTimeout(200);
await ev(async () => { const { objects, removeObject } = await import('/js/objects.js'); removeObject(objects()[0].id); });
await page.waitForTimeout(300);
check('対象を削除すると Hook も消える', await ev(async () => !(await import('/js/hooks.js')).hookTarget()) && /HOOK ---/.test(await text('#tacStrip')));

/* ---- 下の帯：項目を選ぶ・欄の数・ストップウォッチ ---- */
await page.click('#tacStrip [data-slot="0"]');
await page.waitForTimeout(200);
check('欄をクリックで項目の一覧', await page.locator('#stripPicker:not(.hidden) [data-pick]').count() > 10);
await page.click('#stripPicker [data-pick="stopwatch"]');
await page.waitForTimeout(200);
check('欄 1 がストップウォッチに', (await text('#tacStrip [data-slot="0"]')).startsWith('SW 00:00'));
const tap = async () => { const b = await page.locator('#tacStrip [data-slot="0"]').boundingBox(); await page.touchscreen?.tap; await ev(() => { const el = document.querySelector('#tacStrip [data-slot="0"]'); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' })); }); void b; };
await tap();
await page.waitForTimeout(2300);
await tap();
const swRun = await text('#tacStrip [data-slot="0"]');
check('ストップウォッチ：タップで開始・停止', /SW 00:0[2-3]/.test(swRun) && await page.locator('#stripPicker.hidden').count() === 1, swRun);
await tap();
check('ストップウォッチ：もう一度で 0', (await text('#tacStrip [data-slot="0"]')).startsWith('SW 00:00'));
await ev(() => { const el = document.querySelector('#tacStrip [data-slot="1"]'); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })); });
await page.waitForTimeout(800);
check('タッチ：長押しで項目の一覧', await page.locator('#stripPicker:not(.hidden)').count() === 1);
await page.click('#stripPicker [data-pick-close]');
await page.click('#settingsBtn');
await page.selectOption('#stripCount', '8');
await page.waitForTimeout(300);
check('設定：欄の数 8', await page.locator('#tacStrip .ts-slot').count() === 8 && await page.locator('#stripSettings [data-strip-slot]').count() === 8);
await page.selectOption('#stripSettings [data-strip-slot="7"]', 'clock');
await page.waitForTimeout(200);
check('設定：欄 8 を TIME に', /TIME \d\d:\d\d:\d\d/.test(await text('#tacStrip [data-slot="7"]')));
await page.click('[data-close="settingsSheet"]');
await page.screenshot({ path: `${outDir}/t2_4_strip8.png` });

/* ---- DOL LIST 用の DOL・SOL（2026-11-29） ---- */
await setOwn(36.35, 140.6);
await ev(async () => { (await import('/js/objects.js')).addObject({ kind: 'dynamic', type: 'aircraft', side: 'hostile', name: 'BANDIT', lat: 44, lon: 150 }); (await import('/js/objects.js')).addObject({ kind: 'static', type: 'sam', side: 'hostile', name: 'FARSOL', lat: 30, lon: 128 }); });
await page.waitForTimeout(400);

/* ---- DOL LIST を常に出す（2026-11-29）：B/E を表示・その場で直す ---- */
const dl = await ev(async () => {
  const n = (await import('/js/objects.js')).objects('dynamic').length;
  const el = document.getElementById('dolList');
  const rows = [...el.querySelectorAll('.dol-row')].map((r) => ({ name: r.querySelector('b').textContent, brg: r.querySelector('[data-dbe="brg"]').value, dist: r.querySelector('[data-dbe="dist"]').value }));
  return { n, rows, head: el.querySelector('.dol-head').innerText, shown: !el.classList.contains('hidden') && el.getBoundingClientRect().height > 0 };
});
check('TAC：左上に A-DOL（動的オブジェクトの数だけ行）', dl.shown && dl.rows.length === dl.n && dl.n > 0 && dl.head.startsWith('A-DOL'), JSON.stringify(dl));
const bandit = dl.rows.find((r) => r.name === 'BANDIT');
check('DOL LIST の値は B/E（ブルズから 046/606 付近）', bandit && /^0(4[4-8])$/.test(bandit.brg) && Math.abs(Number(bandit.dist) - 606) <= 3, JSON.stringify(bandit));
const bRow = '#dolList .dol-row:has(b:text-is("BANDIT"))';
await page.fill(`${bRow} [data-dbe="brg"]`, '090');
await page.fill(`${bRow} [data-dbe="dist"]`, '20');
await page.press(`${bRow} [data-dbe="dist"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
await page.waitForTimeout(300);
const moved = await ev(async () => { const { state, currentVariation } = await import('/js/state.js'); const o = (await import('/js/objects.js')).objects('dynamic').find((x) => x.name === 'BANDIT'); const g = await import('/js/geo.js'); const b = state.settings.bullseye; return { brg: Math.round(g.toMagnetic(g.bearingTrue(b, o), currentVariation().value)), dist: Math.round(g.distanceNm(b, o)) }; });
check('DOL LIST で B/E を直す → その位置へ動く', moved.brg === 90 && moved.dist === 20, JSON.stringify(moved));
await page.selectOption(`${bRow} [data-dst]`, 'DOWN');
await page.waitForTimeout(200);
await page.selectOption(`${bRow} [data-dst]`, 'ACTIVE');
await page.waitForTimeout(200);
const st2 = await ev(async () => (await import('/js/objects.js')).objects('dynamic').find((x) => x.name === 'BANDIT').status);
check('A-DOL：状態を DOWN → ACTIVE に戻せる', st2 === 'ACTIVE', st2);
await page.focus(`${bRow} [data-dbe="brg"]`);
await page.keyboard.press('Enter');
check('PC：B/E の方位で Enter → 距離の欄へ', await ev(() => document.activeElement?.dataset?.dbe === 'dist'));
await page.locator('#dolList .dol-head').focus();
await page.waitForTimeout(200);
const ver = await ev(() => ({ t: document.querySelector('header .ver-chip')?.textContent || '', v: self.APP_VERSION, vis: !!document.querySelector('header .ver-chip')?.getBoundingClientRect().width }));
check('地図の画面の上部に版', ver.vis && ver.t.includes(ver.v), JSON.stringify(ver));
await page.click(`${bRow} .dol-pick`);
await page.waitForTimeout(300);
const pickName = await ev(async () => { const { state } = await import('/js/state.js'); return state.selection?.objId ? state.selection.name : null; });
check('名前をタップ → その DOL を選ぶ', pickName === 'BANDIT', String(pickName));
await page.click('#infoSheet button:has-text("閉じる")', { timeout: 1500 }).catch(() => {});
await page.screenshot({ path: `${outDir}/t2_7_dollist.png` });
await page.click('#dolList .dol-head');
await page.waitForTimeout(200);
check('見出しのタップでたたむ', await page.locator('#dolList .dol-row').count() === 0);
await page.click('#dolList .dol-head');
await page.waitForTimeout(200);
check('もう一度でひらく', await page.locator('#dolList .dol-row').count() === dl.n);

/* ---- NAV では帯・2P・Hook の線を出さない ---- */
await page.click('[data-mode="NAV"]');
await page.waitForTimeout(300);
check('NAV では DOL の一覧を出さない', !(await page.locator('#dolList').isVisible()));
check('NAV：帯・2P・OBJ なし', await page.locator('#tacStrip.hidden').count() === 1 && !(await page.locator('#hook2Btn').isVisible()) && !(await page.locator('#tacSheetBtn').isVisible()));

/* ---- スマホ縦：帯は2段 ---- */
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pp = await phone.newPage();
pp.on('pageerror', (e) => errors.push(`phone pageerror: ${e.message}`));
await pp.goto(url, { waitUntil: 'load' });
await pp.waitForSelector('body[data-ready="true"]');
await pp.click('[data-mode="TAC"]');
await pp.waitForTimeout(400);
const rows = await pp.evaluate(() => new Set([...document.querySelectorAll('#tacStrip .ts-slot')].map((b) => Math.round(b.getBoundingClientRect().top))).size);
check('スマホ縦：帯は2段', rows === 2, String(rows));
await pp.screenshot({ path: `${outDir}/t2_5_phone.png` });

console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
