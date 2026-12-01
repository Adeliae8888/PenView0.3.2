// 下の帯の見切れ：node tests/e2e-strip-fit.mjs <URL> <スクリーンショット出力dir>
// 2026-11-27 ユーザーの実機（タブレット縦で NEXT ETA・DEST ETA・HOOK が … になる）、2026-12-01 再発（時刻などが見切れる）。
// 実際の値（ルート・TOS・離陸後の経過時間）を入れて、いろいろな画面の幅・欄の数で、どの欄の値も横にも縦にも欄からはみ出さない／「…」にならない／縮尺が帯に隠れない
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };
const SLOTS = {
  4: ['clock', 'nextTos', 'hook', 'pos'],
  6: ['nextEta', 'destEta', 'gs', 'alt', 'hook', 'threat'],
  7: ['clock', 'elapsed', 'nextEta', 'nextTos', 'destTos', 'ownBe', 'mez'],
  8: ['nextEta', 'destEta', 'nextTos', 'destTos', 'hook', 'threat', 'pos', 'bull'],
};
// 右の列のボタン：画面内・方位／縮尺／下の帯と重ならない（2026-12-01：スマホで下のボタンが帯に隠れていた）
const ctrlOk = (page) => page.evaluate(() => {
  const btns = [...document.querySelectorAll('.map-ctrl > *')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.getBoundingClientRect());
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const others = ['#compass', '.scale', '#tacStrip'].map((q) => document.querySelector(q)).filter((e) => e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none').map((e) => [e.id || e.className, e.getBoundingClientRect()]);
  const bad = [];
  btns.forEach((r, i) => {
    if (r.top < 0 || r.bottom > innerHeight || r.right > innerWidth) bad.push(`btn${i}:画面外`);
    others.forEach(([n, o]) => { if (hit(r, o)) bad.push(`btn${i}:${n}`); });
  });
  return [bad.length === 0, `${btns.length} 個・${Math.round(btns[0].width)}px ${bad.join(' ')}`];
});
// 上部バー：どのボタンも画面からはみ出さない（REC 中を含む）
const topOk = (page) => page.evaluate(() => {
  const bad = [...document.querySelectorAll('.topbar > *')].filter((e) => getComputedStyle(e).display !== 'none' && !e.classList.contains('hidden') && !e.classList.contains('spacer'))
    .filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).map((e) => e.id || e.className);
  return [bad.length === 0, bad.join(' ')];
});
const SIZES = [[600, 960], [390, 844], [360, 740], [320, 640], [412, 915], [1180, 820], [1280, 800], [800, 1280], [768, 1024], [820, 1180], [1024, 768], [915, 412], [740, 360]];
for (const [w, h] of SIZES) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900 })).newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="true"]');
  await page.evaluate(async () => {
    const { updateSettings, emit } = await import('/js/state.js');
    const rt = await import('/js/route.js');
    const geo = await import('/js/geo.js');
    const { now, formatClock } = await import('/js/clock.js');
    const r = rt.newRoute('FIT');
    rt.setActiveRoute(r.id);
    for (const p of [{ name: 'RJAH', lat: 36.18, lon: 140.41 }, { name: 'WPT-ALPHA', lat: 36.9, lon: 140.5 }, { name: 'RJSN', lat: 37.95, lon: 139.12 }]) rt.addPoint(r, p);
    const hhmmss = (ms) => formatClock(ms).replace(/[:ZL]/g, '');
    r.points[1].tos = hhmmss(now() + 6 * 60000);
    r.points.at(-1).tos = hhmmss(now() + 3 * 3600000);
    rt.recordTakeoff(r, now() - 3723000);
    rt.saveRoutes(); emit('route');
    const start = geo.destination(r.points[1], 180, 30);
    (await import('/js/gps.js')).startSim({ lat: start.lat, lon: start.lon, trk: 0, gs: 420, alt: 25000 });
    const { addObject } = await import('/js/objects.js');
    const o = addObject({ kind: 'dynamic', type: 'sam', side: 'hostile', name: 'SA15-LONGNAME', lat: 36.5, lon: 140.6, rings: [{ r: 40, color: 'red' }] });
    (await import('/js/hooks.js')).setHook({ kind: 'obj', id: o.id });
    updateSettings({ mode: 'TAC' });
    document.getElementById('recBtn').click();   // REC 中（上部に REC の表示が増える）
  });
  await page.click('[data-mode="TAC"]').catch(() => {});
  for (const n of [4, 6, 7, 8]) {
    await page.evaluate(async (slots) => (await import('/js/state.js')).updateSettings({ tacStrip: slots }), SLOTS[n]);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => {
      const spans = [...document.querySelectorAll('#tacStrip .ts-slot span')];
      const bad = spans.filter((s) => {
        const range = document.createRange(); range.selectNodeContents(s);
        const t = range.getBoundingClientRect(); const b = s.getBoundingClientRect(); const slot = s.parentElement.getBoundingClientRect();
        return s.scrollWidth > s.clientWidth || s.scrollHeight > s.clientHeight || t.width > b.width + 0.5 || t.height > b.height + 1 || b.right > slot.right || b.bottom > slot.bottom;
      }).map((s) => `${s.parentElement.dataset.key}:${s.innerText.replace(/\n/g, '/')}`);
      const strip = document.getElementById('tacStrip').getBoundingClientRect();
      const scale = document.querySelector('.scale').getBoundingClientRect();
      const blank = spans.filter((s) => s.parentElement.dataset.key !== 'mez' && /^-+|--:--/.test(s.textContent)).map((s) => s.parentElement.dataset.key);
      return { bad, blank, rows: new Set([...document.querySelectorAll('#tacStrip .ts-slot')].map((b) => Math.round(b.getBoundingClientRect().top))).size, scaleAbove: scale.bottom <= strip.top + 1, inView: strip.bottom <= innerHeight + 0.5, minFont: Math.min(...spans.map((s) => parseFloat(getComputedStyle(s).fontSize))) };
    });
    check(`${w}×${h} 欄 ${n}：見切れなし（${r.rows} 段・最小 ${r.minFont}px）`, r.bad.length === 0, JSON.stringify(r.bad));
    check(`${w}×${h} 欄 ${n}：値が入っている`, r.blank.length === 0, JSON.stringify(r.blank));
    check(`${w}×${h} 欄 ${n}：縮尺が帯の上・帯が画面内`, r.scaleAbove && r.inView);
    check(`${w}×${h} 欄 ${n}：右の列のボタンが全部見える`, ...await ctrlOk(page));
    if (n === 8 || n === 7) await page.screenshot({ path: `${outDir}/fit_${w}x${h}_${n}.png` });
  }
  check(`${w}×${h} TAC：上部バーが画面内`, ...await topOk(page));
  await page.click('[data-mode="NAV"]');
  await page.waitForTimeout(1200);
  check(`${w}×${h} NAV：右の列のボタンが全部見える`, ...await ctrlOk(page));
  check(`${w}×${h} NAV：上部バーが画面内`, ...await topOk(page));
  await page.context().close();
}
console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
