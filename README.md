# カンキュー道場 (counter-cue-dojo)

ニュートラルをさばきながら、状況ごとの相手の手癖を覚えて対策を出す、格闘ゲーム向けのトレーニングミニゲーム (PWA)。

## 開発

ツールの版とコマンドは `mise.toml` で管理する。

```sh
mise trust          # 初回のみ
mise install
mise run setup      # 依存のインストール
mise run dev        # 開発サーバー
mise run check      # テスト、型チェック、ビルド
mise tasks          # コマンド一覧
```

## 実機確認

| 方法 | コマンド | 備考 |
|---|---|---|
| Linux ホストから LAN に HTTPS 公開 | `mise run expose` / `mise run expose:stop` | `dev-expose` が必要。PWA として確認できる |
| 手元の端末から HTTP 公開 | `mise run dev:lan` | オフライン起動と対戦ログのコピーは使えない |

## 配信 (Cloudflare Workers)

公開 URL: https://counter-cue.solunita.net （`main` への push で本番に反映される）

静的ファイルだけを配信する Worker です。配信フォルダと独自ドメインは `wrangler.jsonc` に書いてあります。

| Workers Builds の設定 | 値 |
|---|---|
| ビルドコマンド | `pnpm exec tsc --noEmit && pnpm exec vitest run && pnpm exec vite build` |
| デプロイコマンド | `npx wrangler deploy` |
| 環境変数（ビルド） | `PNPM_VERSION=11.25.0` |
| プレビュービルド | 無効（ブランチのプレビューは一般公開されるため） |
| Web Analytics | 有効（「このアプリについて」で告知している） |

- ビルド環境は `mise.toml` を読まないため、版は `.node-version`、`package.json` の `packageManager`、環境変数 `PNPM_VERSION` にも指定する。版を変えるときはすべてそろえる。
- 公開後の確認: `node scripts/smoke.mjs <url>` と `node scripts/offline-check.mjs <url>`。
- 素材の利用条件は [docs/licenses.md](docs/licenses.md)。
