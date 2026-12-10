# 爆速開発フレームワーク

リポジトリは `enlt-bakusoku/frameworks`。Nuxt 4 + Firebase 向けフレームワークのモノレポである。
本体は `@enlt-bakusoku/*` として npmjs（registry.npmjs.org）に公開する。
CLI は `enlt-bakusoku/cli`、テンプレートは `enlt-bakusoku/templates` にある。

## 構成

```
packages/
  nuxt4/                  @enlt-bakusoku/nuxt4
  functions/              @enlt-bakusoku/functions
  nuxt4/playground/       画面紹介と動作確認
  functions/playground/   ジョブとマイグレーションの動作確認
docs/                     リリースと CI
scripts/                  版同期と CHANGELOG 抽出
.github/workflows/        タグを受けて npm publish する
```

pnpm workspace は `packages/*` と `packages/nuxt4/playground` と `packages/functions/playground`（およびその `functions/`）である。lockfile はルートの1つである。

役割の説明は `enlt-bakusoku/templates` の `docs/design/architecture.md`。

## 開発

Node.js 24 と pnpm 10.34.9 を使用する。pnpm のバージョンはルートの `packageManager` で固定する。

```bash
corepack enable
cp .npmrc.example .npmrc
pnpm install
pnpm build
```

`pnpm install` のあとに `postinstall` がパッケージをビルドする。playground は `packages/nuxt4` と `packages/functions` の中にあり、workspace に含める。

依存パッケージのインストールスクリプトは `pnpm-workspace.yaml` の `onlyBuiltDependencies` に列挙したものだけ実行する。

```bash
pnpm --dir packages/nuxt4 dev
pnpm --dir packages/functions build
```

画面としての確認は `packages/nuxt4/playground` を使う。画面は template に合わせ、`@enlt-bakusoku/nuxt4` だけ `workspace:*` である。手順は [packages/nuxt4/playground/README.md](packages/nuxt4/playground/README.md)。

```bash
pnpm --filter @enlt-bakusoku/nuxt4-playground dev
pnpm dev:all
```

ジョブとマイグレーションの確認は `packages/functions/playground` を使う。`functions/` は `enlt-bakusoku/templates` の `packages/functions` に合わせ、`@enlt-bakusoku/functions` だけ `workspace:*` である。`dev:backend` は起動前にビルドし、Auth エミュレータ（9099）も起動する。手順は [packages/functions/playground/README.md](packages/functions/playground/README.md)。

```bash
pnpm --filter @enlt-bakusoku/functions-playground dev:backend
pnpm dev:functions
```

アプリ側の Firebase CLI は **15.37.0** を検証済みとする。SSR テンプレートの `traceInclude` で Firebase CLI が必要とするエントリを含める。Firebase プリセットのビルド時に Nuxt モジュールがデプロイ成果物を整える。

## リリース

モジュールごとに版・タグ・CI を分ける。

```bash
./scripts/setup-release.sh nuxt4 1.0.1
# CHANGELOG を編集して commit
git tag nuxt4-v1.0.1 && git push origin nuxt4-v1.0.1
```

| モジュール | タグ | 成果物 |
|------------|------|--------|
| nuxt4 | `nuxt4-v*` | `@enlt-bakusoku/nuxt4` |
| functions | `functions-v*` | `@enlt-bakusoku/functions` |

詳細は [docs/cicd.md](docs/cicd.md)。

## デモとテンプレートの役割

- `packages/nuxt4/playground`: 認証方式、ロール、ユーザー管理、デバッグ時刻の紹介と動作確認。紹介用の画面・配色はここに置きます。
- `packages/functions/playground`: ジョブとマイグレーションの HTTP API と Emulator 上の動作確認。
- `packages/nuxt4/src/layer`: アプリで再利用する部品・認証ストアなど。ログイン、登録、パスワード変更の画面はデモ用で、利用側が実装します。
- 別リポジトリの `template`: ログイン・登録・ホームを備えた開発開始用の最小構成。

共通機能を変更したら playground で確認します。公開前にはパッケージをビルド・パックし、template の作業用コピーでその成果物をインストールしてビルドしてください。公開後は template の依存バージョンを更新し、公開パッケージでもログイン・登録・ログアウトを確認します。

### 共通画面

画面実装は `packages/nuxt4/src/layer/app/components` 以下で用途別に管理します。ページからは `@enlt-bakusoku/nuxt4/components/home/HomePage.vue` のようにインポートします。既存のフォルダ名なしのインポートと `Bksk` 接頭辞付きのコンポーネント名も使えます。認証・管理者ミドルウェアはページ側で指定します。

| フォルダ | コンポーネント |
| --- | --- |
| `home` | HomePage |
| `admin` | UserManagementPage、TaskRunDialog、AdminExecutionHistory |
| `debug` | デバッグ時刻、HTTP リクエスト、ページ遷移、Firestore 操作、アプリログ・エラーログ、公開設定の共通表示 |
| `demo` | DemoHome、DemoLogin、DemoRegister、DemoPassword、DemoDebug |

ログイン、登録、パスワード変更はデモです。認証の操作は `useBakusokuAuthStore` と `useBakusokuUserStore`、入力は `#bakusoku/user-schemas` を使います。

HomePage / DemoHome にも authenticated を指定します。ユーザースキーマは `#bakusoku/user-schemas`、パスワードスキーマは framework 標準を利用します。template 側で利用するには新しい共通画面を含むパッケージの公開と依存バージョン更新が必要です。

## ライセンス

このリポジトリと npm パッケージは [MIT](LICENSE) で提供する。

## 免責事項

本プロジェクトは現状のまま提供し、動作や特定の用途への適合性を保証しません。
AI が生成したコードを含め、利用者は内容を確認し、本番環境での利用可否を
ご自身で判断してください。利用にあたっては、依存ライブラリそれぞれの
ライセンスに従ってください。

## 問い合わせ

不具合の報告や改善提案は、このリポジトリの GitHub Issues にお寄せください。
個別サポートは原則として提供しておらず、返信や対応をお約束するものではありません。
[frameworks Issues](https://github.com/enlt-bakusoku/frameworks/issues)
