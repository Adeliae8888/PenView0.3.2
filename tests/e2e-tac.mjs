// TAC 1版目の画面検証：node tests/e2e-tac.mjs <URL> <スクリーンショット出力dir>
// ・TAC で長押し（右クリック）→ MARK／オブジェクト追加（SAM・敵・円2つ）→ 地図に記号と円
// ・DOL で B/E を直すと動く／状態 DOWN で破線・DESTROYED で消える
// ・自機が ACTIVE の赤い円に入ると MEZ の帯（秒が進む）、出ると消える、DOWN・静的は鳴らない
// ・静的⇔動的の入れ替えと SOL／書き出し → 消す → 読込で戻る／NAV では既定で非表示／臨時空域の濃さの設定
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const [url, outDir] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const R = {};
let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? `  ${detail}` : ''}`); if (!ok) fails += 1; };

const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
await page.waitForTimeout(500);

const objs = () => page.evaluate(async () => (await import('/js/objects.js')).objects().map((o) => ({ ...o })));
const beOf = (id) => page.evaluate(async (oid) => {
  const { findObject } = await import('/js/objects.js');
  const { formatBe } = await import('/js/coords.js');
  const { state, currentVariation } = await import('/js/state.js');
  return formatBe(findObject(oid), state.settings.bullseye, currentVariation().value);
}, id);
// 長押し（右クリック）→ 近くに複数あれば「この座標」か名前の候補を選ぶ
async function press(x, y, pick = null) {
  await page.mouse.click(x, y, { button: 'right' });
  await page.waitForTimeout(300);
  if (await page.locator('#infoSheet [data-pick]').count()) {
    await (pick ? page.locator('#infoSheet [data-pick]', { hasText: pick }).first() : page.locator('#infoSheet [data-pick="raw"]')).click();
    await page.waitForTimeout(200);
  }
}
const setOwn = (lat, lon) => page.evaluate(async ([a, b]) => { (await import('/js/gps.js')).setManualOwn(a, b); }, [lat, lon]);

/* ---- NAV では既定で非表示のレイヤー、TAC で ON ---- */
R.navLayer = await page.evaluate(async () => (await import('/js/state.js')).state.settings.layers.objects);
await page.click('[data-mode="TAC"]');
await page.waitForTimeout(300);
R.tacLayer = await page.evaluate(async () => (await import('/js/state.js')).state.settings.layers.objects);
check('レイヤー：NAV 既定 OFF・TAC 既定 ON', R.navLayer === false && R.tacLayer === true, JSON.stringify([R.navLayer, R.tacLayer]));

/* ---- MARK ---- */
await press(520, 430);
R.tacButtons = await page.evaluate(() => ({ mark: !!document.querySelector('#infoSheet [data-act="mark"]'), stpt: !!document.querySelector('#infoSheet [data-act="stpt"]') }));
check('地点カーソル（TAC）：MARK あり・STPT なし', R.tacButtons.mark && !R.tacButtons.stpt);
await page.click('#infoSheet [data-act="mark"]');
await page.waitForTimeout(300);
let list = await objs();
check('MARK：動的の × が1つ（MK1）', list.length === 1 && list[0].type === 'mark' && list[0].kind === 'dynamic' && list[0].name === 'MK1');
check('MARK：地図に × の記号', await page.locator('#overlay .tobj-mark').count() === 1);

/* ---- オブジェクト追加：SAM・敵・円 2 つ ---- */
await press(760, 330);
await page.click('#infoSheet [data-act="objnew"]');
await page.selectOption('#oeType', 'sam');
await page.selectOption('#oeSide', 'hostile');
await page.fill('#oeName', 'SA6');
await page.fill('#oeDesc', 'SA-6');
await page.fill('[data-ring-r="0"]', '12');
await page.fill('[data-ring-r="1"]', '25');
await page.click('#infoSheet [data-oe="save"]');
await page.waitForTimeout(400);
list = await objs();
const sam = list.find((o) => o.name === 'SA6');
check('追加：SAM・敵・円（赤12・黄25）・ACTIVE', sam && sam.type === 'sam' && sam.side === 'hostile' && sam.rings.length === 2 && sam.rings[0].color === 'red' && sam.rings[1].color === 'yellow' && sam.status === 'ACTIVE', JSON.stringify(sam));
R.samSvg = await page.evaluate(() => ({ sym: document.querySelectorAll('#overlay .tobj-sam').length, rings: document.querySelectorAll('#overlay .tobj-ring').length, color: document.querySelector('#overlay .tobj-sam path')?.getAttribute('stroke') }));
check('追加：ひし形（赤）と円2本', R.samSvg.sym === 1 && R.samSvg.rings === 2 && R.samSvg.color === '#ef4444', JSON.stringify(R.samSvg));
await page.screenshot({ path: `${outDir}/t1_objects.png` });

/* ---- DOL：B/E を直すと動く ---- */
await page.click('#routeBtn');
await page.click('#dataSheet [data-tab="dol"]');
await page.waitForTimeout(200);
const row = page.locator(`#tab-dol tr[data-oid="${sam.id}"]`);
check('DOL：動的が2行', await page.locator('#tab-dol tr[data-oid]').count() === 2);
await row.locator('[data-of="brg"]').fill('090');
await row.locator('[data-of="dist"]').fill('20');
await row.locator('[data-of="dist"]').press('Enter');
await row.locator('[data-of="dist"]').evaluate((el) => el.dispatchEvent(new Event('change', { bubbles: true })));
await page.waitForTimeout(300);
R.be = await beOf(sam.id);
check('DOL：B/E 090/20 に動く', R.be === '090/20', R.be);
await page.screenshot({ path: `${outDir}/t2_dol.png` });

/* ---- 状態：DOWN は破線、DESTROYED は消える ---- */
const setStatus = async (st) => { await page.locator(`#tab-dol tr[data-oid="${sam.id}"] [data-of="status"]`).selectOption(st); await page.waitForTimeout(250); };
await setStatus('DOWN');
R.down = await page.evaluate(() => [...document.querySelectorAll('#overlay .tobj-ring')].map((p) => p.getAttribute('stroke-dasharray')));
check('DOWN：円が破線', R.down.length === 2 && R.down.every((d) => d === '6 6'), JSON.stringify(R.down));
await setStatus('DESTROYED');
check('DESTROYED：記号も円も描かない', await page.locator('#overlay .tobj-sam').count() === 0 && await page.locator('#overlay .tobj-ring').count() === 0);

/* ---- MEZ ---- */
const fresh = (await objs()).find((o) => o.id === sam.id);
await setStatus('DOWN');
await setOwn(fresh.lat + 0.05, fresh.lon);   // 約 3nm（赤 12nm の内側）
await page.waitForTimeout(400);
check('MEZ：DOWN の円の中では鳴らない', await page.locator('#mezBar').isHidden());
await setStatus('ACTIVE');
await page.click('#dataSheet [data-close="dataSheet"]');
await page.waitForTimeout(400);
R.mez1 = await page.locator('#mezBar').innerText().catch(() => '');
await page.waitForTimeout(2200);
R.mez2 = await page.locator('#mezBar').innerText().catch(() => '');
check('MEZ：ACTIVE の赤い円に入ると帯（名前と秒）', /MEZ\s+SA6 SA-6\s+00:0[0-1]/.test(R.mez1), R.mez1);
check('MEZ：秒が進む', /00:0[2-3]/.test(R.mez2), R.mez2);
R.mezRing = await page.locator('#overlay .tobj-ring.mez').count();
check('MEZ：赤い円を強調', R.mezRing === 1, String(R.mezRing));
await page.screenshot({ path: `${outDir}/t3_mez.png` });
await setOwn(fresh.lat + 0.3, fresh.lon);    // 約 18nm（黄の内側・赤の外）
await page.waitForTimeout(400);
check('MEZ：赤い円を出ると消える（黄は鳴らない）', await page.locator('#mezBar').isHidden());

/* ---- 静的⇔動的 ---- */
await setOwn(fresh.lat + 0.05, fresh.lon);
await page.waitForTimeout(300);
const symPos = await page.evaluate((id) => { const r = document.querySelector(`#overlay [data-obj="${id}"] path`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sam.id);
await press(symPos.x, symPos.y, 'SA6');
await page.click('#infoSheet [data-act="objkind"]');
await page.waitForTimeout(400);
const st = (await objs()).find((o) => o.id === sam.id);
check('静的にする：kind static・状態なし', st.kind === 'static' && st.status === undefined, JSON.stringify(st));
check('静的：円の中でも MEZ は鳴らない', await page.locator('#mezBar').isHidden());
await page.click('#routeBtn');
await page.click('#dataSheet [data-tab="sol"]');
await page.waitForTimeout(200);
check('SOL：静的が1行', await page.locator('#tab-sol tr[data-oid]').count() === 1);
await page.click('#dataSheet [data-close="dataSheet"]');

/* ---- 書き出し → 消す → 読込 ---- */
R.io = await page.evaluate(async () => {
  const { objects, removeObject } = await import('/js/objects.js');
  const { applyImport } = await import('/js/ui-settings-data.js');
  const dump = JSON.parse(JSON.stringify({ type: 'penview-share', version: 2, objects: objects() }));
  [...objects()].forEach((o) => removeObject(o.id));
  const empty = objects().length;
  const done = await applyImport(dump, 'objects');
  return { empty, after: objects().length, done };
});
check('書き出し → 消す → 読込で戻る', R.io.empty === 0 && R.io.after === 2 && R.io.done.includes('TAC オブジェクト'), JSON.stringify(R.io));

/* ---- 再読込後も残る（IndexedDB） ---- */
await page.waitForTimeout(500);
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
await page.waitForTimeout(500);
check('再読込後も2つ', (await objs()).length === 2);

/* ---- 臨時空域の濃さ・ラベル ---- */
R.tempOp = await page.evaluate(async () => {
  const { updateSettings } = await import('/js/state.js');
  updateSettings({ tacTempOpacity: 70, tacTempLabels: false });
  return { op: document.body.style.getPropertyValue('--tac-temp-op'), nolabel: document.body.classList.contains('tac-temp-nolabel') };
});
check('臨時空域：濃さ 70% とラベル OFF', R.tempOp.op === '0.7' && R.tempOp.nolabel, JSON.stringify(R.tempOp));

/* ---- NAV では非表示 ---- */
await page.click('[data-mode="NAV"]');
await page.waitForTimeout(400);
check('NAV：オブジェクトを描かない', await page.locator('#overlay .tobj').count() === 0);
await page.screenshot({ path: `${outDir}/t4_nav.png` });

await browser.close();
console.log(`errors: ${errors.length ? errors.join('\n') : 'none'}`);
console.log(`NG: ${fails}`);
process.exit(errors.length || fails ? 1 : 0);
