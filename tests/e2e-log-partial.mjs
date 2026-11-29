// 2026-11-26 機体・形態なしのログと DEST ETA：node tests/e2e-log-partial.mjs <URL> <スクリーンショット出力dir>
// 機体を選ばないルート → ログが表になり不明は ---、模擬飛行でデータパネルに NEXT の ETA と DEST の ETA/ETE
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

await page.click('#routeBtn');
await page.click('[data-tab="route"]');
await page.click('[data-ract="new"]');
const add = async (text, alt) => {
  await page.fill('[data-add-input="points"]', text);
  if (alt !== undefined) await page.fill('[data-add-alt="points"]', String(alt));
  await page.click('[data-add="points"]');
};
await add('RJAH');
await add('RJSN');
await add('HUC 360/40', 25000);
await page.click('[data-tab="log"]');
const log = await page.evaluate(() => ({ rows: document.querySelectorAll('table.log tr').length, text: document.getElementById('tab-log').innerText.replace(/\s+/g, ' ') }));
check('機体なしでもログの表が出る', log.rows === 3 && !log.text.includes('計算できません'), `rows=${log.rows}`);
check('不明の注記と燃料は ---', log.text.includes('不明：機体・形態が未選択') && log.text.includes('---'));
check('NaN を出さない', !log.text.includes('NaN'));
await page.screenshot({ path: `${outDir}/p1_log_partial.png` });
await page.click('[data-close="dataSheet"]');

await page.evaluate(async () => {
  const r = (await import('/js/route.js')).activeRoute();
  const g = await import('/js/gps.js');
  const geo = await import('/js/geo.js');
  const start = geo.destination(r.points[1], 180, 20);
  g.startSim({ lat: start.lat, lon: start.lon, trk: 0, gs: 420, alt: 25000 });
});
await page.waitForTimeout(2500);
const panel = await page.evaluate(() => document.getElementById('dataPanel').innerText.replace(/\s+/g, ' '));
check('飛行中：NEXT の ETA が出る', /ETA \d\d:\d\d/.test(panel), panel.slice(0, 160));
check('飛行中：DEST の ETA と ETE が出る', /DEST RJSN \d\d:\d\d(:\d\d)?Z? ETE \d/.test(panel));
check('燃料は不明表示', panel.includes('FUEL ---'));
await page.screenshot({ path: `${outDir}/p2_panel_dest.png` });
await page.evaluate(async () => (await import('/js/gps.js')).stopSim());

console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
