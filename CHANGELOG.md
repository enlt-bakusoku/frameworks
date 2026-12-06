# Changelog（索引）

モジュールごとに版・CHANGELOG・Git タグを分けている。
新規リリースではプレフィックス付きタグだけを使う。

| モジュール | CHANGELOG | タグ |
|------------|-----------|------|
| nuxt4 (`@enlt-bakusoku/nuxt4`) | [packages/nuxt4/CHANGELOG.md](packages/nuxt4/CHANGELOG.md) | `nuxt4-v*` |
| functions (`@enlt-bakusoku/functions`) | [packages/functions/CHANGELOG.md](packages/functions/CHANGELOG.md) | `functions-v*` |

リリース手順と CI は [docs/cicd.md](docs/cicd.md)。

```bash
./scripts/setup-release.sh <module> [version]
```
