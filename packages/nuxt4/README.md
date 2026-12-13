# @enlt-bakusoku/nuxt4

Nuxt 4 向けの画面、認証、管理画面を提供するモジュールです。

## インストール

```bash
pnpm add @enlt-bakusoku/nuxt4
```

## 組み込み

```ts
export default defineNuxtConfig({
  extends: ['@enlt-bakusoku/nuxt4/layer'],
  modules: ['@enlt-bakusoku/nuxt4'],
  bakusoku: {
    userSchemas: './shared/schemas/user',
  },
})
```

`userSchemas` は、アプリのユーザースキーマへのパスです。

## マイグレーションの実行権限

管理画面でマイグレーションを実行、ロールバック、取り消し、復旧するには、Firestore の `users/{uid}` に `role: 'admin'` とブール値の `canRunMigrations: true` が必要です。権限の付与と取り消しは、権限を持つ運用担当者が Firebase コンソールまたは Admin SDK から行います。取り消すにはフィールドを削除するか `false` にします。

通常の管理者は、マイグレーションの状態と履歴を閲覧でき、引き続き通常タスクを操作できます。アプリ独自の Firestore ルールでも、クライアントから `canRunMigrations` を書き込めないようにしてください。

## ローカル開発

Nuxt と Firebase Emulator をローカルで起動する開発用コマンドです。Node.js 22 以上、Linux（WSL を含む）または macOS で使えます。開発対象のアプリに Firebase CLI と pnpm を用意してください。

`bakusoku-dev` はこのパッケージに同梱されています。アプリの `package.json` の `scripts` に必要なコマンドを設定します。

```json
{
  "dev:all": "bakusoku-dev all",
  "dev:backend": "bakusoku-dev backend",
  "emulators:start": "bakusoku-dev emulators:start",
  "emulators:stop": "bakusoku-dev emulators:stop",
  "functions:shell": "bakusoku-dev functions:shell"
}
```

- `pnpm dev:all` は Emulator の起動を待ってから `pnpm dev` を実行します。Nuxt には Firebase のプロジェクト ID と Cloud Tasks Emulator の接続先を渡します。
- `pnpm dev:backend` はバックエンドを立ち上げます。両方の開発コマンドで、`functions/package.json` に `build:watch` があれば実行します。
- `pnpm emulators:start` は Emulator を単独で起動します。開発コマンドと同様に `./data` からインポートし、終了時にエクスポートします。
- `pnpm emulators:stop` は、そのアプリでこのパッケージが起動した Emulator を終了させ、エクスポートの完了を待ちます。
- `pnpm functions:shell` は Functions の対話シェルを開きます。

`firebase.json` と `package.json` があるディレクトリがアプリのルートです。起動時はルートの `.env` を読み込みます。環境変数がすでに設定されていれば、その値が優先されます。停止以外のコマンドには `NUXT_PUBLIC_FIREBASE_PROJECT_ID` が必要です。
