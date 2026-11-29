// 上部の GPS 表示のタップで受信の開始／停止、設定・管理の一番上に版（2026-11-29）
// 使い方：node tests/e2e-gps-pill.mjs http://localhost:8765/ 出力ディレクトリ
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [url, outDir] = process.argv.slice(2);
let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}  ${info}`); if (!ok) fails += 1; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, permissions: ['geolocation'], geolocation: { latitude: 35.5, longitude: 139.8 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]');
const on = () => page.evaluate(async () => (await import('/js/gps.js')).isGpsOn());
if (await on()) { await page.click('#gpsPill'); await page.waitForTimeout(300); }
check('はじめは停止', !(await on()));
await page.click('#gpsPill');
await page.waitForTimeout(800);
check('GPS 表示のタップで受信開始', await on(), await page.textContent('#gpsPill'));
check('管理の画面は開かない', !(await page.locator('#settingsSheet.open').count()));
await page.click('#gpsPill');
await page.waitForTimeout(300);
check('もう一度で停止', !(await on()), await page.textContent('#gpsPill'));
const ver = await page.evaluate(() => self.APP_VERSION);
await page.click('#routeBtn');
await page.waitForTimeout(300);
check('設定の一番上に版', (await page.textContent('#dataSheet .ver-line')).includes(ver) && await page.locator('#dataSheet > :first-child.ver-line').isVisible(), ver);
await page.screenshot({ path: `${outDir}/ver_settings.png` });
await page.click('[data-close="dataSheet"]');
await page.click('#settingsBtn');
await page.waitForTimeout(300);
check('管理の一番上にも版', (await page.textContent('#settingsSheet .ver-line')).includes(ver));
console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
