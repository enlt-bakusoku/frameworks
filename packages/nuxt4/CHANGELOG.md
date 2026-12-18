# Changelog — @enlt-bakusoku/nuxt4

## [2.1.2] - 2026-12-18

- マイグレーションの実行・復旧・取り消しに専用の権限を適用した。（ALPHA_FRAMEWORK-58）
- セッション Cookie 更新時の ID トークン再取得が連鎖しないようにした。（ALPHA_FRAMEWORK-67）
- デバッグプラグインが Pinia の初期化を待つようにした。
- 開発用の Nuxt UI を 4.13.2 に更新した。（ALPHA_FRAMEWORK-53）
- 必要な Pinia のバージョンを `^4.1.0`、Nuxt UI を `^4.7.0` に変更した。既存アプリでは `@pinia/nuxt` も `^1.0.3` に更新する。
- SSR の認証ストアをリクエストごとに取得し、別のリクエストの認証状態を参照しないようにした。（ALPHA_FRAMEWORK-68）

## [2.1.2-rc1] - 2026-12-13

- マイグレーションの実行・復旧・取り消しに専用の権限を適用した。（ALPHA_FRAMEWORK-58）
- セッション Cookie 更新時の ID トークン再取得が連鎖しないようにした。（ALPHA_FRAMEWORK-67）
- デバッグプラグインが Pinia の初期化を待つようにした。
- 開発用の Nuxt UI を 4.13.2 に更新した。（ALPHA_FRAMEWORK-53）


## [2.1.1]

- Windows でも Nuxt のビルド用ダミー認証ファイルを作成できるようにした。（ALPHA_FRAMEWORK-69）
- Windows で `bakusoku-dev` から開発サーバーとエミュレーターを起動・停止できるようにした。（ALPHA_FRAMEWORK-70）
- Firebase 向け SSR 成果物に Vue のサーバーレンダラーを同梱し、成果物単体で依存をインストールできるよう lockfile の生成を修正した。（ALPHA_FRAMEWORK-73）
- Node.js 24 の SSR 環境で Firebase Admin がセッション Cookie の署名を検証できるようにした。（ALPHA_FRAMEWORK-76）
- 初回ログインのプロフィール作成時に、読み取りエラーを未作成と区別し、同時に作成されたプロフィールを上書きしないようにした。（ALPHA_FRAMEWORK-79）

## [2.1.0]

- 初回公開
