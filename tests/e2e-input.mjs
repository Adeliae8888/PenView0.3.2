// 2026-11-26 実機テストの指摘の画面検証：node tests/e2e-input.mjs <URL> <スクリーンショット出力dir> [https でない URL（例 http://<LAN の IP>:8765/）]
// ① GPS：許可あり → 受信・位置、再読込で自動再開／許可なし → 「GPS 不可」と原因・直し方（設定の画面・帯）
// ② 座標は選択中の形式で記号なし入力（N3612234E14024234）
// ③ タッチ端末：座標・数字の欄で ICP 風テンキー（OS のキーボードは出さない）、LAT → LNG → ENTR、B/E、数字
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };

async function openPage(opts) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1, ...opts });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await page.waitForTimeout(400);
  return { context, page };
}
const own = (page) => page.evaluate(async () => { const { state } = await import('/js/state.js'); return { ...state.own, status: state.gpsStatus }; });

/* ---- ① GPS：許可あり ---- */
{
  const { context, page } = await openPage({ permissions: ['geolocation'], geolocation: { latitude: 36.18, longitude: 140.41, accuracy: 8 } });
  await page.click('#settingsBtn');
  await page.click('#gpsToggle');
  await page.waitForTimeout(1200);
  let o = await own(page);
  check('GPS：許可ありで受信（位置・状態 ok）', o.status === 'ok' && Math.abs(o.lat - 36.18) < 1e-6 && o.source === 'gps', JSON.stringify(o));
  check('GPS：設定の画面に権限「許可」', /許可/.test(await page.locator('#gpsDetail').innerText()), await page.locator('#gpsDetail').innerText());
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]');
  await page.waitForTimeout(1200);
  o = await own(page);
  check('GPS：再読込で自動再開', o.status === 'ok' && o.source === 'gps', JSON.stringify(o));
  await context.close();
}
/* ---- ① GPS：許可なし ---- */
{
  const { context, page } = await openPage({ permissions: [] });
  await page.evaluate(() => { navigator.geolocation.watchPosition = (ok, ng) => { setTimeout(() => ng({ code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1 }), 50); return 7; }; });
  await page.click('#settingsBtn');
  await page.click('#gpsToggle');
  await page.waitForTimeout(500);
  const o = await own(page);
  const detail = await page.locator('#gpsDetail').innerText();
  const banner = await page.locator('#banner').innerText();
  check('GPS：拒否で「GPS 不可」と直し方（設定の画面）', o.status === 'denied' && /権限 → 位置情報/.test(detail), detail);
  check('GPS：拒否で帯にも出る', /GPS 不可/.test(banner), banner.slice(0, 60));
  check('GPS：拒否のあとボタンは「受信開始」に戻る', (await page.locator('#gpsToggle').innerText()) === 'GPS 受信開始');
  await page.screenshot({ path: `${outDir}/i1_gps_denied.png` });
  await context.close();
}

/* ---- ② 記号なしの座標（PC・選択中の形式 DDM） ---- */
{
  const { context, page } = await openPage({});
  await page.click('#settingsBtn');
  await page.fill('#gotoInput', 'N3612234E14024234');
  await page.click('#gotoBtn');
  await page.waitForTimeout(200);
  const st = await page.locator('#gotoStatus').innerText();
  check('記号なし入力（DDM）：N3612234E14024234 → N36°12.234′ E140°24.234′', /36°\s?12\.234/.test(st) && /140°\s?24\.234/.test(st), st);
  check('PC（マウス）ではテンキーを出さない', await page.locator('.icp:not(.hidden)').count() === 0);
  await context.close();
}

/* ---- ③ タッチ端末の ICP テンキー ---- */
{
  const { context, page } = await openPage({ hasTouch: true, isMobile: true, viewport: { width: 1180, height: 820 } });
  const keys = async (seq) => { for (const key of seq) { await page.locator(`.icp [data-icp="${key}"]`).tap(); } };
  await page.locator('#settingsBtn').tap();
  await page.waitForTimeout(300);
  await page.locator('#gotoInput').tap();
  await page.waitForTimeout(200);
  check('座標の欄：テンキーが出る・OS のキーボードは出さない', await page.locator('.icp:not(.hidden)').count() === 1 && (await page.locator('#gotoInput').getAttribute('inputmode')) === 'none');
  check('テンキーの間は欄を読み取り専用（Android で OS のキーボードを出さない。2026-11-29）', await page.locator('#gotoInput').evaluate((i) => i.readOnly));
  check('テンキーに ⌫（RCL）', (await page.locator('.icp [data-icp="RCL"]').innerText()).includes('⌫'));
  await keys(['2', '3', '6', '1', '2', '2', '3', '4']);
  const ded = await page.locator('.icp-ded').innerText();
  check('LAT：2＝N、表示は記号つき', /N36°12\.234′/.test(ded), ded.replace(/\n/g, ' '));
  await page.screenshot({ path: `${outDir}/i2_icp_lat.png` });
  await keys(['ENTR', '1', '4', '0', '2', '4', '2', '3', '4']);
  const ded2 = await page.locator('.icp-ded').innerText();
  check('LNG：数字から始めると E を補う', /E140°24\.234′/.test(ded2), ded2.replace(/\n/g, ' '));
  await page.screenshot({ path: `${outDir}/i3_icp_lng.png` });
  await keys(['ENTR']);
  await page.waitForTimeout(300);
  const val = await page.locator('#gotoInput').inputValue();
  const st = await page.locator('#gotoStatus').innerText();
  check('ENTR：欄に入り「移動」も押される', val === 'N3612234 E14024234' && /36°\s?12\.234/.test(st) && await page.locator('.icp:not(.hidden)').count() === 0, `${val} / ${st}`);
  // RCL と B/E
  await page.locator('#gotoInput').tap();
  await keys(['8', '3', 'RCL', 'RCL', 'alt', '0', '4', '5', '3', '0', 'ENTR']);   // 方位は3桁で距離へ進む（2026-11-27）
  await page.waitForTimeout(200);
  check('B/E：045/30 と入る（RCL で消せる）', (await page.locator('#gotoInput').inputValue()) === '045/30', await page.locator('#gotoInput').inputValue());
  // B/E：方位は3桁で距離へ進む・360 以上は入らない・表示はブルズアイの名前と 045/30
  await page.locator('#gotoInput').tap();
  await keys(['alt', '3', '6', '5', '9', '1', '2', '.', '5']);
  const beDed = await page.locator('.icp-ded').innerText();
  check('B/E：3桁で距離へ（36→ 不可・359）、表示「BULL から … 359/12.5」「359°」「12.5nm」', /BULL から/.test(beDed) && /359\/12\.5/.test(beDed) && /359°/.test(beDed) && /12\.5nm/.test(beDed), beDed.replace(/\n/g, ' '));
  await page.screenshot({ path: `${outDir}/i4_icp_be.png` });
  const box = await page.locator('.icp').boundingBox();
  check('テンキーは画面の約半分（幅・高さ）', box.width >= 1180 * 0.45 && box.height >= 820 * 0.5, JSON.stringify(box));
  await keys(['ENTR']);
  await page.waitForTimeout(200);
  check('B/E：359/12.5 と入る', (await page.locator('#gotoInput').inputValue()) === '359/12.5', await page.locator('#gotoInput').inputValue());
  // 数字の欄
  await page.locator('#simGs').tap();
  await page.waitForTimeout(150);
  await keys(['alt', '5', '0', '0', 'ENTR']);
  await page.waitForTimeout(200);
  check('数字の欄：GS 500', (await page.locator('#simGs').inputValue()) === '500');
  // ABC：OS のキーボードへ
  await page.locator('#bullInput').tap();
  await keys(['abc']);
  await page.waitForTimeout(200);
  check('ABC：テンキーを閉じて OS のキーボード（inputmode text・読み取り専用を外す）', await page.locator('.icp:not(.hidden)').count() === 0 && (await page.locator('#bullInput').getAttribute('inputmode')) === 'text' && !(await page.locator('#bullInput').evaluate((i) => i.readOnly)));
  // B/E：方位で ENTR → 距離の欄へ自動で移る（A-DOL、2026-11-29）
  await page.evaluate(async () => { document.getElementById('settingsSheet').classList.remove('open'); (await import('/js/state.js')).updateSettings({ mode: 'TAC', tacDolListOpen: true }); (await import('/js/objects.js')).addObject({ kind: 'dynamic', type: 'aircraft', side: 'hostile', name: 'BOGEY', lat: 36, lon: 141 }); });
  await page.waitForTimeout(400);
  await page.locator('#dolList [data-dbe="brg"]').first().tap();
  await page.waitForTimeout(200);
  await keys(['0', '9', '0', 'ENTR']);
  await page.waitForTimeout(300);
  const nextOk = await page.evaluate(() => document.activeElement?.dataset?.dbe === 'dist' && !document.querySelector('.icp').classList.contains('hidden'));
  check('B/E：方位で ENTR → 距離の欄へ移りテンキーが出る', nextOk);
  await keys(['2', '5', 'ENTR']);
  await page.waitForTimeout(300);
  const be = await page.evaluate(() => [...document.querySelectorAll('#dolList [data-dbe]')].slice(0, 2).map((i) => i.value).join('/'));
  check('B/E：090/25 が入る', be === '090/25', be);
  await page.evaluate(async () => { (await import('/js/state.js')).updateSettings({ mode: 'NAV' }); document.getElementById('settingsSheet').classList.add('open'); });
  // 設定で OFF
  await page.evaluate(async () => (await import('/js/state.js')).updateSettings({ icpKeypad: false }));
  await page.locator('#body').count();
  await page.locator('#simAlt').tap();
  await page.waitForTimeout(200);
  check('設定 OFF：テンキーを出さない', await page.locator('.icp:not(.hidden)').count() === 0);
  await context.close();
}

/* ---- ④ ユーザーポイントの編集（地図で選んで・一覧から）2026-11-27 ---- */
{
  const { context, page } = await openPage({});
  const ups = () => page.evaluate(async () => (await import('/js/points.js')).userPoints().map((u) => ({ ...u })));
  const pos = await page.evaluate(async () => {
    const { addUserPoint } = await import('/js/points.js');
    const { emit } = await import('/js/state.js');
    addUserPoint({ name: 'cp1', lat: 33.0, lon: 131.0 });
    const { newRoute, addPoint, setActiveRoute } = await import('/js/route.js');
    const r = newRoute();
    setActiveRoute(r.id);
    addPoint(r, { name: 'CP1', lat: 33.0, lon: 131.0, def: 'CP1' });
    addPoint(r, { name: 'OTHER', lat: 33.0, lon: 131.5, def: '' });
    emit('route');
    return true;
  });
  await page.waitForTimeout(300);
  const pt = await page.evaluate(() => { const r = [...document.querySelectorAll('#overlay .upt')].find((g) => g.textContent === 'CP1')?.querySelector('path').getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  if (pt) await page.mouse.click(pt.x, pt.y, { button: 'right' });
  await page.waitForTimeout(300);
  if (await page.locator('#infoSheet [data-pick]').count()) await page.locator('#infoSheet [data-pick]', { hasText: 'CP1（ユーザー）' }).first().click();
  await page.waitForTimeout(200);
  check('地図で選んだユーザーポイントに「ユーザーポイントの編集」', pos && !!pt && await page.locator('#infoSheet [data-act="upedit"]').count() === 1);
  await page.click('#infoSheet [data-act="upedit"]');
  await page.fill('#upeName', 'cp2');
  await page.fill('#upeNote', '集合点');
  await page.fill('#upePos', 'N3312000E13112000');
  await page.screenshot({ path: `${outDir}/i5_up_edit.png` });
  await page.click('#infoSheet [data-upe="save"]');
  await page.waitForTimeout(300);
  let list = await ups();
  check('編集：名前（大文字）・メモ・位置（記号なし DDM）', list.length === 1 && list[0].name === 'CP2' && list[0].note === '集合点' && Math.abs(list[0].lat - 33.2) < 1e-9 && Math.abs(list[0].lon - 131.2) < 1e-9 && !(await page.locator('#infoSheet.open').count()), JSON.stringify(list));
  const rp = await page.evaluate(async () => (await import('/js/route.js')).activeRoute().points.map((p) => ({ name: p.name, def: p.def, lat: p.lat, lon: p.lon })));
  check('編集：ルートの STPT にも反映（名前・位置。ほかの点はそのまま）', rp[0].name === 'CP2' && rp[0].def === 'CP2' && Math.abs(rp[0].lat - 33.2) < 1e-9 && rp[1].name === 'OTHER' && rp[1].lat === 33.0, JSON.stringify(rp));
  check('編集：地図の名前も変わる', await page.evaluate(() => [...document.querySelectorAll('#overlay .upt')].some((g) => g.textContent === 'CP2')));
  await page.click('#routeBtn');
  await page.click('#dataSheet [data-tab="points"]');
  await page.click('#tab-points [data-upedit]');
  await page.fill('#upeName', 'cp3');
  await page.click('#infoSheet [data-upe="save"]');
  await page.waitForTimeout(300);
  list = await ups();
  check('一覧の「編集」からも直せる', list[0].name === 'CP3', JSON.stringify(list));
  await page.click('#routeBtn');
  await page.click('#dataSheet [data-tab="points"]');
  await page.click('#tab-points [data-upedit]');
  await page.fill('#upePos', 'xyz');
  await page.click('#infoSheet [data-upe="save"]');
  check('読めない位置は保存しない', /読み取れません/.test(await page.locator('#upeStatus').innerText()) && (await ups())[0].lat > 33);
  await page.click('#infoSheet [data-upe="del"]');
  await page.waitForTimeout(200);
  check('編集画面から削除', (await ups()).length === 0);
  await context.close();
}

/* ---- ⑤ https でないページ（LAN の IP の http）：確認を出さずに断られる → 原因を表示 ---- */
if (process.argv[4]) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(process.argv[4], { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await page.click('#settingsBtn');
  await page.click('#gpsToggle');
  await page.waitForTimeout(400);
  const d = await page.locator('#gpsDetail').innerText();
  check('https でないページ：「GPS 不可（https でない）」と直し方', /https でない/.test(d) && /インストール/.test(d), d.slice(0, 80));
  await context.close();
}

await browser.close();
console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
console.log(`NG: ${fails}`);
process.exit(errors.length || fails ? 1 : 0);
