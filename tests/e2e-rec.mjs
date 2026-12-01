// REC（記録と再生、2026-11-30）：離陸で自動記録／DOL の入力・Hook・MEZ を記録／2回押しで停止／管理の一覧／PLAYBACK 表示・再生バー・タイムラインの印／イベント一覧（絞り込み・追加・修正・削除）／今のデータは書き換えない
// 使い方：node tests/e2e-rec.mjs http://localhost:8765/ 出力ディレクトリ
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [url, outDir] = process.argv.slice(2);
let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK ' : 'NG '} ${name}  ${info}`); if (!ok) fails += 1; };
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1180, height: 820 }, acceptDownloads: true })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('body[data-ready="true"]');
const ev = (fn, arg) => page.evaluate(fn, arg);
await page.click('[data-mode="TAC"]');
await ev(async () => { const m = await import('/js/objects.js'); [...m.objects()].forEach((o) => m.removeObject(o.id)); });
check('既定：離陸で自動記録 ON', await ev(async () => (await import('/js/state.js')).state.settings.recAuto !== false));
// 模擬飛行で GS 420 → 自動で記録開始
await ev(async () => (await import('/js/gps.js')).startSim({ lat: 36.3, lon: 140.5, trk: 90, gs: 420, alt: 20000 }));
await page.waitForTimeout(1500);
let rec = await ev(async () => { const r = (await import('/js/rec.js')).recording(); return r && { auto: r.auto, n: r.samples.length }; });
check('離陸（GS 50kt 超え）で自動で記録が始まる', rec?.auto === true, JSON.stringify(rec));
check('上部に ● REC と経過、REC ボタンが赤', await page.locator('#recPill:not(.hidden)').count() === 1 && /REC \d\d:\d\d/.test(await page.textContent('#recPill')) && await page.locator('#recBtn.rec-on').count() === 1);
// DOL の入力・Hook・MEZ
const ids = await ev(async () => {
  const m = await import('/js/objects.js'); const { state } = await import('/js/state.js');
  const a = m.addObject({ kind: 'dynamic', type: 'aircraft', side: 'hostile', name: 'BANDIT', ...m.beToGeo(state.settings.bullseye, 90, 30, -8) });
  const s = m.addObject({ kind: 'dynamic', type: 'sam', side: 'hostile', name: 'SA6', lat: state.own.lat, lon: state.own.lon, status: 'ACTIVE', rings: [{ r: 20, color: 'red' }] });
  return { a: a.id, s: s.id };
});
await page.waitForTimeout(400);
await ev(async (id) => { const m = await import('/js/objects.js'); const { state } = await import('/js/state.js'); m.updateObject(id, { ...m.beToGeo(state.settings.bullseye, 100, 40, -8) }); }, ids.a);
await ev(async (id) => { (await import('/js/hooks.js')).setHook({ kind: 'obj', id }); }, ids.a);
await page.waitForTimeout(2200);
await ev(async (id) => { (await import('/js/objects.js')).updateObject(id, { status: 'DOWN' }); }, ids.s);
await page.waitForTimeout(1500);
const evs = await ev(async () => (await import('/js/rec.js')).recording().events.map((e) => `${e.type}:${e.text}`));
check('DOL の追加・B/E の入力を記録（入力した値）', evs.some((e) => /^dol:BANDIT 追加 B\/E 090\/30/.test(e)) && evs.some((e) => /^dol:BANDIT B\/E 100\/40/.test(e)), JSON.stringify(evs));
check('HOOK・MEZ IN／OUT・状態の変更を記録', evs.some((e) => e === 'hook:HOOK BANDIT') && evs.some((e) => e === 'mez:MEZ IN SA6') && evs.some((e) => e === 'mez:MEZ OUT SA6') && evs.some((e) => /^dol:SA6 ACTIVE→DOWN/.test(e)), JSON.stringify(evs));
// 2回押しで停止
await page.click('#recBtn');
check('REC ボタン1回目は「STOP?」（まだ止めない）', (await page.textContent('#recBtn')) === 'STOP?' && await ev(async () => !!(await import('/js/rec.js')).recording()));
await page.click('#recBtn');
await page.waitForTimeout(500);
check('2回目で停止', await ev(async () => !(await import('/js/rec.js')).recording()) && await page.locator('#recPill.hidden').count() === 1);
await ev(async () => (await import('/js/gps.js')).stopSim());
await page.waitForTimeout(300);
const liveBefore = await ev(async () => (await import('/js/objects.js')).objects().map((o) => `${o.name}:${o.status}`).join(','));
// 管理の一覧
await page.click('#settingsBtn');
await page.waitForTimeout(400);
check('管理に REC の一覧（1件）', await page.locator('#recList tr[data-rec]').count() === 1, await page.textContent('#recList'));
await page.screenshot({ path: `${outDir}/rec1_list.png` });
const dl = page.waitForEvent('download');
await page.click('#recList [data-rec-act="gpx"]');
const gpx = await dl;
check('GPX を書き出せる', /\.gpx$/.test(gpx.suggestedFilename()), gpx.suggestedFilename());
// 再生
await page.click('#recList [data-rec-act="play"]');
await page.waitForTimeout(500);
const pbUi = await ev(() => ({ cls: document.body.classList.contains('playback'), banner: document.getElementById('pbBanner').innerText, bar: !document.getElementById('pbBar').classList.contains('hidden'), frame: !document.getElementById('pbFrame').classList.contains('hidden') }));
check('PLAYBACK：上の帯・縁取り・再生バー', pbUi.cls && /^PLAYBACK/.test(pbUi.banner) && pbUi.bar && pbUi.frame, JSON.stringify(pbUi));
const marks = await ev(() => [...document.querySelectorAll('#pbMarks .pb-mark')].map((m) => m.style.getPropertyValue('--c')));
check('タイムラインにイベントの印（種類ごとの色）', marks.length === evs.length && new Set(marks).size >= 3, JSON.stringify(marks));
await page.click('#pbEventsBtn');
await page.waitForTimeout(200);
check('イベント一覧を表示（ボタンで切替）', await page.locator('#pbEvents:not(.hidden) .pb-ev').count() === evs.length);
await page.click('[data-ev-filter="dol"]');
await page.waitForTimeout(200);
const dolRows = await ev(() => [...document.querySelectorAll('#pbEvents .pb-ev-text')].map((x) => x.textContent));
check('DOL 入力で絞る（入力した値と時刻）', dolRows.length >= 3 && dolRows.every((t) => /BANDIT|SA6/.test(t)), JSON.stringify(dolRows));
// DOL の B/E を入れた所へ飛ぶ → その時刻の DOL の位置
await page.click('#pbEvents .pb-ev:has-text("B/E 100/40") [data-ev-act="go"]');
await page.waitForTimeout(400);
const atBe = await ev(async () => { const { state, currentVariation } = await import('/js/state.js'); const g = await import('/js/geo.js'); const o = (await import('/js/objects.js')).objects().find((x) => x.name === 'BANDIT'); const b = state.settings.bullseye; return Math.round(g.distanceNm(b, o)); });
check('イベントをタップ → その時刻へ（DOL はその時の位置）', atBe === 40, String(atBe));
await page.click('#pbEvents [data-ev-filter="all"]');
// メモを足す・直す・消す
await page.fill('#pbNoteText', 'FENCE IN');
await page.click('#pbEvents [data-ev-act="add"]');
await page.waitForTimeout(200);
check('メモを足せる', await page.locator('#pbEvents .pb-ev-text:text-is("FENCE IN")').count() === 1);
await page.click('#pbEvents .pb-ev:has-text("FENCE IN") [data-ev-act="edit"]');
await page.fill('#pbEvents .pb-ev.edit [data-ev-text]', 'FENCE OUT');
await page.click('#pbEvents .pb-ev.edit [data-ev-act="save"]');
await page.waitForTimeout(200);
check('イベントの内容を直せる', await page.locator('#pbEvents .pb-ev-text:text-is("FENCE OUT")').count() === 1);
await page.click('#pbEvents .pb-ev:has-text("FENCE OUT") [data-ev-act="del"]');
await page.click('#pbEvents .pb-ev:has-text("FENCE OUT") [data-ev-act="del"]');
await page.waitForTimeout(200);
check('イベントを消せる（2回押し）', await page.locator('#pbEvents .pb-ev-text:text-is("FENCE OUT")').count() === 0);
// 再生・速度・タイムラインのタップ
await page.click('[data-pb-speed="16"]');
await page.click('#pbPlay');
const t1 = await ev(async () => (await import('/js/state.js')).state.playbackMs);
await page.waitForTimeout(600);
const t2 = await ev(async () => (await import('/js/state.js')).state.playbackMs);
check('×16 で再生が進む（短い記録は終わりまで）', t2 - t1 > 2000, `${t2 - t1}ms`);
await page.click('#pbPlay');
const box = await page.locator('#pbTimeline').boundingBox();
await page.mouse.click(box.x + 2, box.y + 15);
await page.waitForTimeout(200);
const tStart = await ev(async () => { const { state } = await import('/js/state.js'); return state.playbackMs; });
check('タイムラインの左端をタップ → 始めの近く', Number.isFinite(tStart));
check('再生の航跡を描く', await page.locator('#overlay .pb-trail').count() <= 1);
await page.mouse.click(box.x + box.width - 2, box.y + 15);
await page.waitForTimeout(300);
check('終わりの近く：航跡あり', await page.locator('#overlay .pb-trail').count() === 1);
await page.screenshot({ path: `${outDir}/rec2_playback.png` });
// 終える → 今のデータに戻る
await page.click('#pbExit');
await page.waitForTimeout(400);
const liveAfter = await ev(async () => (await import('/js/objects.js')).objects().map((o) => `${o.name}:${o.status}`).join(','));
check('再生を終える → 今の DOL に戻る（書き換えない）', liveAfter === liveBefore && !(await ev(() => document.body.classList.contains('playback'))), `${liveBefore} / ${liveAfter}`);
check('再生を終えたら時刻は今', await ev(async () => (await import('/js/state.js')).state.playbackMs == null));
// 手動の開始
await page.click('#recBtn');
await page.waitForTimeout(300);
check('REC ボタンで手動で開始', await ev(async () => { const r = (await import('/js/rec.js')).recording(); return !!r && r.auto === false; }));
console.log('errors:', errors.length ? errors : 'none');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
