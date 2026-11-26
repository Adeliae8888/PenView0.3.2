// 0.3.0 背景地図（PDF）・書き込み・印刷用 PDF の画面検証：node tests/e2e-charts.mjs <URL> <dir> <地図PDF…（目盛りあり, 百里の写真, A4の写真）>
// ① 3つ読む → 目盛りのある地図は自動、タイル 16 枚が地図に ② 百里の写真：位置合わせの画面で 21R を基準点 → 03R を2点目（ずれ m）
// ③ 書き込み：線（3点）・円・文字・記号、選んで動かす ④ 印刷：A3 縦 1:25,000 横2枚 → PDF 2ページ・用紙の大きさ・縮尺（目盛りの間隔）
import fs from 'fs';
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir, ...pdfs] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('dialog', (d) => d.accept());
const R = {};
const wait = (ms) => page.waitForTimeout(ms);
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]');

// ① 読む
await page.click('#settingsBtn');
const t0 = Date.now();
await page.setInputFiles('#chartFile', pdfs);
await page.waitForFunction(() => document.querySelectorAll('#chartsList [data-chart]').length === 3, null, { timeout: 120000 });
R.importSec = (Date.now() - t0) / 1000;
R.status = await page.textContent('#chartsStatus');
R.layer = await page.evaluate(() => ({ images: document.querySelectorAll('#geo .charts-layer image').length, charts: document.querySelectorAll('#geo .charts-layer .chart').length }));
await page.click('[data-close="settingsSheet"]');
await page.evaluate(async () => { const S = await import('/js/state.js'); S.updateSettings({ follow: false }); });
await wait(600);
await page.screenshot({ path: `${outDir}/c1_auto.png` });

// ② 百里の写真の位置合わせ（21R・03R の写真上の位置はページの pt で測ったもの）
await page.click('#settingsBtn');
await page.click('#chartsList [data-chart]:nth-child(2) [data-ch="align"]');
await page.waitForFunction(async () => { const U = await import('/js/ui-charts.js'); return !!U.alignState.bmps; });
const setCross = (x, y, z = 1.5) => page.evaluate(async ([px, py, zz]) => {
  const [U, C] = await Promise.all([import('/js/ui-charts.js'), import('/js/charts.js')]);
  const p = C.pageToImagePx(U.alignState.c, px, py);
  Object.assign(U.alignState, { u: p.u, v: p.v, z: zz });
}, [x, y, z]);
await setCross(485.04, 429.12);
await page.fill('#alignText', '361135.68N 1402506.45E');
await page.click('#alignAdd');
await wait(300);
await setCross(404.4, 724.8);
await page.fill('#alignText', 'N3610.183 E14024.627');
await page.click('#alignAdd');
await wait(300);
R.refs = await page.textContent('#alignRefs');
await page.screenshot({ path: `${outDir}/c2_align.png` });
await page.click('#alignClose');
await page.click('#chartsList [data-chart]:nth-child(2) [data-ch="go"]');
await wait(500);
R.layer2 = await page.evaluate(() => document.querySelectorAll('#geo .charts-layer image').length);
// 滑走路末端 03L（AIP）が写真の 03L の位置（ページの pt）に来るか：基準点2点の当てはめで予測
R.check03L = await page.evaluate(async () => {
  const [C, G] = await Promise.all([import('/js/charts.js'), import('/js/chart-geo.js')]);
  const c = C.charts()[1];
  const p = G.geoToPage(C.chartModel(c), 36.17035833, 140.40825833);
  return Math.round(Math.hypot(p.x - 382.08, p.y - 716.88) * 25000 * 0.0254 / 72);
});
await page.evaluate(async () => { const [S, V] = [await import('/js/state.js'), null]; S.updateSettings({ follow: false }); });
await page.screenshot({ path: `${outDir}/c3_rjah.png` });

// ③ 書き込み
await page.click('#drawBtn');
const tool = async (t) => { await page.click(`[data-dtool="${t}"]`); };
await tool('line');
for (const [x, y] of [[420, 300], [600, 380], [760, 300]]) { await page.mouse.click(x, y); await wait(120); }
await page.click('#drawDone');
await tool('arrow');
await page.mouse.click(400, 600); await page.mouse.click(560, 520);
await page.click('#drawDone');
await tool('circle');
await page.fill('#drawText', '1.5');
await page.mouse.click(640, 460);
await tool('text');
await page.fill('#drawText', 'TGT ALPHA');
await page.mouse.click(820, 520);
await tool('mark');
await page.click('[data-dmark="tri"]');
await page.click('[data-dcolor="blue"]');
await page.mouse.click(500, 700);
await tool('select');
const before = await page.evaluate(async () => { const A = await import('/js/annotations.js'); const t = A.annotations().find((a) => a.type === 'text'); return { ...t.pts[0] }; });
await page.mouse.move(840, 512); await page.mouse.down(); await page.mouse.move(900, 560, { steps: 6 }); await page.mouse.up();
await wait(300);
R.draw = await page.evaluate(async () => {
  const A = await import('/js/annotations.js');
  return { types: A.annotations().map((a) => a.type), linePts: A.annotations().find((a) => a.type === 'line').pts.length, onMap: document.querySelectorAll('#overlay .annotations > *').length };
});
R.textMoved = await page.evaluate(async (b) => { const A = await import('/js/annotations.js'); const t = A.annotations().find((a) => a.type === 'text'); return t.pts[0].lat !== b.lat && t.pts[0].lon !== b.lon; }, before);
await page.screenshot({ path: `${outDir}/c4_draw.png` });
await page.click('#drawClose');

// ④ 印刷：A3 縦・1:25,000・横2枚
await page.click('#printBtn');
await page.selectOption('#prPaper', 'A3');
await page.selectOption('#prScale', '25000');
await page.fill('#prNx', '2'); await page.press('#prNx', 'Tab');
await page.fill('#prTitle', '百里 試験'); await page.press('#prTitle', 'Tab');
R.printInfo = await page.textContent('#prInfo');
await wait(300);
await page.screenshot({ path: `${outDir}/c5_print_frame.png` });
const dl = page.waitForEvent('download', { timeout: 180000 });
await page.click('#prExport');
const d = await dl;
const pdfPath = `${outDir}/print_test.pdf`;
await d.saveAs(pdfPath);
R.pdfName = await page.evaluate(() => window.__lastPdf?.name);
R.printStatus = await page.textContent('#prStatus');
R.pdfBytes = fs.statSync(pdfPath).size;
await browser.close();
console.log(JSON.stringify(R, null, 1));

const checks = {
  '① 3つ読める・目盛りの地図は自動・タイル16枚': R.layer.charts === 1 && R.layer.images === 16 && /自動/.test(R.status),
  '② 基準点2点でずれ m・地図が2枚': /ずれ \d+m[\s\S]*ずれ \d+m/.test(R.refs) && R.layer2 === 32,
  '② 03L の予測が 15m 以内': R.check03L <= 15,
  '③ 書き込み5種・線は3点・地図に出る': R.draw.types.join(',') === 'line,arrow,circle,text,mark' && R.draw.linePts === 3 && R.draw.onMap >= 5,
  '③ 選んで動かせる': R.textMoved,
  '④ 印刷：2ページの PDF を書き出す': /2 ページ/.test(R.printInfo) && /\.pdf$/.test(R.pdfName) && R.pdfBytes > 100000,
};
Object.entries(checks).forEach(([k, v]) => console.log(`${v ? 'OK ' : 'NG '} ${k}`));
console.log('errors:', errors.length ? errors : 'none');
process.exitCode = Object.values(checks).every(Boolean) && !errors.length ? 0 : 1;
