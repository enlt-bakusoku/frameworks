# @enlt-bakusoku/functions

Firebase Functions 向けのタスク、マイグレーション、スケジュール、メール配信を扱うパッケージです。

タスクとマイグレーションは `createTasksFunction(tasksBinding)` を `tasks` として export します。定期実行は `createSchedules(schedules, taskCatalog)` で定義します。ユーザーごとに時刻が違う処理は、サーバから `@enlt-bakusoku/functions/enqueue-task` の `enqueueTask` で予約できます。

メールは Firestore の `mails` に文書を書き、`createMailDeliveryFunction(sendMail)` を `mails` として export する。送信処理は `sendMail` に書く。`MAIL_DELIVERY_MODE=live` のとき送信し、`stub` のときは送信しない。未設定はエミュレーターだけ stub になり、それ以外は送らず `delivery.state=ERROR` と `MailDeliveryModeMissing` を書く。送信サービスが未受理と返した失敗だけ `RetryableMailDeliveryError` に `rejected: true` を付けて再送する。応答が失われた失敗は `UNKNOWN` にして再送しない。`sendMail` に渡る `attemptId` を送信側の重複防止キーに使う。

`createMailDeliveryRecoverySchedule()` を `mailsRecovery` として export すると、5 分ごとに期限切れの `PROCESSING` を検出して `UNKNOWN` にします。送信サービスで受理を確認できた場合は `SUCCESS` と受理 ID を記録し、未受理を確認できた場合だけ新しいメール文書を作成します。コレクションやデータベースを指定する場合は、配信関数と復旧スケジュールに同じ値を渡します。

## インストール

```bash
pnpm add @enlt-bakusoku/functions
```

npmjs の公開パッケージを使用します。インストールに認証は不要です。

## カタログの自動生成

`src/v1` 配下に定義ファイルを置き、定義を default export します。1 ファイルから定義の配列を export することもできます。

| 定義ファイル | 型 |
| --- | --- |
| `task/*.task.ts` | `TaskDefinition<T>` |
| `migrate/*.migrate.ts` | `MigrationDefinition` |
| `schedule/*.schedule.ts` | `ScheduleDefinition` または `InlineScheduleDefinition` |

```bash
pnpm exec bakusoku-generate-catalog src/v1
```

ビルド前に実行すると、`src/v1/catalog.generated.ts` が更新されます。Firebase Functions では `tasksBinding` を `createTasksFunction` に、`schedules` と `taskCatalog` を `createSchedules` に渡します。

Nuxt モジュールは、Nuxt プロジェクトのルートから `functions/src/v1/catalog.generated.ts` を自動検出します。Nuxt を起動する前にカタログを生成してください。

開発中も反映するには、Functions プロジェクトの `package.json` に次のスクリプトを設定します。`--watch` は定義ファイルの追加・削除を監視し、同じプロジェクトの `typescript` と `tsconfig.json` で監視ビルドも実行します。対象ディレクトリの既定値は `src/v1` です。

```json
{
  "scripts": {
    "build": "bakusoku-generate-catalog && tsc",
    "build:watch": "bakusoku-generate-catalog --watch"
  }
}
```

定義は各ディレクトリの直下からファイル名順に登録されます。マイグレーションのファイル名には `001-` のような連番を付けて適用順を固定します。配列の中では記述順が適用順になります。

適用とロールバックは、計画の受付から完了まで一つずつ進めます。キューへの投入に失敗して「投入待ち」になった実行は、同じ実行 ID での再送または実行履歴からの取消ができます。

`createMigrationRecoverySchedule()` を Firebase Functions のエントリーポイントから export してデプロイすると、Cloud Tasks の再配信が終わった後でも停止した計画を検出できます。

```ts
import { createMigrationRecoverySchedule } from '@enlt-bakusoku/functions';

export const migrationsRecovery = createMigrationRecoverySchedule();
```

5 分ごとに進行中の計画を確認し、台帳の最終更新と、リースがある場合はその期限の両方から 1 時間以上経過した計画を復旧待ちにします。マイグレーションを実行できるのは管理者が復旧を完了してからです。

Nuxt のマイグレーション管理で「復旧する」を開きます。結果が不明な場合は対象バージョンの実データを確認し、部分的に変更されていれば整合した状態に直してから「適用済み」か「未適用」を確定してください。操作は適用台帳を更新して計画を終了します。途中のバージョンから進める場合は、一覧の現在位置を確認して新しい計画を作成してください。Nuxt を使わない場合は、管理者用のサーバーコードから `@enlt-bakusoku/functions/enqueue-task` の `getMigrationPlanStatus()` と `resolveStalledMigrationPlan({ executionId, applied, actorUid })` を利用できます。結果が分かっている計画では `applied` を省略できます。

定期処理をその場で実行する場合は、`InlineScheduleDefinition` の `execute(event)` に処理を書きます。Cloud Tasks に投入する場合は、`ScheduleDefinition` の `tasks` に登録します。

## 動作確認

このリポジトリ単体での確認は [playground/README.md](playground/README.md) を参照してください。
