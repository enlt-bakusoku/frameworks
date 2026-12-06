#!/usr/bin/env bash
# 互換: 旧「全 packages 同一版」同期。新規は sync-module-version.sh を使う。
# Usage: sync-package-versions.sh <version>           # nuxt4 + functions 両方（非推奨）
#        sync-package-versions.sh <module> <version>  # sync-module-version.sh へ委譲
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ $# -eq 2 ]]; then
  exec bash "$ROOT/scripts/sync-module-version.sh" "$1" "$2"
fi

VERSION="${1:?Usage: sync-package-versions.sh <version>  または  <module> <version>}"
echo "警告: 全 packages 同一版同期は非推奨です。nuxt4 / functions を個別に上げてください。" >&2
bash "$ROOT/scripts/sync-module-version.sh" nuxt4 "$VERSION"
bash "$ROOT/scripts/sync-module-version.sh" functions "$VERSION"
