#!/usr/bin/env bash
# 互換ラッパ。モジュール別の準備は setup-release.sh を使う。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cat <<'EOF' >&2
モジュール別にリリースしてください:

  ./scripts/setup-release.sh nuxt4 [version]
  ./scripts/setup-release.sh functions [version]

手順の詳細: docs/cicd.md
EOF

if [[ "${1:-}" == "nuxt4" || "${1:-}" == "functions" ]]; then
  exec bash "$ROOT/scripts/setup-release.sh" "$@"
fi

exit 1
