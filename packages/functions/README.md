# @enlt-bakusoku/functions

Firebase Functions 向けのタスク、マイグレーション、スケジュール、メール配信を扱うパッケージです。

## インストール

```bash
pnpm add @enlt-bakusoku/functions
```

## タスクとスケジュール

`functions/src/index.ts` から export します。

```ts
import { createSchedules, createTasksFunction } from '@enlt-bakusoku/functions'

export const tasks = createTasksFunction(tasksBinding)
export const schedule = createSchedules(schedules, taskCatalog)
```

ユーザーごとに時刻が違う処理は、サーバから予約します。

```ts
import { enqueueTask } from '@enlt-bakusoku/functions/enqueue-task'
```

## カタログ

`src/v1` 配下の定義を default export し、ビルド前にカタログを生成します。1 ファイルから定義の配列を export することもできます。

| 定義ファイル | 型 |
| --- | --- |
| `task/*.task.ts` | `TaskDefinition<T>` |
| `migrate/*.migrate.ts` | `MigrationDefinition` |
| `schedule/*.schedule.ts` | `ScheduleDefinition` または `InlineScheduleDefinition` |

```bash
pnpm exec bakusoku-generate-catalog src/v1
```

生成先は `src/v1/catalog.generated.ts` です。Nuxt はプロジェクトルートの `functions/src/v1/catalog.generated.ts` を読みます。
Nuxt を起動する前に生成してください。

開発中も反映するには、Functions の `package.json` に次を置きます。
`--watch` は定義ファイルの追加と削除を監視し、同じプロジェクトの `typescript` と `tsconfig.json` で監視ビルドも実行します。
対象ディレクトリの既定値は `src/v1` です。

```json
{
  "scripts": {
    "build": "bakusoku-generate-catalog && tsc",
    "build:watch": "bakusoku-generate-catalog --watch"
  }
}
```

## メール

Firestore の `mails` に文書を書き、送信処理を `sendMail` に渡して export します。

```ts
import {
  createMailDeliveryFunction,
  createMailDeliveryRecoverySchedule,
} from '@enlt-bakusoku/functions'

export const mails = createMailDeliveryFunction(sendMail)
export const mailsRecovery = createMailDeliveryRecoverySchedule()
```

## マイグレーションの復旧

```ts
import { createMigrationRecoverySchedule } from '@enlt-bakusoku/functions'

export const migrationsRecovery = createMigrationRecoverySchedule()
```
