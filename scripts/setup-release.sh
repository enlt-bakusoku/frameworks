#!/usr/bin/env bash
# モジュール別リリース準備（版同期・CHANGELOG）
# Usage:
#   ./scripts/setup-release.sh <module> [version] [--commit|--no-commit]
# module: nuxt4 | functions
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

MODULE=""
VERSION=""
FORCE_COMMIT="" # yes|no|""

# リリース準備スクリプトの使い方を表示する。
usage() {
  cat <<'EOF'
Usage: ./scripts/setup-release.sh <module> [version] [options]

module: nuxt4 | functions

Options:
  --commit / --no-commit        終了時に chore(release) コミットするか
EOF
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage ;;
    --commit) FORCE_COMMIT=yes; shift ;;
    --no-commit) FORCE_COMMIT=no; shift ;;
    nuxt4|functions)
      MODULE="$1"; shift
      ;;
    *)
      if [[ -z "$VERSION" && "$1" != -* ]]; then
        VERSION="$1"; shift
      else
        echo "不明な引数: $1" >&2
        usage
      fi
      ;;
  esac
done

[[ -n "$MODULE" ]] || usage

# 対象パッケージのリリースタグの接頭辞を返す。
tag_prefix() {
  case "$1" in
    nuxt4) echo "nuxt4-v" ;;
    functions) echo "functions-v" ;;
  esac
}

# 対象パッケージの変更履歴ファイルを特定する。
changelog_path() {
  case "$1" in
    nuxt4) echo "packages/nuxt4/CHANGELOG.md" ;;
    functions) echo "packages/functions/CHANGELOG.md" ;;
  esac
}

# 対象パッケージの最新のリリースタグを取得する。
latest_git_tag() {
  local prefix
  prefix="$(tag_prefix "$MODULE")"
  git tag -l "${prefix}*" --sort=-v:refname 2>/dev/null | head -1 || true
}

# ローカルの package.json から対象パッケージのバージョンを取得する。
local_version() {
  case "$MODULE" in
    nuxt4)
      if command -v npm &>/dev/null; then
        npm pkg get version --prefix packages/nuxt4 2>/dev/null | tr -d '"'
      else
        grep -m1 '"version"' packages/nuxt4/package.json | sed 's/.*: *"\([^"]*\)".*/\1/'
      fi
      ;;
    functions)
      if command -v npm &>/dev/null; then
        npm pkg get version --prefix packages/functions 2>/dev/null | tr -d '"'
      else
        grep -m1 '"version"' packages/functions/package.json | sed 's/.*: *"\([^"]*\)".*/\1/'
      fi
      ;;
  esac
}

PREFIX="$(tag_prefix "$MODULE")"
CL_PATH="$(changelog_path "$MODULE")"
LATEST_TAG="$(latest_git_tag)"
LOCAL_VER="$(local_version)"

echo "module:      ${MODULE}"
echo "latest tag:  ${LATEST_TAG:-（なし）}"
echo "local ver:   ${LOCAL_VER}"
echo

if [[ -z "$VERSION" ]]; then
  if [[ -t 0 ]]; then
    read -r -p "リリースするバージョン [${LOCAL_VER}]: " input || true
    VERSION="${input:-$LOCAL_VER}"
  else
    VERSION="$LOCAL_VER"
  fi
fi
VERSION="${VERSION#v}"

if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-].*)?$ ]]; then
  echo "エラー: バージョン形式が不正です: ${VERSION}" >&2
  exit 1
fi

TAG="${PREFIX}${VERSION}"
if git rev-parse "$TAG" &>/dev/null; then
  echo "警告: タグ ${TAG} は既に存在します（続行します）" >&2
fi

echo "→ sync ${MODULE} @ ${VERSION}"
bash "$ROOT/scripts/sync-module-version.sh" "$MODULE" "$VERSION"

# 指定バージョンの見出しがなければ変更履歴に追加する。
ensure_changelog_section() {
  local file="$1"
  local ver="$2"
  local date
  date="$(date +%Y-%m-%d)"
  if [[ ! -f "$file" ]]; then
    echo "エラー: ${file} がありません" >&2
    exit 1
  fi
  if grep -qE "^## \[${ver}\]" "$file"; then
    echo "CHANGELOG: ## [${ver}] は既にあります（スキップ）"
    return 0
  fi
  local tmp
  tmp="$(mktemp)"
  awk -v ver="$ver" -v date="$date" '
    BEGIN { inserted=0 }
    /^# / && !inserted {
      print
      print ""
      print "## [" ver "] - " date
      print ""
      print "### Added"
      print ""
      print "- TODO"
      print ""
      print "### Changed"
      print ""
      print "- TODO"
      print ""
      print "### Fixed"
      print ""
      print "- TODO"
      print ""
      inserted=1
      next
    }
    { print }
    END {
      if (!inserted) {
        print ""
        print "## [" ver "] - " date
        print ""
        print "### Added"
        print ""
        print "- TODO"
      }
    }
  ' "$file" >"$tmp"
  mv "$tmp" "$file"
  echo "CHANGELOG: ## [${ver}] を ${file} に追加しました"
}

ensure_changelog_section "$CL_PATH" "$VERSION"

if [[ -n "${EDITOR:-}" && -t 0 ]]; then
  read -r -p "CHANGELOG を EDITOR で開きますか? [y/N]: " open_ed || true
  if [[ "$open_ed" =~ ^[Yy]$ ]]; then
    "$EDITOR" "$CL_PATH"
  fi
else
  echo "CHANGELOG を編集してください: ${CL_PATH}"
fi

echo
echo "次のステップ:"
echo "  1. ${CL_PATH} を編集（空の TODO 見出しは削除）"
echo "  2. git commit -m \"chore(release/${MODULE}): v${VERSION}\""
echo "  3. git push && git tag ${TAG} && git push origin ${TAG}"
echo

do_commit="$FORCE_COMMIT"
if [[ -z "$do_commit" ]]; then
  if [[ -t 0 ]]; then
    read -r -p "リリース用にコミットしますか? [y/N]: " ans || true
    if [[ "$ans" =~ ^[Yy]$ ]]; then
      do_commit=yes
    else
      do_commit=no
    fi
  else
    do_commit=no
  fi
fi

if [[ "$do_commit" == "yes" ]]; then
  git add -- "$CL_PATH" || true
  case "$MODULE" in
    nuxt4)
      git add -- packages/nuxt4/package.json || true
      ;;
    functions)
      git add -- packages/functions/package.json || true
      ;;
  esac
  if git diff --staged --quiet; then
    echo "ステージする変更がありません"
  else
    git commit -m "chore(release/${MODULE}): v${VERSION}"
    echo "コミットしました（tag は手動: git tag ${TAG}）"
  fi
fi
