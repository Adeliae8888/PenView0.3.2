// 2026-11-27 オフライン用キャッシュの検証：node tests/e2e-sw.mjs <URL（書き換えてよい複製の置き場所）> <その置き場所のフォルダ>
// ・キャッシュの名前に置き場所（パス）が入る ・同じ版番号のまま js を書き換えて上げ直しても、2回目に開くと新しくなる ・オフラインでも開く
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const [url, dir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };
const context = await browser.newContext();
const page = await context.newPage();
const open = async () => { await page.goto(url, { waitUntil: 'load' }); await page.waitForSelector('body[data-ready="true"]', { timeout: 20000 }); };
await open();
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForTimeout(1500);
const keys = await page.evaluate(() => caches.keys());
const path = new URL(url).pathname;
check('キャッシュの名前に置き場所', keys.some((k) => k.startsWith(`penview-${path}@`)), JSON.stringify(keys));
const f = `${dir}/js/strip.js`;
const orig = readFileSync(f, 'utf8');
writeFileSync(f, orig.replace("['OWN B/E', '自機の B/E', '自機']", "['OWN B/E X', '自機の B/E', '自機']"));
try {
  await open();                      // 1回目：保存したものを返し、裏で取り直す
  await page.waitForTimeout(1500);
  await open();                      // 2回目：新しいもの
  const v = await page.evaluate(async (p) => { const c = await caches.open((await caches.keys())[0]); const r = await c.match(`${p}js/strip.js`); return r ? (await r.text()).includes('OWN B/E X') : 'none'; }, path);
  const v2 = await page.evaluate(async (p) => (await import(`${p}js/strip.js`)).STRIP_ITEMS.ownBe[0], path);
  check('同じ版番号で上げ直しても2回目に開くと新しい', v2 === 'OWN B/E X', `${v} / ${v2}`);
} finally { writeFileSync(f, orig); }
await context.setOffline(true);
await open();
check('オフラインでも開く', await page.evaluate(() => document.body.dataset.ready === 'true'));
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails ? 1 : 0);
