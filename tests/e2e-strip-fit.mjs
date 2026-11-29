// 2026-11-27 下の帯の見切れ（ユーザーの実機：タブレット縦で NEXT ETA・DEST ETA・HOOK が … になる）：node tests/e2e-strip-fit.mjs <URL> <スクリーンショット出力dir>
// いろいろな画面の幅・欄の数で、どの欄の値も欄からはみ出さない（必要なら2段・文字を縮める）／縮尺が帯に隠れない
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };
const SLOTS = {
  6: ['nextEta', 'destEta', 'gs', 'alt', 'hook', 'threat'],
  8: ['nextEta', 'destEta', 'nextTos', 'destTos', 'hook', 'threat', 'pos', 'bull'],
};
for (const [w, h, n] of [[600, 960, 6], [390, 844, 6], [1180, 820, 8], [1280, 800, 6], [800, 1280, 8], [360, 740, 8]]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900 })).newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]');
  await page.evaluate(async (slots) => {
    const { updateSettings } = await import('/js/state.js');
    (await import('/js/gps.js')).setManualOwn(36.2, 140.4);
    const { addObject } = await import('/js/objects.js');
    const o = addObject({ kind: 'dynamic', type: 'sam', side: 'hostile', name: 'SA15-LONGNAME', lat: 36.3, lon: 140.6, rings: [{ r: 10, color: 'red' }] });
    (await import('/js/hooks.js')).setHook({ kind: 'obj', id: o.id });
    updateSettings({ mode: 'TAC', tacStrip: slots });
  }, SLOTS[n]);
  await page.click('[data-mode="TAC"]').catch(() => {});
  await page.waitForTimeout(1300);
  const r = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('#tacStrip .ts-slot span')];
    const over = spans.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent);
    const strip = document.getElementById('tacStrip').getBoundingClientRect();
    const scale = document.querySelector('.scale').getBoundingClientRect();
    return { over, rows: new Set([...document.querySelectorAll('#tacStrip .ts-slot')].map((b) => Math.round(b.getBoundingClientRect().top))).size, scaleAbove: scale.bottom <= strip.top + 1, minFont: Math.min(...spans.map((s) => parseFloat(getComputedStyle(s).fontSize))) };
  });
  check(`${w}×${h} 欄 ${n}：はみ出しなし（${r.rows} 段・最小 ${r.minFont}px）`, r.over.length === 0, JSON.stringify(r.over));
  check(`${w}×${h} 欄 ${n}：縮尺が帯の上`, r.scaleAbove);
  await page.screenshot({ path: `${outDir}/fit_${w}x${h}_${n}.png` });
  await page.context().close();
}
console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
