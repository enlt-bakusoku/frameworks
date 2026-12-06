# @enlt-bakusoku/nuxt4

## ユーザー管理で保存に失敗したとき

- 登録時にプロフィールを保存できなかった場合は、その登録用に作成した Firebase Auth アカウントを取り消します。取り消しにも失敗して登録を再試行できない場合は、サーバーログの `Failed to create user` に記録された UID を使って Auth と Firestore の両方を照合してください。中断した登録の残存データと確認できれば、管理者セッションで `DELETE /api/users/:id` を実行してから登録をやり直せます。
- 編集の保存に失敗した場合は、同じ編集内容で再試行できます。プロフィールには同期時点の Auth の値を反映します。
- 削除が中断された場合、プロフィールの権限を外して「削除待ち」として一覧に残します。管理者は一覧の「削除を再試行」から続行できます。
- 編集で Auth の更新後にプロフィール保存が失敗した場合は、Auth を更新前のメールアドレス、表示名、無効化状態に戻します。パスワードはプロフィール保存の後に変更します。
- 最後の有効な管理者は、無効化、管理者以外への変更、削除ができません。

## 公開登録

ログインしていない作成は `role=user` だけで、メール未確認のアカウントになります。確認メールのリンクを開くまでログインできません。未確認のパスワードアカウントは、同じメールアドレスでの再登録がパスワードを引き取ります。確認済みのアカウントはパスワードを変えません。プロフィールが無い確認済みアカウントは、そのパスワードでログインしたときにプロフィールを作ります。

管理者がログイン中に作成したアカウントは確認済みです。無効な管理者と削除待ちの利用者は、管理画面と Firestore の利用者一覧を使えません。Firestore のルールは、利用側の `firestore.rules` に書きます。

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
