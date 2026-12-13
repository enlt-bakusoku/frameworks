# Changelog — @enlt-bakusoku/nuxt4

## [2.1.1]

- Windows でも Nuxt のビルド用ダミー認証ファイルを作成できるようにした。（ALPHA_FRAMEWORK-69）
- Windows で `bakusoku-dev` から開発サーバーとエミュレーターを起動・停止できるようにした。（ALPHA_FRAMEWORK-70）
- Firebase 向け SSR 成果物に Vue のサーバーレンダラーを同梱し、成果物単体で依存をインストールできるよう lockfile の生成を修正した。（ALPHA_FRAMEWORK-73）
- Node.js 24 の SSR 環境で Firebase Admin がセッション Cookie の署名を検証できるようにした。（ALPHA_FRAMEWORK-76）
- 初回ログインのプロフィール作成時に、読み取りエラーを未作成と区別し、同時に作成されたプロフィールを上書きしないようにした。（ALPHA_FRAMEWORK-79）

## [2.1.0]

- 初回公開
