# COUNTER-CUE DOJO / カンキュー道場 仕様書

最終更新: 2026-12-28

本書は、これまでの実装内容・設計判断・検証手順・現在のリポジトリ状態をまとめ、開発を引き継ぐための正式仕様書です。

---

## 1. プロダクト概要・設計思想

- **タイトル**: **COUNTER-CUE DOJO / カンキュー道場**（冠称バッジ: `看・究` / `緩急`）
- **アプリ名（ホーム画面・ブラウザタブ）**: `COUNTER-CUE`。アイコンは `public/icon-{192,512}.png`、`apple-touch-icon.png`、Android 用の `icon-maskable-512.png`（安全枠内に収めた版）。
- **キャッチコピー**: 見る・判別する・次に活かす
- **コンセプト**: 格闘ゲームの差し合い（ニュートラル）をさばきながら、状況ごとの相手の手癖を観察・記憶・対策し、さらには相手の行動変化（適応）まで読む認知トレーニング PWA です。
- **対象環境**:
  - モバイル横画面の固定ステージ **`844 × 390`**（`ResizeObserver` による等倍スケーリング、縦画面表示時は `.rotate` 案内画面をオーバーレイ表示）
  - オフライン動作対応（Service Worker 事前キャッシュ。フォントも同梱）
  - 配信先: Cloudflare Workers（静的配信。`wrangler.jsonc`）
- **学習導線**:
  1. `体験チュートリアル`（約3分・時間制限なし。実際のパッドで操作する）
  2. `座学`（時間無制限・相手の行動の割合から期待値と丸い手を学ぶ）
  3. `打ち込みドリル`（型打ち / 記憶連戦・ニュートラルなし）
  4. `稽古（実戦）`（90秒×2本・差し合い＋記憶＋適応のスコアアタック）
- **主要な設計原則**:
  - **反応ゲーム化の防止**: 読み合い入力待ち（`decide`）中は操作ボタンを一切光らせません。
  - **現実的な差し合いテンポ**: 差し合い課題の間隔は 3〜10 秒台の幅広い揺らぎを持たせます（`taskGapByTempo`）。
  - **公平なスコアアタック**: ラウンド1開始前に全スロットの「相手の癖」を提示します。開始時の癖はそのまま伝え、判定も「知っている」前提にします。適応で癖が変わった後は、反応から読みます（最適解は非表示）。
  - **段階的な補助剥離（`AssistProfile`）**: 難易度上昇に合わせて、履歴カンペ・敵行動テキスト・最適手コーチを段階的に剥がします。

---

## 2. 画面構成と遷移

`src/App.tsx` の `View` 型で管理する全画面は以下のとおりです。

| View 名 | 役割 | 主な遷移 |
| --- | --- | --- |
| `title` | タイトル画面 | 中央主 CTA `稽古を始める` → `seenTutorial` がなければ `tutorial`、以降 `setup`（遊び方が未読なら `howTo` を挟む） |
| `tutorial` | 体験チュートリアル（4.3） | 稽古から: 修了・スキップとも、遊び方が未読なら `howTo` → `setup`。座学から: `quiz` に戻る |
| `howTo` | 遊び方解説（早見表。初回の稽古前に一度だけ自動表示・`seenHowTo` で制御） | `わかった` → 遷移元（`title` または `setup`） |
| `setup` | 稽古の設定（レベル / 移動方式 / ボタン配置入替） | `始め` → `game` / `カスタム` → `custom` / `戻る` → `title` |
| `custom` | カスタム稽古の設定（3.9） | `始め` → `game` / `戻る` → `setup` |
| `quiz` | `基本ガイド`（入口） / `座学` の2タブ画面 | `体験チュートリアルを始める` → `tutorial` / `打ち込みドリルへ` → `drill` / `終了` → `title` |
| `drill` | `DRILL SETUP` → `型打ち` / `記憶連戦` → `苦手カルテ` | `実戦へ（稽古）` → `game` / `やめる` → `title` |
| `game` | 実戦モード（`Match` エンジン駆動） | 終了 → `result` / `やめる` → `title` |
| `result` | 試合結果（読み率を主役に、差し合い率・先読み成功回数・得点・スロット別履歴。得点は小さく添えるだけで、自己最高とシェアは読み率で決める。カスタム・参考記録・無効試合でも同じ項目を出す） | `もう一度` → `game`（カスタムでは `カスタム設定へ` → `custom`） / `推移を見る` → `records` / `タイトルへ` → `title` |
| `records` | 成績の推移（5.6） | タイトルの `成績` か結果画面の `推移を見る` → `もどる` で元の画面 |
| `about` | このアプリについて（保存・アクセス解析・フォントの告知、全データの削除） | タイトル右上の `i` → `もどる` |

### タイトル画面のUI階層
- **縦4段メニュー（`.title-menu`、上から順）**: `遊び方`・`成績`（半分ずつ） → `チュートリアル/座学` → `稽古を始める` → `打ち込みドリル`。初回は上から辿り、慣れたら主 CTA を直接押せる並び。
  - 4つは同じ幅・形・書体・枠の1系統で、優先度は塗りと高さだけで表す（主 CTA: 朱の塗り / 学習・ドリル: 同一の枠ボタン / 遊び方・成績: 薄い枠ボタン）。
- **左上（`.title-utils.left`）**: `ver. MM/DD HH:MM`（タップで更新確認、更新があると `更新する`）。
- **右上（`.title-utils`）**: 効果音のオン/オフ、`このアプリについて` のアイコン。
- **右下**: `ご意見・不具合報告` の下線リンク（5.7）。
- **常駐オーバーレイ**: 縦画面案内（`.rotate`）、PWA更新トースト（`UpdateToast`）

---

## 3. 実戦モード（`Match`）詳細仕様

コアロジックは `src/core/match.ts`（外部クロック `now` ミリ秒で駆動される純粋クラス）に集約されています。

### 3.1 フェーズ遷移

```text
roundStart
  └─▶ neutral ──(課題返し or 牽制到達 + 追撃ボタン)──▶ cutIn
        ▲                                               │
        │                                               ▼
      resume ◀── result ◀── (shimmyConfirm) ◀────── decide
        │
        └─(残り時間 <= 0)──▶ roundBreak ──▶ 次ラウンド roundStart
                         └─(最終戦終了)──▶ matchResult
```

### 3.2 主要タイミング定数（`src/core/match.ts`）

| 定数 | 値 | 内容 |
| --- | --- | --- |
| `timing.roundStart` | `1500ms` | 2本目以降の開始演出時間 |
| 1本目の開始 | 時間制限なし | 事前偵察カードを表示し、`開始` ボタンか攻撃ボタン（表示から400ms以降）で始める |
| `timing.round` | `90_000ms` | 1本の制限時間（全級共通） |
| `timing.cutIn` | `760ms` | 移行カットイン演出時間。課題への入力が読み合いの選択に化けないための間も兼ねる |
| `timing.sweepCutIn` | `1200ms` | ダウンを取る追撃（`sweepCombo`）の演出時間 |
| `timing.decide` | `1800ms` | 読み合い選択の制限時間 |
| `timing.shimmyConfirm` | `950ms` | シミー誘発後の確反受付時間（初級は `introShimmyConfirm: 1200ms`） |
| `timing.result` | `1400ms` | 決着表示時間（初級は `introResult: 2400ms`） |
| `timing.resume` | `300ms` | 決着から差し合い復帰までの間合い時間 |
| `timing.roundBreak` | `4000ms` | ラウンド間の休憩表示時間 |
| `timing.offenseWindow` | `1400ms` | 追撃ボタン（`追`）の受付猶予時間 |
| `maxOffenseGauge` | `2` | 追撃ゲージ最大本数 |
| `offenseEmptyLockMs` | `520ms` | ゲージ0本で自牽制→追撃を押した際の硬直時間。追撃窓が閉じるはずだった時刻までは次の牽制も出せない |

### 3.3 差し合い（`src/core/neutral.ts`, `src/core/spacing.ts`, `src/core/scheduler.ts`）

- **間合い（`distance`: `0..100`）**:
  - 相手側のベース間合い `Spacing` は決定論的キーフレーム曲線（`retarget: [1200, 3200]ms`, `tau: 900ms`, 3波ノイズ `noiseAmp: 3`, 端マージン `margin: 12`, 初期値 `50`）。経過時間は `neutral` 中かつ敵非ビジー時（課題・予備動作・強牽制の発生中・追撃窓以外）のみ進みます。
  - プレイヤー移動オフセット: 前進 `55/s`・後退 `45/s`（慣性なし）。しゃがみ中・硬直中・強牽制発生中・追撃窓の間は停止します。ラウンドごとにリセット。
  - 強牽制の発生中は相手も自分も歩かないため、間合いは着弾まで動きません。その間に出るはずだった課題は、着弾まで待ちます。
- **課題間隔（`taskGapByTempo`）**:
  - `slow`: 基本 `[3200, 6800]ms`、確率 `25%` で長待機 `[7000, 10000]ms`
  - `fast`: 基本 `[2600, 5200]ms`、確率 `20%` で長待機 `[5500, 8500]ms`
- **課題3種**:

| 課題 | 表示 | 反応猶予（基準） | 予備動作 | 正解入力 | 遷移ルート | 遷移先スロット |
| --- | --- | --- | --- | --- | --- | --- |
| `jump` | 飛 | `950ms` | `0ms` | `▼`＋`強`（斜め下 `↙`/`↘` 可） | `antiairDash` | `A`（起き攻め） |
| `rush` | 突 | `850ms` | `0ms`（オーラ即時） | `弱` | `sweepCombo` | `A`（起き攻め） |
| `whiff` | 振 | `1050ms` | `260〜420ms`（早押しは `early` ミス） | `◀` → `強`（`back` 押し中可） | `sweepCombo` | `A`（起き攻め） |

  - 反応猶予には `level.taskLimitScale`（`expert` のみ `0.85`）が乗算されます。
  - 距離別出現重み `taskWeights(distance)`: 下限 `floor = 0.12` を保ちつつ、近距離で `jump`/`rush`（`floor + close * 0.6`）、遠距離で `whiff`（`floor + far * 0.9`）が優遇されます。
- **能動牽制（弱 / 強）**:
  - **弱牽制（`light`）**: リーチ `keiseiReach = 24`、空振り硬直 `keiseiWhiffLockMs = 550ms`、クールダウン `keiseiCooldown = 1000ms`（課題直後 `150ms`）。
  - **強牽制（`heavy`）**: リーチ `heavyPokeReach = 47`、発生 `heavyPokeStartupMs = 280ms`、ヒット/ガード後硬直 `heavyPokeHitRecoveryMs = 160ms`（ただし追撃ボタンによるキャンセル可能）、空振り硬直 `heavyPokeWhiffLockMs = 950ms`、クールダウン `heavyPokeCooldown = 1800ms`。
  - 到達時は `pickSlot` で `A`（ヒット扱い→`sweepCombo`）または `B`（ガード扱い→`guardString`）が選ばれ、追撃窓が開きます。
  - 絵はリーチに合わせて踏み込みます（`stageView.ts` の `lightLunge` / `heavyLunge`）。拳の先が相手の体に届く距離だけが当たりです。間合いで攻撃ボタンは光りません。
- **追撃ゲージ（2本制）**:
  - ラウンド開始時に `2` 本へ回復。
  - N課題返し成功時は追撃コスト `0` かつゲージ `+1` 回復（上限 `2`）。
  - 自牽制（弱/強）ヒット・ガードからの追撃はコスト `1` を消費。ゲージ `0` 本で押すと `offenseEmptyLockMs = 520ms` の硬直ペナルティ。
  - 読み切りか先読み（`isRead(verdict)`）の達成時に `+1` 回復（上限 `2`）。
  - 追撃後の攻防（`cutIn` / `decide` / `shimmyConfirm`）が中断で破棄されたら、その追撃で払ったコストを返します。
- **一時停止と中断（`Match.interrupt`）**: 止めて考える時間を得にさせません。見えている課題や攻防は破棄し、再開後に新しく始めます。
  - 手動・自動とも、まだ見えていない次の課題は、種類も残り時間もそのまま引き継ぎます。硬直の残りと発生中の強牽制も続きます。追撃窓は閉じ、その窓が閉じるはずだった時刻まで次の牽制は出せません。
  - 再開から `timing.resumeMargin = 600ms` 以内に次の課題が見えるはずなら、`600ms` 後まで延ばします（1課題につき1回だけ。硬直と牽制できない時間の残りも同じだけ延びる。強牽制の発生中は延ばさない）。
  - 手動（`一時停止` ボタン）: 課題の表示中か予備動作が見えた後（強牽制の着弾待ちを含む）なら、差し合いのミス1回（`reason: 'paused'`、表示は `一時停止`）。`neutralRate` に入ります。`cutIn` / `decide` / `shimmyConfirm` 中なら `voided = true`（3.7）。
  - 自動（フォーカス喪失・画面の非表示・縦画面）: ミスにも `voided` にもしません。ただし `cutIn` / `decide` / `shimmyConfirm` 中の攻防を破棄した回数を試合ごとに数え、`toleratedInterruptions = 2` 回までは許し、3回目から参考記録（`interruptedTooOften`、3.7）にします。フォーカス喪失と画面の非表示が続けて起きても1回です。返却などの扱いは回数によらず同じです。

### 3.4 2スロットとカットイン3ルート

- **スロット（`src/packs/sf6.ts`）**:
  - `A`: `起` 起き攻め（`#a92a19`、相手ダウン中）
  - `B`: `守` ガードさせて有利（`#1f4a7a`、相手立ちガード中）
- **カットイン3ルート（`CutInKind`）**:
  - `antiairDash`: 対空成功→ダウンしている相手へダッシュ密着（コンボ演出なし）
  - `sweepCombo`: 3段コンボ（弱→強→足払い）で相手を放物線状に浮かせバウンドダウン→密着起き攻め
  - `guardString`: 3段ガード連携（青盾エフェクト）→立ちガード有利密着

### 3.5 読み合い4択・シミー確反・操作系

- **ボタン対応（`optionFor`）**:
  - `light`（`弱`） → `meaty`（重ね打撃）
  - `heavy`（`強`） → `delayed`（遅らせ打撃・中級以上のみ有効）
  - `throw`（`投`） → `throw`（投げ）
  - `back`（`◀`） → `shimmy`（シミー、`requiresEvidence: true`）
- **シミー誘発時の確反確認（`shimmyConfirm`）**:
  - 観察が `techWhiff`（投げ抜けスカり）または `reversalWhiff`（無敵暴れをガード）の場合: 必須入力 **`heavy`（強）**
  - 観察が `parryWhiff`（パリィ空振り）の場合: 必須入力 **`throw`（投）**
  - 制限時間内の正解で確反成立（`PUNISH`、適応判定を実行）。誤ボタン・時間切れは `miss`（`Match` では `grade: 'none'`、`Drill` では `grade: 'loss'` / `timeout` として `shimmyFailed` を記録し、適応判定はスキップ）。
- **操作デバイス**:
  - 移動: レバーレス（`lever`、離散4方向ボタン） / 仮想スティック（`stick`、8方向45°セクタ、`deadZone = 10px`、`src/ui/VirtualStick.tsx`）
  - 攻撃ボタン配置入替: 既定 `{ tl: 'light', tr: 'heavy', bl: 'throw', br: 'offense' }`
  - キーボード対応（`src/ui/keyboard.ts`）: `W`/`A`/`S`/`D`（移動）、`U`/`I`/`J`/`K`（攻撃。画面の左上・右上・左下・右下に対応し、配置を変えるとキーも追従する。初期配置では弱・強・投・追）。マウスのある端末か、キーを一度使った端末では、ボタンにキー名を表示する

### 3.6 SF6 8手癖マトリクス（`src/packs/sf6.ts` v6）

呼び方: 守る側が遅らせる行動は `ファジー◯◯`、攻める側は `遅らせ` で統一します。`ファジー投げ抜け` が通称「遅らせグラップ」であることは、座学の凡例で説明します。結果を伝える文（`投げ抜けされた` など）は短い呼び方のままです。

相手の行動の表示（`src/ui/text.ts` の `rivalAction`）は、見分けられない行動を言い当てません。`counterHit` は、重ね打撃なら `最速暴れ`、遅らせ打撃なら（ファジー投げ抜けとファジー暴れのどちらもあるため）`ファジー行動` とします。

`◎`=`big`（2点）、`○`=`gain`（1点）、`△`=`none`（0点）、`×`=`loss`（-1点）。括弧内は観察キー（全18種）。

| 相手の手癖 \ 自分の択 | 重ね打撃 (`meaty`) | 遅らせ打撃 (`delayed`) | 投げ (`throw`) | シミー (`shimmy`) |
| --- | --- | --- | --- | --- |
| ガード (`guard`) | △ (`blocked`) | △ (`blocked`) | ○ (`thrown`) | △ (`guarding`) |
| ファジー投げ抜け (`delayTech`) | △ (`blocked`) | ◎ (`counterHit`) | △ (`teched`) | ◎ (`techWhiff`) |
| 最速暴れ (`mash`) | ◎ (`counterHit`) | × (`gotHit`) | ○ (`thrown`) | × (`jabHit`) |
| ファジー暴れ (`fuzzyMash`) | △ (`blocked`) | ◎ (`counterHit`) | ○ (`thrown`) | △ (`lateJab`) |
| 無敵暴れ (`reversal`) | × (`reversal`) | × (`reversal`) | × (`reversal`) | ◎ (`reversalWhiff`) |
| 最速ジャンプ (`fastJump`) | ○ (`jumpCaught`) | △ (`jumped`) | × (`throwJumped`) | △ (`jumpedAway`) |
| ファジージャンプ (`fuzzyJump`) | △ (`blocked`) | ○ (`jumpCaught`) | ○ (`thrown`) | △ (`jumpedAway`) |
| パリィ (`parry`) | × (`parried`) | △ (`parried`) | ◎ (`parryThrown`) | ◎ (`parryWhiff`) |

投げはすべて、起き上がりや硬直の終わりにぴったり重なるもの（完全な投げ重ね）として扱います。

- ファジー行動は、動く前に数フレームのガードがあります。そこに重なった投げは、`ファジー投げ抜け` 以外のすべてを掴みます。
- 起き上がりや不利フレームからの `最速ジャンプ` は、投げ無敵のうちに飛び、投げられる隙が残りません。このため投げでは掴めません。

### 3.7 判定・評価・スコア（`src/core/judge.ts`, `src/core/summary.ts`）

- **`Verdict`（8種）**: `foresee`（先読み）/ `read`（読み切り）/ `safe`（安全な選択）/ `probe`（仕掛け）/ `repeat`（単調）/ `lucky`（たまたま）/ `miss`（見落とし）/ `timeout`（時間切れ）。
  - **読み合いの流れ**: 自分の択が勝つ → 相手が嫌がって手を変える → 変化を先読みして倒す → また変える。どの択から始めても回ります。
  - `foresee`: そのスロットで勝ったあと、適応ルールの切替先へ相手が実際に移り、その変化がまだ見えていないうちに今回の択がそれに勝ったとき。勝ったときと同じ択を繰り返した場合は、勝っても先読みに数えません。シミーの確反ミス（`Observed.unpunished`）と事前偵察は「勝った」に含めません。
  - **手癖の候補（`candidates`）**: 勝った直後は、いま倒した手癖だけを候補とします（切替先は `switchTargets` で別に扱う）。次の反応を見たあとは、それと矛盾しない切替先も候補に加わり、反応を見るたびに絞られます。例（中級）: 投げが決まる → 打撃がガードされる = `ガード` か `ファジー投げ抜け`。`judge` と `advise` は同じ候補を使います。
  - 切替を狙ったのに外れた場合（相手が変わらなかった、または別の手に変わった）: それまでの候補と切替先のどれにも負けない択なら `probe`、負けうるなら `miss`。変わらなくても元の根拠だけで安全な択だったときは `safe` のまま。
  - 分かっている情報での最適択: 勝てば `read`。相手がすでに切り替えていて勝てなければ `safe`。
  - `requiresEvidence: true` な択（`shimmy`）は、候補全件に有利であると根拠づけられるか、先読みが当たったときを除き、ヒットしても `lucky` 扱い。
  - 同じ候補のまま、反応で何も絞れない択を繰り返すと `repeat`。
- **読み率（`readRate`）**: `(foresee + read + safe) / total`。`total` は `informed === true` な全決断から、`外れても妥当だった先読み` を除いた数です。残りがなければ読み率なし（`―`）。
  - **外れても妥当だった先読み（`soundAttempt`、`Decision.unmetForesight`）**: 次をすべて満たす決断です。
    1. そのスロットで勝った直後の一手で、勝った択とは別の択を選んだ。
    2. 判定が `probe`（読んだ変化は起きず、どの候補と切替先にも負けない択だった）。
    3. 起こりうる切替にその択が勝つ確率（`foresightOdds` = 切替確率 × 勝てる切替先の重みの割合を、手癖の候補で平均したもの）が `50%` 以上。相手の実際の手癖は使わず、見えた反応だけで決まる。
  - 当たれば `foresee` として成功に数え、外れても読み率は下がりません。見込みが `50%` 未満の試みは当て推量とみなし、外れれば分母に残ります。負けうる択で外れたとき（`miss`）も同じです。
  - 見込みの条件がないと、勝つたびに当てずっぽうで択を変えるだけで外れが消え、読み率が上がります。条件があれば、固定パターンも当てずっぽうも、除外で読み率は `3` ポイントも上がりません（`patterns.sim.test.ts` で検査）。
- **公式記録条件**: `!voided && !interruptedTooOften && neutralRate !== null && neutralRate >= 0.7`（`neutralFloor = 0.7`）。`cutIn` / `decide` / `shimmyConfirm` 中の手動一時停止は思考時間稼ぎ防止のため `voided = true`。同じ場面の自動の中断は、1試合に3回以上で `interruptedTooOften = true`（無効試合ではなく参考記録）。どちらも一時停止画面と結果画面に理由を出し、両方に当たるときは無効試合とします。
- **スコア計算式**:
  `neutralHits * 100 + keiseiHits * 50 + Σ(foresee: 400, read: 300, safe: 150, probe: 80, 他: 0)`
  - 安定して稼げるのは読み切り、最高得点は先読みの連続です。先読みは外れることもあるため、読み率は読み切り中心のほうが高くなります。

### 3.8 適応アルゴリズム＆難易度別設定表

#### 適応ルール（`sf6.adaptations`、全10件）

自分の択が勝つ（◎・○）組み合わせには、どのレベルでも必ず規則が1つ当てはまります（`src/core/foresee.test.ts` で検査）。`最速ジャンプ` のあるレベル（上級・達人。カスタムとドリルは選んだ手癖しだい）では、投げとシミーへの対応が変わります。遷移先の括弧内は重みです。

| 自分の択 | 遷移元 (`from`) | 遷移先（初級・中級） | 遷移先（上級・達人） |
| --- | --- | --- | --- |
| `throw` | `guard`, `mash`, `fuzzyMash`, `fuzzyJump` | `delayTech` | `fastJump`(4)、3連続成功から `delayTech`(1) も |
| `throw` | `parry` | `delayTech`(1), `mash`(1) | `fastJump`(3), `mash`(1)、3連続成功から `delayTech`(1) も |
| `shimmy` | `delayTech`, `reversal`, `parry` | `guard`(1), `mash`(1) | `guard`(2), `fastJump`(1) |
| `delayed` | `delayTech`, `fuzzyMash` | `mash`(1), `reversal`(1), `guard`(1) | 同じ |
| `delayed` | `fuzzyJump` | （なし） | `guard`(1), `parry`(1) |
| `meaty` | `mash` | `guard`(1), `reversal`(1), `parry`(1) | 同じ |
| `meaty` | `fastJump` | （なし） | `guard`(2), `parry`(1) |

- 勝つたびに `min(0.95, firstChance + chancePerRepeat * (連続成功数 - 1))` の確率で、`to` のうち現在レベルに存在する手癖へ重みに応じて切り替わります（`switchChance`, `switchWeights`）。◎と○の区別はありません。
- **上級・達人は投げを嫌がりにくい**: 投げは受けても安く済むため、多くはそのまま守りを続けます。投げに勝たれたときの確率は、上限を掛ける前に `0.55` 倍します（`reluctance`）。そのスロットの直近3択（今回の投げを含み、事前偵察は除く）に `重ね打撃` があれば、飛ぶと落とされるので、さらに `0.5` 倍します。打撃を見せずに投げ続けるほど、投げられないバックジャンプ（`最速ジャンプ`）で逃げます。投げ抜けは、投げられ続けたときの最後の手段です。

| ガードに投げが成功したあとの切替確率 | 1回目 | 2連続 | 3連続 |
| --- | --- | --- | --- |
| 上級（直近に重ね打撃なし） | `36%` | `61%` | `85%` |
| 上級（直近に重ね打撃あり） | `18%` | `30%` | ― |
| 達人（直近に重ね打撃なし） | `47%` | `77%` | `95%` |
| 達人（直近に重ね打撃あり） | `23%` | `39%` | ― |

- 読み合いの循環の例。初級・中級: 投げ → 投げ抜け → シミー → ガード → 投げ。上級・達人: 投げ → バックジャンプ → 重ね打撃 → ガード → 投げ。
- 反応を見ない固定パターン（1〜3択のすべての並びの繰り返し）は、どのレベルでも、根拠に従うボットに得点・読み率とも届きません（`src/core/patterns.sim.test.ts` で検査）。
- 連続成功数は、同じスロットで同じ択が同じ反応に続けて勝った回数です（`streak`）。別の択を挟むか、シミーの確反をミスすると途切れます。同じ択で勝っても、相手の反応が前と違えば `1` から数え直します（例: パリィを投げた次に最速暴れを投げた）。偵察は数えません。

#### 難易度比較表

| レベル | 解放択 | 手癖数 / 内容 | `firstChance` / `chancePerRepeat` | `taskLimitScale` | `AssistProfile`（履歴 / 敵文字 / コーチ） |
| --- | --- | --- | --- | --- | --- |
| `intro`（初級） | 3択（遅らせなし） | 4種（ガード/ファジー投げ抜け/最速暴れ/無敵暴れ） | `0.20` / `0.25` | `1.0` | `true` / `immediate` / `always` |
| `middle`（中級） | 4択 | 6種（＋ファジー暴れ/パリィ） | `0.35` / `0.35` | `1.0` | `false` / `immediate` / `missOnly` |
| `advanced`（上級） | 4択 | 8種（＋最速/ファジージャンプ） | `0.65` / `0.45` | `1.0` | `false` / `delayed`（500ms） / `never` |
| `expert`（達人） | 4択 | 8種（高難度重み） | `0.85` / `0.55` | `0.85` | `false` / `hidden` / `never` |

### 3.9 固定メニューとカスタム稽古（`src/core/presets.ts`）

記録とXの投稿を比べられるように、通常の稽古は級だけで条件が決まります（`presetFor`）。1本は `timing.round` です。

| 級 | 本数 | 展開 |
| --- | --- | --- |
| 初級・中級 | 2本 | ゆっくり |
| 上級・達人 | 2本 | 速い |

カスタム稽古は、級を土台に次を変えられます。試合は記録せず（推移・自己最高）、シェアもできません。

- カスタムの試合は、カスタム画面の `始め` からだけ始まります。結果画面からはカスタム画面に戻ります。
- 選んだ内容は通常の稽古の設定とは別に覚えます（`settings.custom`）。何か選ぶまでは、通常の稽古で選んだ級を土台に表示します（`customOf`）。
- 本数 `1`〜`3`、1本の時間 `30` / `60` / `90` / `180` 秒、展開
- 相手の手癖（個別）と立ち回り（飛び・突進・空振り、1つ以上）
- 基本4種以外の手癖を含むときは `delayed` が解放されます（`levelFor`）。
- 1つの択で全部取れる手癖の組では開始できません（`canDeal`）。

---

## 4. 打ち込みドリル（`Drill`）＆チュートリアル／座学（`QuizScreen`）

### 4.1 打ち込みドリル（`src/core/drill.ts`, `src/ui/DrillScreen.tsx`）

ニュートラル待機を省き、実戦と同じ格闘パッドで反射・記憶を反復練習するモードです。上級難易度の「敵文字隠し」は適用しません。

- **セットアップ画面（`DRILL SETUP`）**:
  - モード切替: `型打ち` / `記憶連戦`、本数: `10本` / `20本`（既定 20本）（記憶連戦時のみ `カンペ: ON/OFF` あり）
  - プリセット3種: `basic`（初級セット 4種）/ `standard`（中級セット 6種）/ `full`（上級セット 8種）
  - 個別手癖トグル: 最低2種選択必須。基本4種以外を1つでも含むと自動で4択（`delayed` 有効）に切り替わります。
  - 記憶連戦は、1つの択で全部取れる組では開始できません（`canDeal`）。型打ちの途中で `記憶連戦` のタブを押したときも同じで、セットアップ画面に戻して理由を出します。
- **タイミング定数（`drillTiming`）**:
  - `scout`: 時間制限なし（`開始` ボタンか、400ms経過後のボタン押下で始める）
  - `ready: 800ms`（一時停止からの再開時だけ）
  - `promptByLevel`: `intro: 2400ms` / `middle: 2000ms` / `advanced: 1800ms` / `expert: 1800ms`
  - シミー確反の受付は試合と共通です（3.2、定義は `src/core/shimmy.ts`）
  - `resultCorrect: 950ms` / `resultMiss: 1500ms`（260ms経過後にボタン押下で次へスキップ可）
- **2つのモード**:
  - **`reflex`（型打ち）**: 相手の手癖名と対応ポーズ/VFXを明示し、最適択を即答。反応時間（ms）と連続正解を計測。ミス時は直後に同じ手癖を `RETRY` 出題し、以降の再出題重みを `1 + missCounts[id] * 2.5` に増幅します。
  - **`memory`（記憶連戦）**: 事前偵察（`meaty` 初動観察）の後、2スロットを連続切替しながら適応ありで記憶勝負。正答は `foresee` / `read` / `safe` ですが、相手がすでに手を変えていて負けた `safe` は正答にも連続にも数えず、`判断は妥当・相手が変化` と表示します。
- **一時停止**: フォーカス喪失・画面の非表示・縦画面で自動的に止まります。手動の一時停止ボタンはありません。
  - 出題中とシミー確反中に止まった問題は、再開時に破棄して記録しません（`Drill.resume`）。止めている間に答えを用意できないよう、止まった問題も含む全部の手癖（型打ち）・スロット（記憶連戦、均等）から引き直し、制限時間の最初から出します。この1問だけは、同じ手癖の連続や同じスロットの3連続もあり得ます。`RETRY` 中なら、通常の出題に替わります。
  - 引き直しの前に `ready: 800ms` の `構え` を挟みます。この間の入力は解答にならず、制限時間も減りません。`構え` 中にまた止まったら、再開時に最初からやり直します。
- **終了画面（`苦手カルテ`）**: 正答率・平均速度・最大連続に加え、手癖別成績を「正答率昇順 → 平均速度降順」で表示。

### 4.2 チュートリアル／座学（`src/core/quiz.ts`, `src/ui/QuizScreen.tsx`）

2タブ構成の学習画面です。

- **`基本ガイド` タブ**: 説明は持たず入口だけ（`体験チュートリアルを始める` / `座学へ` / `打ち込みドリルへ`）。
- **`座学` タブ**: 期待値を知識として理解する場。抽選・勝敗・正誤・効果音による採点はなく、同じ操作はいつも同じ表示になる。
  - 見出しの `初級` / `中級` / `上級` / `達人` でレベルを切り替える。切り替えるたびに、そのレベルのふだんの割合から始まる。最初は稽古の設定と同じレベルで、ここでの切り替えは稽古の設定に影響しない。
  - 場面は起き攻めのみ。相手は「レベルの手癖の確率分布」で、ふだんの割合は `habitWeights` の正規化。
  - 表: 行 = 自分の択（押すと内訳を表示）、列 = 相手の手癖と割合、マス = `◎○△×`、右端 = 期待値（`◎2 ○1 △0 ×-1` の、いまの割合での平均）。表示上（小数1桁）で最大の択すべてに `★`。
  - 内訳（`src/ui/quizText.ts`）: `丸い手`（★の択。勝てる行動・負ける行動とその割合）と、それを選んでおくと丸い理由。★以外の択を押すと `選んだ手` が並び、勝ち・負けの割合と平均点の差を示す。表示が 0% の行動は、内訳にも勝ち・負けの割合にも入れない。最初は★の択を表示する。
  - 見通し: 選んだ択を通し続けると相手の割合がどう寄るか（前→後）と、そのとき丸い手を示す。`この割合に進む` でその割合の表に移り、`ふだんの割合に戻す` で戻る。移ったあとは、表の上の3段と見出しが何が減って何が増えたかを示す。
    - `寄る` に並べるのは、表示上の割合（整数%）が増えた行動だけ。
    - 表示上の変化がなければ `この割合に進む` は出さない。勝てる行動がない場合（`勝てる行動がない`）と、残りがわずかでほとんど変わらない場合（`勝てる行動は合計N%だけ`）を書き分ける。
  - 見通しの割合（`forecast`、`src/core/quiz.ts`。乱数なし。実戦の適応 `judge.ts` とは別）は、すべての手癖を同時に動かす:

| その択と手癖の相性 | 手癖の割合の移り先 |
| --- | --- |
| ○ | 70% が対抗手へ（重みで配分）/ 30% は残る |
| ◎ | 100% が対抗手へ（重みで配分） |
| △・× | 動かない |

  - 対抗手は `sf6.adaptations` の（自分の択, 相手の手癖）に当てはまる規則の遷移先（レベル内に限る）。通し続けた先の見通しなので、連続成功で加わる遷移先も含み、`reluctance` は掛けない。
  - 実戦の評価（`judge.ts`）との違いとして、`シミー` は相手の反応を見たあとか、行動の変化を先読みして当てたときだけ高く評価される旨を、表の下に明記する。

### 4.3 体験チュートリアル（`src/core/tutorial.ts`, `src/ui/TutorialScreen.tsx`）

初めての人が操作しながら学ぶ台本です。時間制限はなく、誤入力は同じ段に留まって一言のヒントを出します。各段は「すること」と「理由」を1行ずつ示します。

3部構成です。起き上がりの読み合いを学び、次に相手の動きを返してダウンを取り、最後に自分から当てる牽制を学びます。進行表示はいまの部の段だけを出し、部の間には案内カードを挟みます。

| 段 | 正解入力 | 相手の反応（`sf6.matrix`） |
| --- | --- | --- |
| 見る | `打撃`（`弱`） | ガード（`blocked`）。`次へ` まで表示 |
| 刺す | `投げ` | 投げ成立（`thrown`）。`次へ` まで表示 |
| もう一度 | `投げ` | 投げ抜け（`teched`）。`次へ` まで表示 |
| 読み替える | `◀`（シミー） | 投げ抜けスカり（`techWhiff`） |
| 確反 | `強`（`judgeShimmyConfirm`） | 確反成立。`次へ` で後半の案内へ |
| 対空 | `▼` を押したまま `強` | 浮いた姿勢で静止して待つ |
| 追う | `追` | 追撃（`antiairDash`）でダウン。`次へ` まで表示 |
| ラッシュ止め | `弱` | 突進を止める。`次へ` まで表示 |
| 追う | `追` | 追撃（`sweepCombo`）でダウン。`次へ` まで表示 |
| 差し返し | `◀` → `強`（押し中でも可） | 空振りに確反。`次へ` まで表示 |
| 追う | `追` | 追撃（`sweepCombo`）でダウン。`次へ` で3部の案内へ |
| 弱を振る | `弱` | ガード。`次へ` まで表示 |
| ガードなら固める | `追` | 追撃（`guardString`）で有利。`次へ` まで表示 |
| 強を振る | `強`（弱より遠い間合い） | ヒット。`次へ` まで表示 |
| ヒットなら倒す | `追` | 追撃（`sweepCombo`）でダウン。`次へ` で修了 |

- 本番では、ヒットかガードかは弱・強に関係なく決まります。台本は弱でガード、強でヒットを1回ずつ見せ、文言で「今回は」と断ります。
- 最初の「見る」は、ダウンした相手への駆け寄り（`antiairDash`）が終わるまで入力を無視します。
- 読み合いの選択中（見る・刺す・もう一度・読み替える）は、どのボタンも光らせません。実行の段（確反と、2部・3部のすべて）は実戦の初級と同じく光ります。
- 稽古の初回の「相手の癖」カードにも、立ち回りでできること（対空・止め・差し返し・牽制・追撃）を並べます。
- 舞台は `tutorialStageInput`（`src/ui/tutorialStage.ts`）が実戦の `MatchStageInput` を組み立て、`stageView` で描きます。
- `スキップ` はどの段からも押せます。修了とスキップのどちらでも `settings.seenTutorial` を保存し、未保存の既存利用者にも1回だけ勧めます。`seenHowTo` は変えないため、未読なら修了後にも遊び方を表示します。
- 台本の相手は、同じ投げの2回目で抜けます。実戦でも1回勝った後から切り替わりますが、確率で決まります。台本では必ず切り替わります。

---

## 5. ビジュアル・演出・オーディオ・PWA・永続化

### 5.1 テーマ＆タイポグラフィ（`src/styles.css`, `index.html`）

- **カラーテーマ（和風格闘）**: 漆（`--lacquer: #18120c`）、和紙（`--washi-text: #f6eedc`）、朱（`--shu: #d42a1e`）、金（`--gold: #e8b84b`）、藍（`--ai: #2d669e`）、翡翠（`--jade: #2eb872`）。
- フォントは `public/fonts/` から自前配信（SIL OFL 1.1）。`Yuji Syuku` / `Noto Sans JP` は使う文字だけのサブセットで、`src/fonts.test.ts` が収録漏れを検出し、`scripts/subset-fonts.mjs` で再生成する。`Righteous` は無改変の TTF。
- **3フォント役割構成（`font-synthesis-weight: none` で擬似ボールド禁止）**:
  - `Yuji Syuku`（`--font-brush`）: 装飾和文（タイトル和名・バナー・印章・見出し・キャラタグ）
  - `Righteous`（`--font-latin` / `--font-num`）: 装飾英字・HUD数字・時計・連撃数
  - `Noto Sans JP` 700 / 900（`--font-ui`）: 本文・対戦カード・等級記号・ボタンラベル

### 5.2 決着演出＆PixiJSステージ（`src/ui/pixi/stageView.ts`, `FighterSprite.tsx`）

- **対戦カード演出**: `己` / `敵` を縦積み階層で並べ、枠なしの **74px `◎○△×`** を **`+160ms`** 遅延ポップ＆4種等級SE同期で表示。右サイドに `COUNTER`（橙）/ `PUNISH`（赤）タグ。
- **スプライト資産（計31枚）**:
  - `public/sprites/ink/`（自キャラ 15枚）: `stand`, `attack`, `reel`, `jump`, `crouch`, `light`, `heavy-windup`, `heavy`, `antiair`, `sweep`, `throw`, `whiff`, `walk-1`, `walk-2`, `guard`
  - `public/sprites/foe/`（敵キャラ 16枚）: `stand`, `jump-windup`, `rush-windup`, `whiff-windup`, `jump`, `rush`, `windup`, `down`, `guard`, `reel`, `attack`, `parry`, `reversal`, `throw-whiff`, `walk-1`, `walk-2`
  - ロード時に純白シルエットマスクをオフスクリーンCanvas生成し、4方向リムライト・残像・ヒットフラッシュを着色。
- **VFX 9種（`StageVfx`）**: `slash`, `impact`, `dust`, `screenSlash`, `ring`, `thrust`, `shield`, `grab`, `flamePillar`。
- **ゲームフィール**: `Trauma²` 多周波サイン波カメラシェイク、視覚専用のヒットストップ（`match.tick` や入力をブロックしない）、一閃フラッシュ（`prefers-reduced-motion` 対応）。
- **フォールバック**: スプライトを読み込み終えるまでは SVG の `src/ui/Fighter.tsx` を表示します。スプライトの読み込み失敗、WebGL の初期化失敗、初期化の `3000ms` タイムアウトでは、SVG のまま続けます（読み込みの遅さはタイムアウトに数えません）。
- **確定済みの演出方針**:
  - `sweepCombo` 締めは約0.5秒の浮き（`-124px`、回りながら `reel`）→ 着地で `down`・リング/砂塵 → 小さいバウンド（`-22px`）→ 静止＋赤リングで起き攻めを明示。
  - `jumpCaught` は地上 `heavy` で敵 `jump-windup` 浮き始め（`y: 0 -> -12`）を刈る演出（昇龍なし・非カウンター）。
  - `jabHit`（シミー対最速暴れ）は後退立ちガードで青盾演出。
  - 追撃窓の開放中はプレイヤー・敵とも該当ポーズで静止。

### 5.3 オーディオ（`src/ui/audio.ts`, `src/ui/feedback.ts`）

- Web Audio API ＋ `DynamicsCompressorNode` マスターバス（`-10dB`, knee `12`, ratio `6`）。
- **`public/sfx/` MP3 26種**（Mac ComfyUI / Stable Audio 3 Small-SFX にて生成。長さは `1.0` 秒を基本にする。`1.1`〜`1.8` 秒で生成した8本は無音になった）:
  `clapper`, `taiko`, `hit`, `bad`, `soft`, `poke`, `bright`, `heavyWindup`, `rushTell`, `parry`, `shatter`, `throwSlam`, `tech`, `reversal`, `antiair`, `damage`, `jumpWhoosh`, `whiffSwing`, `offenseReady`, `gong`, `uiClick`, `uiConfirm`, `readSuccess`, `readFail`, `gradeGain`, `gradeNone`
- デコード時に先頭無音オフセット自動検出＆ピーク正規化（`max 2.5x`）。未ロード/失敗時はオシレータフォールバック。
- 連撃に応じたピッチ上昇（`streakPitch`、最大6段）。
- 等級SE（`gradeCueDelaySec = 0.16`）: `big` → `readSuccess`、`gain` → `gradeGain`、`none` → `gradeNone`、`loss` → `readFail`。
- 注意: 旧 `read.mp3` は低域ドローン音のため削除済み。

### 5.4 PWA & 更新フロー（`vite.config.ts`, `src/pwaUpdate.ts`, `src/ui/UpdateToast.tsx`）

- `vite-plugin-pwa`: `registerType: 'prompt'`, `injectRegister: false`。
- Workbox 事前キャッシュ: `**/*.{js,css,html,png,webp,json,mp3,woff2,ttf}`（リンクカード用の `ogp.png` と、OS だけが使うアイコン `icon-512.png` / `icon-maskable-512.png` / `apple-touch-icon.png` は除外。`includeManifestIcons: false`）。外部への実行時キャッシュはありません。
- ビルド識別子: `vite.config.ts` の `define.__BUILD_STAMP__` で `MM/DD HH:MM` を注入し、タイトル画面左上に `ver. MM/DD HH:MM` 表示。
- `src/pwaUpdate.ts` リアクティブ状態ストア（`idle` / `checking` / `downloading` / `ready` / `upToDate` / `offline` / `error`）:
  - 自動更新チェック: 起動時・`visibilitychange`（visible）・`focus`・`pageshow`・`online`・試合開始時（クールダウン `10_000ms`）。
  - 手動強制チェック: タイトル左上の版表示ボタンから `{ force: true }` で実行。
  - 更新適用（`applyPwaUpdate`）: `SKIP_WAITING` 送信 ＋ `controllerchange` 監視 ＋ iOS Safari PWA の停止対策として `1500ms` フォールバックリロード。

### 5.5 永続化（`src/storage.ts`）

- `localStorage` キープレフィックス: `ccd.v1.`（`settings`, `bestsByCondition`, `history`）
- 「このアプリについて」の「データをすべて削除」（確認あり）で、推移・自己最高・設定・既読の印（遊び方、チュートリアル）をすべて消し、再読み込みして初回の状態に戻す（`deleteAllData`）。
- `settings.seenTutorial` は体験チュートリアルを修了かスキップすると `true`。
- 旧データの移行はしない。設定に足りない値は既定値で補う。値が不正なときと記録が壊れているときは「使えないデータ」とみなす（`hasUnusableData`）。読める形なら、別のパックの版の記録も残して「旧版」と表示し、現在の版の記録とは分けて扱う。
- 使えないデータがあれば、起動時にアプリの代わりに「データを一度削除してください」と、全データを削除して再読み込みするボタンを出す（`src/ui/DataReset.tsx`）。何も保存されていない初回は出さない。描画中のエラーでも同じ画面を出し（`CrashGuard`）、そのときは再読み込みも選べる。

### 5.6 成績の推移（`history`, `src/ui/RecordsScreen.tsx`）

- 条件ごとに直近 `100` 件。実行ごとの `runId` で同じ回は1度だけ保存する。
  - 実戦: レベル・本数・展開・パックの版・ヒントの有無（初級のみ。試合中に一度でも ON なら「あり」）。公式記録で読み率がある試合だけ。カスタム稽古は含まない。本数と展開はレベルで決まるので一覧に表示しない。
  - ドリル: モード・セット・レベル・パックの版・カンペの有無（記憶連戦のみ）。最後まで終えた用意済みセットだけで、自由に組んだセットは保存しない。
- 記録のある条件だけを、直近に遊んだ順に並べる。初期表示は先頭。`推移を見る` から開くと今の試合の条件を選ぶ（記録がなければ直近の条件を出し、手で切り替えるまでその旨を表示する）。
- 今の試合が保存されなかった場合（参考記録・無効試合・読み率なし）は、推移に含まれないことを表示する。中断が多くて参考記録になった試合は、その理由も示す。
- 自己最高は履歴と同じ条件（パックの版・ヒントの有無を含む）ごと。
- グラフは自前の SVG。実戦は読み率と差し合い率、ドリルは正答率（平均速度は数値表示）。0件と1件はそれぞれ専用の表示。

### 5.7 外部リンク（`src/links.ts`）

- ご意見フォーム（Google フォーム）とアフィリエイトの URL を定数で持つ（`src/links.ts`）。空なら何も表示しない。アフィリエイトは楽天の Attasa 楽天市場店へのショップリンクで、リンク文言は固定し、手前の一言だけを抽選する。フォームへの入力が Google に送られることは「このアプリについて」に書く。
- ご意見はタイトル右下と結果画面の下段右。PR は結果画面の下段左で、オフライン時は出さない。
- どちらも新しいタブで開く（`rel="noopener"`、PR は `nofollow sponsored` を付ける）。

### 5.8 X 共有と OGP（`src/share.ts`, `index.html`）

- 結果画面の `シェア` は `x.com/intent/tweet` を新しいタブで開く。本文はレベル・読み率・読み率帯ごとの一言（`shareLines` から抽選）・URL・ハッシュタグ。
- カスタム稽古にはボタンを出さない。
- 差し合い不足の参考記録は公式記録と同じ本文にする。無効試合、中断が多くて参考記録になった試合、読み率なしではボタンを出さない。
- リンクカードは静的な OGP / Twitter Card。画像 `public/ogp.png`（1200×630）は `node scripts/make-ogp.mjs` で作り直す。事前キャッシュには含めない。
- オフラインのときは「シェア」ボタンを出しません。

### 5.9 ホーム画面への追加（`src/install.ts`）

- タイトル左下に `アプリとして追加` を置く。自分からは何も開かない。追加済み（standalone / fullscreen 表示）では出さない。
- Chromium 系は `beforeinstallprompt` を保持して、押したときにブラウザのダイアログを出す。
- iOS は API が無いので手順を表示する。どちらでもない環境では出さない。

---

## 6. アーキテクチャ・ディレクトリ構成・技術スタック

### 6.1 技術スタック

- **ランタイム / ビルド**: Node `22.19.0`, pnpm `11.25.0`, Vite `8.4.5`, TypeScript `7.1.2`（`strict`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`）
- **UI / 描画**: React `19.3.1`, PixiJS `8.24.0`, `@pixi/react` `9.0.1`
- **PWA / 検証**: `vite-plugin-pwa` `2.0.0`, `workbox-window` `7.4.1`, Vitest `5.1.2`, `playwright-core` `1.66.1`
- **バージョン同期ルール**: Node / pnpm の版を変更する場合は **`mise.toml` / `.node-version`（Node）/ `package.json` の `packageManager`（pnpm）/ Workers Builds の環境変数 `PNPM_VERSION`（pnpm。`README.md` の表も）** の4箇所を揃えること。

### 6.2 ディレクトリ構成

| パス | 責務 |
| --- | --- |
| `src/core/` | DOM・Pixi 非依存の純粋ゲームロジックと単体テスト（`match`, `drill`, `quiz`, `tutorial`, `judge`, `neutral`, `spacing`, `scheduler`, `wakeup`, `shimmy`, `presets`, `summary`, `random`, `types`, `testSupport`, `balance.sim.test`, `patterns.sim.test`） |
| `src/input/` | 押しっぱなし無効化付き入力ゲート（`gate.ts`） |
| `src/packs/` | タイトル別読み合いパック（現行: `sf6.ts`） |
| `src/main.tsx`, `src/App.tsx` | 起動、画面遷移（`View`）と全体レイアウト |
| `src/ui/` 画面 | `screens`（タイトル・遊び方・設定・結果）, `CustomScreen`, `GameScreen`, `DrillScreen`, `QuizScreen`, `TutorialScreen`, `RecordsScreen`, `AboutScreen` |
| `src/ui/` 部品 | `ControlPad`, `AttackPad`, `VirtualStick`, `exchange`（読み合いの表示）, `ShimmyConfirmBar`, `PauseOverlay`, `QuizTable`, `InstallButton`, `UpdateToast`, `DataReset`（使えないデータとエラーの画面）, `links`, `Fighter`（SVG の代替表示） |
| `src/ui/playHooks.ts` | プレイ画面で共有するフック（ゲームループ、キー入力、中断の検知、ステージ演出） |
| `src/ui/` 音声・文言・画面用の純粋ロジック | `audio`, `feedback`, `juice`, `exchangeFaces`, `scenes`, `text`, `quizText`, `tutorialText`, `tutorialStage`, `customRules`, `records`, `keyboard` |
| `src/ui/pixi/` | PixiJS 描画層（`FighterSprite.tsx`）と純粋プロジェクション層（`stageView.ts`）。`pokeReach.test.ts` は絵と判定のリーチの一致を検査 |
| `src/styles.css` | 全画面のスタイル |
| `src/storage.ts` | `localStorage` の永続化、検証、全削除 |
| `src/links.ts` | 外部リンクの定数 |
| `src/share.ts` | X 共有の本文と URL |
| `src/install.ts` | ホーム画面への追加 |
| `src/pwaUpdate.ts` | Service Worker 更新監視・適用ストア |
| `public/` | 背景 `bg/dojo.webp`、SFX 26本 `sfx/*.mp3`、スプライト 31枚 `sprites/{ink,foe}/*.png`、フォント `fonts/`、PWAアイコン、リンクカード `ogp.png` |
| `scripts/smoke.mjs` | ヘッドレス Chromium による実ブラウザ描画・エラー検証（チュートリアルのスキップと修了の両経路、カスタム稽古の結果からカスタム画面に戻るまで、全データの削除と使えないデータの画面、実戦とドリルの中断・再開、ドリルのモード切り替え、座学のレベル切り替えと割合の見通し） |
| `scripts/offline-check.mjs` | 初回表示の後に通信を切り、再読み込みで画面と3フォントが出ることの検証 |
| `scripts/subset-fonts.mjs`, `scripts/make-ogp.mjs` | 和文フォントのサブセット生成、`ogp.png` の生成 |
| `docs/licenses.md` | 同梱素材の利用条件 |

---

## 7. 開発・検証・実機確認手順

`mise.toml` のタスク経由で実行します。

```sh
# テスト・型チェック・ビルドの一括検証（コミット前必須）
mise run check

# ビルド済み dist を配信してヘッドレス検証（URL を省くと http://127.0.0.1:4173/）
npx vite preview --host 127.0.0.1 --port 4173 --strictPort &
node scripts/smoke.mjs
node scripts/offline-check.mjs

# Linux ホストでの LAN HTTPS 実機確認（PWA Service Worker・クリップボード確認用）
mise run expose
mise run expose:list
mise run expose:stop
```

- `vite.config.ts` は `/etc/dev-expose.conf`（または `DEV_EXPOSE_DOMAIN`）から `.dev.<domain>` を読み取って `allowedHosts` に自動追加します。
- Cloudflare Workers の設定: `wrangler.jsonc`（配信フォルダ `dist`、独自ドメイン）。ビルド設定は `README.md`。

---

## 8. 残課題

### 8.1 ブランチ

- `main` が基点。作業は論理単位ごとのブランチで行います（リモートは `origin` = GitHub の公開リポジトリ `AquiTCD/counter-cue-dojo`。`main` への push は Cloudflare Workers の本番に反映されます）。
- `tokon` / `tekken` パックは `feature/tokon-tekken-packs` にあり、`main` には未統合です。

### 8.2 既知の検討事項・未着手タスク

1. **読み率のプレイ実測**
   - 自己プレイボット（`balance.sim.test.ts`）は、根拠に従う完全記憶の上限（約 `99%`）、`meaty` 連打の下限（`3〜6%`）、当たる見込みが半分以上のときだけ先読みするボット（読み率は `91〜97%`。得点は根拠に従うボットを上級で約 `3%`、達人で約 `15%` 上回り、切替の少ない初級・中級ではほぼ同じ）、反応を見ずに `throw` と `shimmy` を交互に出すボットを検査します。難易度ごとの体感差は実機プレイで確認が必要です。
2. **`守` スロットへの到達経路**
   - 差し合い課題の返しはすべて `起`（`A`）に遷移するため、`守`（`B`）は自分の牽制を当てたときだけ出現します。
3. **マルチパック（`tokon` / `tekken`）の UI 接続**
   - `feature/tokon-tekken-packs` のパック定義と単体テストは通過済みですが、`QuizScreen` でのパック切替 UI や `Match` / `GameScreen` での非 SF6 パック対応は未実装です。
4. **軽微な UI / 描画改善候補**
   - Pixi ステージ初回マウント時のテクスチャデコード待ち（ヘッドレス環境で約 750〜850ms）の事前プリロード化。
5. **中長期の拡張候補（未着手）**
   - キャラクターモーション・アニメーションのさらなる作り込み（パーツ分割や補間強化）。
   - BGM 追加（Mac ComfyUI / ACE Music v1 Flash 等の利用検討）。
