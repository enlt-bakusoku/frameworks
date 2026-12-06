# CI・モジュール別リリース

リポジトリは `enlt-bakusoku/frameworks`。モジュールごとに版・CHANGELOG・Git タグ・CI を分ける。
新規リリースではプレフィックス付きタグだけを使う。

## モジュールとタグ

| モジュール | 成果物 | 版の置き場 | Git タグ | CHANGELOG |
|------------|--------|------------|----------|-----------|
| nuxt4 | `@enlt-bakusoku/nuxt4` | `packages/nuxt4/package.json` | `nuxt4-vX.Y.Z` | `packages/nuxt4/CHANGELOG.md` |
| functions | `@enlt-bakusoku/functions` | `packages/functions/package.json` | `functions-vX.Y.Z` | `packages/functions/CHANGELOG.md` |

ルートの [CHANGELOG.md](../CHANGELOG.md) は索引である。履歴の正は各モジュールの CHANGELOG である。

## リリース手順

```bash
# 1. 機能をコミットしたあと
./scripts/setup-release.sh nuxt4 1.0.1
# → 版同期と CHANGELOG 雛形

# 2. CHANGELOG を編集する
git commit -m "chore(release/nuxt4): v1.0.1"

# 3. push 後にタグ
git push origin main
git tag nuxt4-v1.0.1 && git push origin nuxt4-v1.0.1
```

`functions` も同じである。

### v2.1.0 の配布物を確認する

ルートで Node.js 24 と pnpm 10.34.9 を使う。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm --dir packages/functions build
pack_dir=$(mktemp -d)
pnpm --dir packages/functions pack --pack-destination "$pack_dir"
pnpm --dir packages/nuxt4 pack --pack-destination "$pack_dir"
tar -tf "$pack_dir/enlt-bakusoku-functions-2.1.0.tgz"
tar -tf "$pack_dir/enlt-bakusoku-nuxt4-2.1.0.tgz"
tar -xOf "$pack_dir/enlt-bakusoku-nuxt4-2.1.0.tgz" package/package.json
```

同梱ファイルと、Nuxt4 の `@enlt-bakusoku/functions` 依存が `2.1.0` に解決されていることを確認する。
リリース時は `functions-v2.1.0` を先に push し、npmjs への公開成功を確認してから `nuxt4-v2.1.0` を push する。
正式版は `latest`、RC は `next` に公開する。

## CI Workflows

| Workflow | トリガ | 内容 |
|----------|--------|------|
| `publish-nuxt4.yml` | `nuxt4-v*` | 依存する Functions 版の公開確認、functions build、Nuxt のテスト、pnpm pack、npm publish、Release |
| `publish-functions.yml` | `functions-v*` | functions build、テスト、pnpm pack、npm publish、Release |

テストが失敗したタグは npm publish と GitHub Release に進まない。Functions のテストは `dist` を読むため、build の直後に置く。

GitHub Release の本文は、各モジュール CHANGELOG の `## [X.Y.Z]` 節である（`scripts/extract-changelog.sh`）。

レジストリは npmjs（`registry.npmjs.org`）。workflow の `scope` は `@enlt-bakusoku`。
publish 時の認証はリポジトリ Secret `NPM_TOKEN`（Automation または Publish 権限のあるトークン）である。
組織 `@enlt-bakusoku` を npmjs 側に作成し、公開パッケージとして publish する（公開のみなら組織は無料）。

## ローカルビルド

```bash
pnpm --dir packages/nuxt4 run build
pnpm --dir packages/functions build
```
