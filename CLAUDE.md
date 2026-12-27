# CLAUDE.md

**COUNTER-CUE DOJO / カンキュー道場**（格闘ゲーム認知トレーニング PWA）の開発ガイドです。

## まず参照するドキュメント

- **正本仕様書**: [docs/SPEC.md](docs/SPEC.md) — ゲームルール、定数、マトリクス、UI/音声/PWA仕様、ディレクトリ構成、残課題を網羅しています。
- **マルチパック設計メモ**: [.scratch/fighting-genres/notes.md](.scratch/fighting-genres/notes.md) — SF6 / 闘魂タッグ / 鉄拳8 の共通フレーム整理。

## 基本コマンド

```sh
mise run check                                           # テスト + 型チェック + ビルド
npx tsc --noEmit --noUnusedLocals --noUnusedParameters   # 厳格な未使用シンボル検査
node scripts/smoke.mjs http://127.0.0.1:4173/            # ヘッドレスブラウザ描画・エラー確認
mise run expose                                          # LAN HTTPS プレビュー公開（Linux + dev-expose）
mise run expose:stop                                     # プレビュー停止
```

## 設計ガードレール

- **`src/core/` は純粋ロジック**: DOM・PixiJS・Audio・localStorage を持ち込まず、決定論的クロックと RNG でテスト可能に保つこと。
- **反応ゲーム化の禁止**: `decide` フェーズ（読み合い入力待ち）で攻撃ボタンを光らせないこと。
- **3フォント役割の維持**: 装飾和文は `Yuji Syuku`、装飾英字・HUD数字は `Righteous`、本文・対戦カード・等級記号・ボタンは `Noto Sans JP`（700/900、`font-synthesis-weight: none`）。
- **フォントは自前配信**: `public/fonts/` に同梱。和文は使う文字だけのサブセットなので、UI の文言を足して `src/fonts.test.ts` が落ちたら `scripts/subset-fonts.mjs` で作り直すこと。`Righteous` は予約フォント名があるため改変しない。
- **ツール版の3箇所同期**: Node / pnpm のバージョンを変える際は `mise.toml`・`.node-version`・`package.json`（`packageManager`）を同時に更新すること。
- **検証を必須とする**: ロジック変更は `mise run check`、UI変更は実ブラウザ描画＋スクリーンショット確認（`scripts/smoke.mjs` 等）を必ず通すこと。
- **PWA更新互換性**: `registerType: 'prompt'` 前提。フォントの事前キャッシュ（`vite.config.ts` の `globPatterns`）と `src/pwaUpdate.ts` の手動更新・iOS フォールバックリロードを壊さないこと。

## ブランチ運用

- `main` を基点に、論理単位ごとの作業ブランチを切ること。
- `tokon` / `tekken` パックは `feature/tokon-tekken-packs` に分離しています（UI未接続）。
- リモートは `origin`（GitHub の公開リポジトリ `AquiTCD/counter-cue-dojo`）。`main` への push は Cloudflare Workers の本番（https://counter-cue.solunita.net）に反映されます。
