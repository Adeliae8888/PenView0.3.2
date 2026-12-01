// DOL の移動（DR、2026-11-29）：A-DOL の HDG・SPD → DR で進む／位置だけ入れたら前の位置から方向・速度を補う／上限速度／DOWN で止まる／地上は動かない
// 使い方：node tests/e2e-dol-motion.mjs http://localhost:8765/ 出力ディレクトリ
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [url, outDir] = process.argv.slice(2);
let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}  ${info}`); if (!ok) fails += 1; };
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]');
const ev = (fn, arg) => page.evaluate(fn, arg);
await page.click('[data-mode="TAC"]');
await ev(async () => {
  const { state } = await import('/js/state.js');
  const m = await import('/js/objects.js');
  [...m.objects()].forEach((o) => m.removeObject(o.id));
  const b = state.settings.bullseye;
  const at = (brg, d) => m.beToGeo(b, brg, d, -8);
  m.addObject({ kind: 'dynamic', type: 'aircraft', side: 'hostile', name: 'BANDIT', ...at(90, 20) });
  m.addObject({ kind: 'dynamic', type: 'ship', side: 'hostile', name: 'BOAT', ...at(180, 30) });
  m.addObject({ kind: 'dynamic', type: 'sam', side: 'hostile', name: 'SA6', ...at(270, 30) });
});
await page.waitForTimeout(400);
const row = (n) => `#dolList .dol-row:has(b:text-is("${n}"))`;
const obj = (n) => ev(async (name) => { const o = (await import('/js/objects.js')).objects().find((x) => x.name === name); return JSON.parse(JSON.stringify(o)); }, n);
const beOf = (n) => ev(async (name) => { const { state, currentVariation } = await import('/js/state.js'); const g = await import('/js/geo.js'); const o = (await import('/js/objects.js')).objects().find((x) => x.name === name); const b = state.settings.bullseye; return { brg: g.toMagnetic(g.bearingTrue(b, o), currentVariation().value), d: g.distanceNm(b, o) }; }, n);
// 時間を進める代わりに、起点の時刻を戻して DR を進める
const ago = (n, sec) => ev(async ([name, s]) => { const m = await import('/js/objects.js'); const o = m.objects().find((x) => x.name === name); o.base.t -= s * 1000; m.advanceObjects(); }, [n, sec]);

check('A-DOL：航空機・艦船に HDG/SPD の欄、SAM には無い', await page.locator(`${row('BANDIT')} [data-mvf]`).count() === 2 && await page.locator(`${row('BOAT')} [data-mvf]`).count() === 2 && await page.locator(`${row('SA6')} [data-mvf]`).count() === 0);
// ① 方向・速度
await page.fill(`${row('BANDIT')} [data-mvf="hdg"]`, '360');
await page.press(`${row('BANDIT')} [data-mvf="hdg"]`, 'Enter');
await page.fill(`${row('BANDIT')} [data-mvf="spd"]`, '600');
await page.press(`${row('BANDIT')} [data-mvf="spd"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
let b = await obj('BANDIT');
check('① HDG 360・SPD 600 が入る', b.mv && Math.round(b.mv.spd) === 600, JSON.stringify(b.mv));
const p0 = await beOf('BANDIT');
await ago('BANDIT', 60);
const p1 = await beOf('BANDIT');
check('1 分で 10nm 進む（北へ）', p1.d > p0.d && Math.abs(Math.hypot(p1.d * Math.sin(p1.brg * Math.PI / 180) - p0.d * Math.sin(p0.brg * Math.PI / 180), p1.d * Math.cos(p1.brg * Math.PI / 180) - p0.d * Math.cos(p0.brg * Math.PI / 180)) - 10) < 0.3, JSON.stringify([p0, p1]));
await page.waitForTimeout(1200);
const vec = await ev(() => ({ n: document.querySelectorAll('#overlay .tobj-vec').length, age: [...document.querySelectorAll('#overlay .tobj-age')].map((x) => x.textContent) }));
check('地図に進行方向の線と経過（+1:0x）', vec.n === 1 && /^\+1:0\d$/.test(vec.age[0] || ''), JSON.stringify(vec));
await page.screenshot({ path: `${outDir}/mv1_dr.png` });
// ② 位置だけ：2 分後に B/E 090/40 → 前の位置（2 分前）からの方向・速度
await ev(async () => { const m = await import('/js/objects.js'); const o = m.objects().find((x) => x.name === 'BANDIT'); o.base.t -= 60000; });
const base = await obj('BANDIT');
await page.fill(`${row('BANDIT')} [data-dbe="brg"]`, '090');
await page.press(`${row('BANDIT')} [data-dbe="brg"]`, 'Enter');
await page.fill(`${row('BANDIT')} [data-dbe="dist"]`, '40');
await page.press(`${row('BANDIT')} [data-dbe="dist"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
await page.waitForTimeout(300);
b = await obj('BANDIT');
const exp = await ev(async ([bs]) => { const g = await import('/js/geo.js'); const o = (await import('/js/objects.js')).objects().find((x) => x.name === 'BANDIT'); return { d: g.distanceNm(bs, o.base), sec: (o.base.t - bs.t) / 1000, crs: g.bearingTrue(bs, o.base) }; }, [base.base]);
check('② 位置だけ：前の位置から方向・速度を補う（距離÷経過）', b.mv && Math.abs(b.mv.spd - exp.d / (exp.sec / 3600)) < 1 && Math.abs(b.mv.crs - exp.crs) < 0.5, `${JSON.stringify(b.mv)} ${JSON.stringify(exp)}`);
const be2 = await beOf('BANDIT');
check('② 入れた位置（090/40）から DR し直す', Math.abs(be2.d - 40) < 0.5, JSON.stringify(be2));
// 上限
await page.fill(`${row('BANDIT')} [data-mvf="spd"]`, '1600');
await page.press(`${row('BANDIT')} [data-mvf="spd"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
const b3 = await obj('BANDIT');
check('航空機 1500kt を超える速度は入れない', Math.round(b3.mv.spd) !== 1600);
await page.fill(`${row('BOAT')} [data-mvf="hdg"]`, '090');
await page.fill(`${row('BOAT')} [data-mvf="spd"]`, '41');
await page.press(`${row('BOAT')} [data-mvf="spd"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
check('艦船 40kt を超える速度は入れない', !(await obj('BOAT')).mv);
await page.fill(`${row('BOAT')} [data-mvf="hdg"]`, '090');
await page.fill(`${row('BOAT')} [data-mvf="spd"]`, '30');
await page.press(`${row('BOAT')} [data-mvf="spd"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
check('艦船 30kt は入る', Math.round((await obj('BOAT')).mv?.spd) === 30);
// DOWN で止まる
await page.selectOption(`${row('BANDIT')} [data-dst]`, 'DOWN');
await page.waitForTimeout(200);
const s0 = await beOf('BANDIT');
await ago('BANDIT', 60);
const s1 = await beOf('BANDIT');
check('DOWN で止まる', Math.abs(s1.d - s0.d) < 0.01 && !(await obj('BANDIT')).mv, JSON.stringify([s0, s1]));
// 地上は動かない
await page.fill(`${row('SA6')} [data-dbe="brg"]`, '270');
await page.fill(`${row('SA6')} [data-dbe="dist"]`, '35');
await page.press(`${row('SA6')} [data-dbe="dist"]`, 'Enter');
await page.locator('#dolList .dol-head').focus();
const sa = await obj('SA6');
check('SAM（地上）は位置を入れても速度を持たない', !sa.mv && Math.abs((await beOf('SA6')).d - 35) < 0.5, JSON.stringify(sa));
// 再読込で残る
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]');
await page.waitForTimeout(500);
check('再読込：艦船の方向・速度が残り DR が続く', Math.round((await obj('BOAT')).mv?.spd) === 30);
// DOL タブにも欄
await page.click('#tacSheetBtn');
await page.click('[data-tab="dol"]');
await page.waitForTimeout(300);
check('DOL タブにも HDG/SPD の欄', await page.locator('#tab-dol tr:has(input[value="BOAT"]) [data-mvf]').count() === 2);
await page.screenshot({ path: `${outDir}/mv2_tab.png` });
console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
