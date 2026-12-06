#!/usr/bin/env bash
# CHANGELOG.md から ## [X.Y.Z] 節を抽出する
# Usage: extract-changelog.sh <changelog-path> <version> [output-file]
# output-file 省略時は stdout
set -euo pipefail

CHANGELOG="${1:?Usage: extract-changelog.sh <changelog-path> <version> [output-file]}"
VERSION="${2:?Usage: extract-changelog.sh <changelog-path> <version> [output-file]}"
OUTPUT="${3:-}"

if [[ ! -f "$CHANGELOG" ]]; then
  echo "エラー: CHANGELOG が見つかりません: ${CHANGELOG}" >&2
  exit 1
fi

# 先頭の v を許容
VERSION="${VERSION#v}"

extracted="$(awk -v ver="$VERSION" '
  BEGIN { found=0 }
  /^## \[/ {
    if (found) { exit }
    # ## [0.2.11] or ## [0.2.11] - date
    hdr = $0
    sub(/^## \[/, "", hdr)
    sub(/\].*$/, "", hdr)
    if (hdr == ver) {
      found=1
      print
      next
    }
  }
  found { print }
  END {
    if (!found) {
      exit 2
    }
  }
' "$CHANGELOG")" || {
  echo "エラー: ${CHANGELOG} に ## [${VERSION}] 節がありません" >&2
  exit 1
}

if [[ -z "$(printf '%s' "$extracted" | tr -d '[:space:]')" ]]; then
  echo "エラー: ## [${VERSION}] 節が空です" >&2
  exit 1
fi

if [[ -n "$OUTPUT" ]]; then
  printf '%s\n' "$extracted" >"$OUTPUT"
  echo "Wrote ${OUTPUT}" >&2
else
  printf '%s\n' "$extracted"
fi
