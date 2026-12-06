# @enlt-bakusoku/functions-playground

タスク、定期実行、Firestore トリガー、マイグレーション、メール配信をエミュレータで確認するアプリです。
`functions/` は `@enlt-bakusoku/functions` を `workspace:*` で参照します。

lockfile は framework ルートの1つである。

## 起動

framework リポジトリのルートで行う。

```bash
pnpm install
cp packages/functions/playground/.env.example packages/functions/playground/.env
cp packages/functions/playground/.firebaserc.example packages/functions/playground/.firebaserc
pnpm --filter @enlt-bakusoku/functions-playground dev:backend
```

| コマンド | 用途 |
|----------|------|
| `pnpm build` | `functions/` の TypeScript ビルド |
| `pnpm dev:backend` | ビルドしてから Emulator + Functions |
| `pnpm functions:shell` | ビルドしてから Functions Shell |
| `pnpm enqueue:task` | `user-notice` をエミュレータのキューに投入 |
| `pnpm seed` | Firestore エミュレータに確認用の初期データを書き込み |
| `pnpm reset` | Firestore エミュレータの確認用データとマイグレーション適用記録を削除 |

`dev:backend` は先に `functions` をビルドする。Emulator は Auth・Firestore・Functions を起動し、そのあと `build:watch` も動かす。起動にはリポジトリ内の `bakusoku-dev.mjs` を使う。

管理画面は Nuxt の playground から確認する。`packages/nuxt4/playground/functions` がこの `functions/` を指している。

```bash
pnpm --filter @enlt-bakusoku/nuxt4-playground dev:all
```

この playground を止めたうえで、管理者で http://localhost:3000/admin/tasks を開く。ポートが重なる。

## サンプルの動作確認

| ディレクトリ | サンプル | 確認方法 |
| --- | --- | --- |
| `mail/` | `mails` | Firestore の `mails` に `to`、`from`、`message.subject`、および `message.text` または `message.html` を持つ文書を作り、既定の stub モードで `delivery.state` が `STUB` になることを確認します。 |
| `document/` | `documentExample` | Emulator UI の Firestore で `playgroundDocuments` の文書を作成・更新・削除し、Functions のログに `created`、`updated`、`deleted` が出ることを確認します。 |
| `migrate/` | `001-seed-playground-marker`、`002-playground-marker-step`、`003-playground-marker-flag` | 管理画面で適用とロールバックを実行し、Firestore の `_playground/marker` の `step` が変わることを確認します。各ファイルに適用とロールバックの両方があります。 |
| `schedule/` | `schedule-daily` | 毎日 03:00（Asia/Tokyo）に `daily.schedule.ts` の `execute` が直接ログを出します。 |
| `schedule/` | `schedule-daily-task` | 毎日 03:05（Asia/Tokyo）に `daily-task.schedule.ts` が、予定時刻を `date` に渡して `daily-marker` をキューに積みます。 |
| `task/` | `user-notice`、`daily-marker` | 管理画面から投入し、タスクの実行履歴を確認します。 |

```bash
curl -fsS -X POST http://localhost:5001/demo-no-project/asia-northeast1/schedule-daily
curl -fsS -X POST http://localhost:5001/demo-no-project/asia-northeast1/schedule-daily-task
```

`demo-no-project` は設定した Firebase プロジェクト ID に置き換えてください。Emulator UI は http://localhost:4000 で開けます。

## プログラムからタスクを実行する

playground を起動した状態で、framework リポジトリのルートから実行します。

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 CLOUD_TASKS_EMULATOR_HOST=127.0.0.1:9499 \
  pnpm --dir packages/functions/playground run enqueue:task playground-user digest
```

プロジェクト ID が `demo-no-project` と異なる場合は `GCLOUD_PROJECT` も指定します。`enqueueTask` が `user-notice` を即時実行としてキューに積み、コマンドが実行 ID とその時点の状態を表示します。実行結果は管理画面のタスク実行履歴か、Firestore の `bksk_task/{executionId}` で確認できます。
