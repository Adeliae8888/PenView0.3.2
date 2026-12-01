# HANDOFF 0.3.7（2026-12-01 パブリッシュ）＝ 0.3.6 以降の修正すべて＋下のボタンの見切れ修正
- **見切れ修正**（2026-12-01 ユーザー「下のボタンについて、時間とか見切れちゃう」）：ui-strip.js fitStrip を文字の実際の幅（Range）で判定（scrollWidth の丸めで「…」になっていた）・長い値は語の境で最大3行・TOS の2段は折り返さず縮小・BULL 欄の頭の「BULL」を省略。右の列 fitMapCtrl（方位の下〜縮尺・帯の上に収める。入らなければ2〜3列、方位の左へ）。スマホの上部バーを詰める（REC 表示は「● mm:ss」）。テスト tests/e2e-strip-fit.mjs（13 画面サイズ・実際の値・右の列・上部バー）

# 0.3.6 以降（0.3.7 に含めてパブリッシュ済み）
- **REC（記録と再生）**（2026-11-30 ユーザー決定）：js/rec.js（形・保存・再生の計算・GPX）、js/ui-rec.js（記録側・REC ボタン・管理の一覧）、js/ui-playback.js（再生）
  - 記録：自機 1 秒ごと [t, lat, lon, alt, gs, trk]、イベント dol（objects.js が emit する 'objchange' から。data.obj＝入力後の状態、data.input＝入力した値）・mark・mez（毎秒 recMez で IN/OUT）・hook・stpt（nav.js が emit する 'stptPassed'、TOS ERR）・note。開始時の DOL・SOL を objects0 に
  - 離陸で自動開始（設定 recAuto 既定 ON、GS 50kt 超え）。自動で始めた記録は GS 30kt 未満が 2 分で止める。飛行中に手で止めたら着陸まで自動で始めない。REC ボタンは2回押しで停止。再読込しても 10 分以内なら続きから（'recActive'）
  - 保存：'recIndex'＋'rec:<id>'。管理に一覧（名前・再生・GPX・JSON・削除〔2回押し〕）・JSON の読み込み
  - 再生：state.playbackMs を clock.now が返す。objects.js setObjectOverride（直す操作は効かない）・hooks.js setHookOverride で、その時刻の DOL・Hook を見せる。nav.js onOwnUpdate と記録は再生中は動かない。GPS は止めて、終えたら再開
  - 画面：上に PLAYBACK の帯、画面の縁取り（オレンジ）、再生バー（再生・×1/4/16/60・タイムライン〔イベントの印、種類ごとの色、タップでその時刻へ〕・イベント・終える）、イベント一覧（絞り込み〔DOL 入力＝入力した値と時刻〕・メモの追加・時刻と内容の修正・削除）、航跡
  - テスト：unit（rec）、tests/e2e-rec.mjs（新）
- **DOL の移動（DR）**（2026-11-29 ユーザー GO）：js/motion.js（新、計算）・js/ui-motion.js（新、欄）
  - 動く DOL（航空機 上限 1500kt・艦船 40kt。MOVE_MAX_KT）は base＝{lat, lon, t}・mv＝{crs 真方位, spd} を持つ。lat・lon は今の DR 位置（objects.js advanceObjects が毎秒進めて 'objmove'。保存は base から）
  - updateObject：patch に lat・lon（位置を入れた）→ その時刻の base。mv が無ければ前の base からの方位と 距離÷経過 で補う（MIN_FIX_GAP_SEC=10 秒未満・上限超えは補わず前のまま）。mv だけ → 今の DR 位置を起点に。DOWN・DESTROYED・動けない種類 → mv なし
  - 地上（SAM・地上部隊・地点・目標・MARK）は動かさない
  - A-DOL の2段目・DOL タブ・編集シートに HDG（磁方位）・SPD kt・経過。B/E は方位 → 距離がそろってから1回だけ入れる（beCommit。途中の位置で補完が狂わないように）。編集シートは位置の欄を変えたときだけ位置を入れる
  - 地図：進行方向の線（60 秒先の DR）と名前の下に経過「+m:ss」
  - テスト：unit（motion）、tests/e2e-dol-motion.mjs（新）
- **A-DOL**（旧 DOL LIST の名前を変更）：状態を選択欄に（ACT/SLP/DWN/DES。DOWN・DESTROYED から ACTIVE などへ戻せる。ui-dol.js dolChange の data-dst）
- **B/E の入力：方位で ENTR（Enter）→ 自動で距離の欄へ**：欄に data-kp-next="選択子"（同じ行から探す、icp.js nextField）。テンキーの ENTR のあと次の欄にフォーカス（テンキーが開き直す）、PC は Enter で移る。A-DOL と DOL タブの方位に付けた。座標欄の B/E モード（1行目 → 2行目）は前から同じ動き
- **地図の画面でも版**：上部のボタンの隙間（.spacer）に .ver-chip（data-app-ver）
- テスト：e2e-input に B/E の ENTR → 距離、e2e-tac2 に状態の戻し・PC の Enter・上部の版

# HANDOFF 0.3.6（2026-11-29 パブリッシュ）＝ DOL LIST・TOS ERR と色・D-TOS・読みの重なり回避・テンキーの ⌫ と読み取り専用・ボタン名（設定／管理）・GPS 表示のタップ・版の表示
- （画面の外の DOL を縁に寄せる表示は一度入れたが、ユーザーの意図は一覧だったので取り消し）
- **テンキーにバックスペース**：RCL のキーを「⌫」（小さく RCL）に。動きは今までどおり1文字消す
- **テンキーのときスマホのキーボードを出さない**：inputmode="none" だけでは Android で出ることがあるので、テンキーの間は欄を読み取り専用（icp.js lock／unlock。ABC・閉じるで戻す）
- 検証：単体 56/56（新規 edgePoint）、e2e-input に3項目、e2e-tac2 に2項目、ほか e2e エラー 0。FUNCTIONS 762 → 767

---

# HANDOFF 0.3.5（2026-11-29 パブリッシュ）＝ 下の帯の見切れの直し ＋ TAC の OBJ ボタン ＋ README を短く（ユーザー指定「PenView 0.3.5 nav app」のみ）
- 配布：GitHub の Adeliae8888/PenView0.3.2（GitHub Pages）に上書きしていく（ユーザー決定 2026-11-29）
## GPS 表示のタップで開始／停止・版の表示（2026-11-29 ユーザー依頼）
- ui.js tapGpsPill：#gpsPill のタップで startGps／stopGps。始められない（insecure・denied）ときだけ管理を開いて理由を見せる（以前はタップで管理を開くだけ）
- 設定（#dataSheet）と管理（#settingsSheet）の一番上に .ver-line（data-app-ver、main.js の boot で APP_NAME APP_VERSION を入れる）
- テスト：tests/e2e-gps-pill.mjs（新）

## 上部のボタン名（2026-11-29 ユーザー依頼）
- #routeBtn の表示「ROUTE」→「設定」、#settingsBtn「設定」→「管理」、#settingsSheet の見出しも「管理」。id はそのまま

## D-TOS（2026-11-29 ユーザー GO）
- js/dtos.js（新）：applyDTos(route, sec)＝全部の TOS（本経路・代替）を tosOrig＋sec に（積み重ならない、0 で tosOrig を消して元へ）。setPointTos＝D-TOS 中に1点を手で直したら tosOrig＝入れた値−D-TOS。parseDTos（±MMSS・M:SS、±3 時間まで）、formatDTos、shiftClock（日をまたげば回る）
- ui-route.js：ルート設定に dtosRow（今のずれ・−1:00 −0:10 +0:10 +1:00・±MMSS 入力と SET・0）。route.dTos に残す。TAC の地点カーソルの TOS 設定も setPointTos を通す
- テスト：unit、e2e-tos の最後

## 線の読みの重なりを避ける（2026-11-29 ユーザー依頼：HOOK などの方位距離が重なって読めない）
- js/label-place.js（新）：描くたびに beginLabels()（main.js の draw）。placeLabel が線に沿った候補（中点 → 前後、上 → 下、16px → 38px）から、置いた読み・端点と重ならない最初の所を選ぶ
- Hook（一番よい所を先に）→ 2点 Hook → ルーラーの順。端点は先に reserveEnds
- テスト：unit、e2e-tac2（同じ2点の線を3本重ねても読みが重ならない）

## TAC の DOL LIST（2026-11-29 ユーザー依頼「DOL は画面内に常に表示」＝一覧を常に出す、の意味）
- js/ui-dol.js（新）：TAC のとき左上に #dolList「DOL LIST」。行＝側の色・名前・状態（ACT/SLP/DWN/DES）・ブルズからの B/E を欄で（その場で直すと位置が動く）
- 見出しのタップでたたむ（設定 tacDolListOpen）。名前のタップでその DOL を選ぶ。欄の入力中は作り直さない
- 自機からの方位距離は出さない（THREAT で足りる、ユーザー判断）。最初に入れた「画面の外の DOL を縁に寄せる」は取り消し（ユーザー「戻して」）

## TOS ERR と TOS の色（2026-11-29 ユーザー依頼）
- 帯の「TOS」項目はずれの表示なので「TOS ERR」に改名（キー tos はそのまま、設定の互換のため）
- tos.js：tosError（今の GS のままの到着と TOS のずれ秒、正＝遅れ）、tosLevel（±TOS_ON_SEC=10 以内 on＝緑、TOS_OFF_SEC=30 未満 白、30 以上 early＝黄／late＝赤）。tosTarget が delta と level を返す
- 帯の NEXT TOS・DEST TOS・TOS ERR、NAV パネルの GS に色（CSS lv-on/early/late、req-gs on/early/late）。ログは従来の gsLevel のまま
- テスト：unit に tosLevel・tosError、e2e-tos に緑と TOS ERR 表記（黄・赤の期待は新しい色の決まりに合わせた）

## TAC の OBJ ボタン（2026-11-29 ユーザー依頼：SOL・DOL・HOOK へ ROUTE を通らずに）
- 右の列（TAC だけ）に OBJ：データシートを SOL・DOL・HOOK のタブだけで開く（#dataSheet.tac-tabs）。前に見た TAC のタブで開く（既定 DOL）。ROUTE は今までどおり全部のタブ（TAC のタブを見ていたらルートのタブで開く）
- e2e-tac2 に3項目。FUNCTIONS 762 → 762（openSheet に引数を足しただけ）
- REC（記録と再生）は未実装（SPEC §10 の⑤）

## 下の帯の見切れ（2026-11-27 ユーザーの実機：タブレット縦で NEXT ETA・DEST ETA・HOOK が …）
- ui-strip.js fitStrip（新規）：欄の幅が SLOT_MIN_PX（112）未満なら2段（.rows2。画面の幅の決め打ちをやめた）。入らない値は 14px まで縮め、まだ入らなければ空白で2行、最後は 10px まで。帯の高さを --strip-h に入れ、縮尺・クレジット・カーソル座標をその上へ
- e2e-strip-fit（新規 12 項目）：600×960・390×844・1180×820・1280×800・800×1280・360×740 で欄 6／8、はみ出しなし・縮尺が帯の上
- FUNCTIONS 761 → 762

---

# HANDOFF 0.3.4（2026-11-27 パブリッシュ）＝ TOS の要求 GS
- js/tos.js（新規）：requiredGs・gsLevel（fast＝赤／slow＝黄、差 TOS_GS_TOL_KT 以内は色なし）・distAlong（今の位置からルート沿い、区間の距離は計画の区間があればそれ）・distFromDep・tosInfo（liveNav の tosNext・tosDest）・logReqGs
- strip.js：項目 nextTos・destTos（tosText＝"GS xxx\nTOS hh:mm:ss"）、stripLevel。ui-strip.js：改行は <br>、欄に lv-fast／lv-slow
- ui-nav.js reqGsHtml（ETA の行・DEST の行）。ui-route.js tosCells（ログの TOS・要求GS の列）。ui-objects.js tosRowHtml・setPointTos（TAC の地点カーソルで STPT に TOS）
- 検証：単体 55/55（新規1）、e2e-tos（新規 10 項目）、e2e・e2e-nav・e2e-route-proc・e2e-tac・e2e-tac2・e2e-input・e2e-gesture・e2e-ruler・e2e-proc・e2e-log-partial エラー 0
- 配布の zip はアプリだけ（100 ファイル未満）

---

# HANDOFF 0.3.3（2026-11-27 パブリッシュ）＝ 0.3.2 ＋ sw.js の直し
- 配布の zip はアプリだけ（tests/・tools/ を除く、100 ファイル未満。GitHub のブラウザ上げの上限）。開発用の全ソースは project files の tac/work/PenView-0.3.3/

## sw.js：同じ版番号の上げ直しで古いまま残る問題（2026-11-27 ユーザーの実機）
- 起きたこと：GitHub のブラウザ上げは1回 100 ファイルまで。0.3.2 の zip（104）が一部だけ上がり、その時の古い js が「penview-0.3.2」に保存された。上げ直しても版番号・sw.js が同じなので取り直さず、新しい index.html と古い js が混ざった
- 直し：キャッシュの名前を「penview-<置き場所のパス>@<版>」に（同じ github.io の PenView0.3.1/ と PenView0.3.2/ が消し合わない）。見るのは自分の置き場所のキャッシュだけ。保存したものを返し、裏で取り直す（次に開くと新しい）。0.3.2 までの名前のキャッシュは消す
- e2e-sw（新規）：名前に置き場所・同じ版番号で書き換えて2回目に開くと新しい・オフラインで開く。複製の置き場所で動かす（tests/e2e-sw.mjs の冒頭）
- 配布：tests/・tools/ を抜いた「-app.zip」（100 ファイル未満）も作る

---

# HANDOFF 0.3.2（2026-11-27 パブリッシュ）＝ TAC 2版目（Hook＋2点 Hook）＋ TAC の下の帯 ＋ ログの機体なし対応・DEST ETA
次は TAC 3版目（TOT/TOS＋タイムライン。計画はまだ）

## TAC 2版目：Hook＋2点 Hook（2026-11-27 ユーザー GO「Tac第2版と合わせて実装 パブリッシュ」）
- js/hooks.js（新規）：端点は参照（own／obj id／bull／fix）で持ち、描くたびに今の位置を引く（resolveRef）。setHook・clearHook・addHook2（上限 8・同じ点は不可・色は空いている順）・removeHook2・clearAllHooks・dropDeadHooks（消えたオブジェクトの Hook を外す）・measureBr・formatBr（10nm 未満は小数1桁）・hookReading・refOfHit。保存 'tacHooks'
- js/hook-render.js（新規）：hooksSvg（Hook＝自機から黄の破線、2点 Hook＝色違いの破線、2P の仮の線）。main.js hookLayerSvg が TAC のときだけオブジェクトの層の上に重ねる
- js/ui-hooks.js（新規）：2P の道具（hook2Handlers を toolHandlers に。ルーラーより先）、HOOK タブ（一覧・×・全部消す）、帯を OFF にしたときの TAC パネルの Hook の行（hookRowHtml、× で外す）
- main.js：snapHit／snapRef（TAC では自機・ブルズアイも吸い付き候補、参照つき）、'hooks' イベント、'objects' で dropDeadHooks、bindTacUi（boot を 60 行以内に）
- ui-objects.js tacActionsHtml・tacAction：地点カーソル（TAC）に HOOK／HOOK 解除

## TAC の下の帯（2026-11-27 ユーザー依頼。途中で「TAC パネルと帯は統合」に変更）
- js/strip.js（新規）：項目の定義 STRIP_ITEMS（自機・航法・燃料・TAC・時間）、normalizeStrip（4〜8、既定 OWN B/E・TRK・GS・ALT・HOOK・THREAT）、stripValue、nearestThreat
- js/ui-strip.js（新規）：renderStrip（毎秒・自機・Hook・オブジェクトの変化で）、欄の長押し（PC はクリック・右クリック）で項目の一覧、ストップウォッチ（タップで 開始 → 停止 → 0、保存しない）、設定「TAC：下の帯」（表示・欄の数・各欄）
- 帯を出している間は body.tac-strip-on で左下のデータパネルを隠す（統合）。帯を OFF にするとパネルに戻る。スマホ縦は2段（--strip-half）
- mez.js mezRows（判定し直さずに今の警報の行）。state.js 設定 tacStripOn・tacStrip
- index.html：2P ボタン（.tac-only）・帯・項目の一覧・2P の案内・HOOK タブ・設定の節。sw.js に新しい js 5本

## 検証（0.3.2）
- 単体 54/54（新規：Hook の参照の解決・BR の表記、帯の欄の数・値・一番近い脅威）
- e2e-tac2（新規 30 項目）：HOOK → 帯に BR／パネルは隠れる／自機・対象を動かすと変わる／HOOK B/E／帯 OFF でパネルに Hook の行／2P で SA6 → BULL・追従・1本で終わる／DESTROYED で ---・線を隠す／再読込で残る／HOOK タブの × と全消去／削除で Hook も消える／欄の項目選び・ストップウォッチ・長押し・欄の数 8・NAV では出ない・スマホ縦は2段
- e2e・e2e-nav・e2e-route-proc・e2e-tac・e2e-input・e2e-gesture・e2e-ruler・e2e-proc・e2e-log-partial エラー 0。e2e-demo・e2e-data・e2e-iac・e2e-aip・e2e-charts は実データ（zip・PDF）が手元に無く未実行
- FUNCTIONS 690 → 746（増 56、減 0）。60 行超は createView のみ

---

# 0.3.1 の後・0.3.2 に含む

## ログ：機体・形態なしでも使える／データパネルに DEST の ETA（2026-11-26 ユーザー依頼）
- flightplan.js：性能が欠けていれば computePlan は `ok:false, partial:true` で区間を返す（partialLeg・partialPlan 新規。computeChain に legFn 引数）。針路・距離・高度は出し、時間は STPT の速度（無ければ形態の巡航速度）の一定速、燃料は NaN。燃料系（estimateFuel・projectLanding・fuelGates・警告）は ok:false のまま動かない
- nav.js etaTable：partial も対象。飛行中、計画の時間が分からない区間は今の GS で概算。liveNav に destEta・destEte・destName（アクティブが目的地なら無し）
- ui-route.js renderLogTab：partial でも表を出し、分からない値は ---（whole）、下に「不明：…」の注記。ui-nav.js：DEST の行（destHtml）、燃料は「FUEL ---　燃料計算不可：…」
- 検証：単体 52/52（新規1）、e2e-log-partial（新規 6 項目）、e2e・e2e-nav・e2e-route-proc・e2e-tac・e2e-input・e2e-gesture・e2e-ruler・e2e-proc エラー 0。e2e-demo は RJAH の zip が手元に無く未実行
- FUNCTIONS 687 → 690（増 3：partialLeg・partialPlan・destHtml）

---

# HANDOFF 0.3.1（2026-11-27 パブリッシュ）＝ TAC 1版目 ＋ 実機テストの指摘の修正
0.3.1 の内容は、この節（実機テストの指摘・テンキー・ユーザーポイントの編集）と次の節（TAC 1版目）の2つ。次は TAC 2版目（Hook＋2点 Hook。計画は決定待ち）

## 実機テストの指摘の修正（2026-11-26〜27）
ユーザーの実機テスト（Android スマホ・タブレット）の指摘3点

## できたこと
1. **GPS「不可」の原因を出す**（gps.js）：原因はコードからは特定できず（Playwright の許可ありでは受信できる）。考えられるのは ①https でないページ（LAN の http:// 等）②Chrome アプリ自体の Android の位置情報の権限 ③サイトの位置情報が「ブロック」
   - startGps：isSecureContext でなければ状態 'insecure'（「GPS 不可（https でない）」）。権限の状態（navigator.permissions）と最後のエラーを覚える（watchPermission・onGpsError）
   - 拒否（PERMISSION_DENIED）のときは受信をやめボタンを「受信開始」に戻し、上部の帯と設定の画面に直し方（gpsDiagnosis）。時間切れ・取得不可は受信を続ける（LOST）
   - 前回 GPS を受信していたら起動時に再開（設定 gpsOn・resumeGps）
2. **座標は選択中の形式で記号・小数点なしでも入る**（coords.js setInputFormat・parseCompact）：DDM＝N3612234E14024234（36°12.234′）、DMS＝N361214…（秒の小数も）、DD＝N3620123（36.20123°）。MGRS 選択中は DDM で読む。記号・小数点つきは今までどおり。main.js が設定の coordFormat を渡す
3. **ICP 風テンキー**（js/icp.js 新規）：タッチ端末（pointer: coarse）で input[type=number] と input[data-kp="coord"] を押すと画面下に。OS のキーボードは出さない（inputmode="none"）。スクラッチパッドに貯めて ENTR で欄へ（change、data-kp-enter のボタンも押す）
   - 座標：LAT → ENTR → LNG → ENTR。空の LAT で 2＝N・8＝S、空の LNG で 4＝W・6＝E（他の数字は N／E を補う）。表示は形式どおりに ° ′ を補う（prettyAngle）。B/E キーで BRG/RNG、ABC で OS のキーボード、RCL＝1文字消す、CLR
   - 数字：CLR・−・.・RCL・ENTR
   - 座標の欄：ブルズアイ・座標へ移動（ENTR で「設定」「移動」も押す）・ユーザーポイント・オブジェクトの位置・SOL の座標・背景地図の位置合わせ。ルートの追加欄は地点名が主なので OS のキーボードのまま
   - 設定「入力」：テンキーの ON/OFF（icpKeypad、既定 ON）と記号なし入力の説明

## 検証
- 単体 51/51（新規：記号なしの数字を DDM／DMS／DD で読む・南西・分秒 60 以上は不可・記号つきは形式によらず同じ）
- e2e-input（新規 16 項目）：GPS 許可あり → 受信・権限「許可」・再読込で再開／拒否 → 「GPS 不可」と直し方・帯・ボタンが戻る／PC で N3612234E14024234 → 移動／PC ではテンキーなし／タッチ：テンキーが出て inputmode none、LAT（2＝N）・LNG（E を補う）・ENTR で移動、RCL と B/E 045/30、数字 GS 500、ABC、設定 OFF
- e2e・e2e-nav・e2e-gesture・e2e-ruler・e2e-proc・e2e-route-proc・e2e-tac すべてエラー 0
- FUNCTIONS：659 → 679（増 20：bindIcp・closeIcp・ensure・enter・gpsDiagnosis・icpEnabled・icpOpen・keyHtml・onGpsError・openIcp・parseCompact・press・prettyAngle・render・resumeGps・setInputFormat・setMode・toKeyboard・typeKey・watchPermission・減 0）。60 行超は createView のみ

## 追加（2026-11-27 ユーザー依頼）
- テンキーを画面の半分ほどに：横長は左下（幅 50vw・高さ 55vh。右の設定シートと重ならない）、縦長は下半分（50vh）。キー・表示の文字も画面の高さに合わせて大きく。開いた欄はシートの上端へスクロール
- B/E の入力：方位は3桁（000〜359。360 以上の桁は受け付けない）で自動で距離の行へ、距離は小数可（RNG 5文字まで）。表示は上に「BULL から 磁方位 / 距離 359/12.5」、行は「359°」「12.5nm」（beShown・beValue・typeBe）
- e2e-input に3項目（3桁で距離へ・表示、画面の約半分、359/12.5）。B/E の既存項目は ENTR を1つ減らした（方位3桁で自動で進むため）。FUNCTIONS 679 → 682

## 追加：ユーザーポイントの編集（2026-11-27 ユーザー依頼）
- points.js updateUserPoint（名前は大文字 12 文字・位置・メモ 40 文字。名前が空・位置が数でなければ直さない）
- 編集シート（ui-data.js openUserPointEditor、地点情報のシートを使う）：名前・メモ・位置（ICP テンキー・記号なし入力可）・保存・削除。地図で選んだユーザーポイント（map-render nearPoints の userId → selectHit）の地点カーソルに「ユーザーポイントの編集」（NAV・TAC 共通）、ポイントの一覧の各行に「編集」
- 編集した位置・名前はルートにも反映（route.js relinkUserPoint：全ルートの点・代替経路・BINGO 地点のうち、位置が編集前と同じで名前か定義が編集前の名前のもの）
- e2e-input に6項目（地図から編集・ルートへの反映・地図の名前・一覧から・読めない位置は保存しない・削除）。FUNCTIONS 682 → 687

## 追加：GPS「不可」の原因が判明（2026-11-27）
- ユーザーは端末のファイル（content://com.google.android.apps.nbu.files.provider/…）として開いていた。https でないので Chrome は確認も出さずに位置情報を断る（Service Worker も登録できずオフラインにもならない）
- gpsDiagnosis の文を、端末のファイルのときは「端末のファイルとして開いています」、直し方に「GitHub Pages の https で開き、アプリをインストール → 以後オフラインでも GPS」
- e2e-input ⑤（第3引数に https でない URL。例 http://<LAN の IP>:8765/）で「GPS 不可（https でない）」と直し方を確認

## 残り・気づき
- GPS は実機で再確認が要る（設定の画面に出る原因の文を見てもらう）
- 燃料の入力（ui-nav の openKeypad）は今までのテンキーのまま

---

