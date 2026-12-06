# @enlt-bakusoku/nuxt4-playground

framework をこのリポジトリ単体で動作確認するためのアプリである。
画面と認証の土台は template に合わせ、`@enlt-bakusoku/nuxt4` だけ `workspace:*` で `packages/nuxt4` を読む。playground が持つのはデモ用のルート（ホーム、ログイン、デバッグ、パスワード）とサンプルの Functions である。ユーザー管理・タスク・マイグレーションは layer の管理画面で、管理者のサイドバーから開く。

lockfile は framework ルートの1つである。

## 起動

framework リポジトリのルートで行う。

```bash
pnpm install
pnpm --filter @enlt-bakusoku/nuxt4-playground dev
pnpm --filter @enlt-bakusoku/nuxt4-playground dev:all
```

| コマンド | 用途 |
|----------|------|
| `pnpm dev` | Nuxt のみ |
| `pnpm dev:all` | Emulator + Nuxt。Functions の監視ビルドも起動する |
| `pnpm dev:backend` | Emulator と Functions の監視ビルドを起動する |
| `pnpm emulators:start` | Emulator を単独で起動する |
| `pnpm emulators:stop` | この playground の Emulator を停止し、データ保存を待つ |
| `pnpm functions:shell` | Functions の対話シェルを開く |

開発コマンドはワークスペースの `@enlt-bakusoku/nuxt4` に同梱された `bakusoku-dev` を使う。Emulator や Functions シェルを起動する前に `functions/` をビルドする。

対話端末で `pnpm dev:all` を起動すると、Firebase Emulator と Functions の監視ビルドの出力を Nuxt TUI の Logs で確認できます。TUI で `l` を押すとログ履歴が開きます。

## Functions 管理画面

`functions/` は `packages/functions/playground/functions` へのリンクである。サンプルのジョブ、マイグレーション、タスクの実体はそちらにある。

`pnpm dev:all` のあと、管理者でログインするとサイドバーにタスクとマイグレーションが出る。`functions/` があるので、画面を出すための環境変数は要らない。隠すときは `NUXT_PUBLIC_TASKS_ENABLED=false`。

登録したユーザーのロールは `user` である。管理画面を開くには、Emulator UI（http://localhost:4000）の Firestore で `users/{uid}` の `role` を `admin` にする。

ジョブの実行は Functions エミュレータ（ポート 5001）へ渡る。Functions の playground は止めておく。ポートが重なる。
