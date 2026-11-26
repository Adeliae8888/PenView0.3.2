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

