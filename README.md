# カンキュー道場 (counter-cue-dojo)

ニュートラルをさばきながら、状況ごとの相手の手癖を覚えて対策を出す、格闘ゲーム向けのトレーニングミニゲーム (PWA)。

## 開発

```sh
pnpm install
pnpm dev        # 開発サーバー
pnpm test       # 単体テスト
pnpm typecheck  # 型チェック
pnpm build      # 本番ビルド (dist/)
```

## 配信 (Cloudflare Pages)

ビルドコマンドは `pnpm build`、出力ディレクトリは `dist`。
