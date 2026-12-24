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
| 手元の端末から HTTP 公開 | `mise run dev:lan` | オフライン起動と記録のコピーは使えない |

## 配信 (Cloudflare Pages)

- ビルドコマンド: `pnpm exec tsc --noEmit && pnpm exec vite build`
- 出力ディレクトリ: `dist`
- Pages は `mise.toml` を読まないため、版は `.node-version` と `package.json` の `packageManager` にも指定している。版を変えるときは 3 か所をそろえる。
