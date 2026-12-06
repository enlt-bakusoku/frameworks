#!/usr/bin/env bash
# モジュール単位で版を同期する
# Usage: sync-module-version.sh <module> <version>
# module: nuxt4 | functions
set -euo pipefail

MODULE="${1:?Usage: sync-module-version.sh <module> <version>}"
VERSION="${2:?Usage: sync-module-version.sh <module> <version>}"
VERSION="${VERSION#v}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NPM_IMAGE="${NPM_IMAGE:-node:24-bookworm}"
NPM_MODE=""

# バージョン更新に使う npm の実行方法を解決する。
resolve_npm() {
  if command -v npm &>/dev/null; then
    NPM_MODE=local
    return
  fi
  if command -v docker &>/dev/null; then
    NPM_MODE=docker
    echo "npm が見つからないため、Docker（${NPM_IMAGE}）で実行します" >&2
    return
  fi
  echo "エラー: npm も Docker も見つかりません" >&2
  exit 1
}

# 解決済みの実行方法で npm コマンドを実行する。
run_npm() {
  case "$NPM_MODE" in
    local) (cd "$ROOT" && npm "$@") ;;
    docker)
      docker run --rm \
        -v "$ROOT:/work" \
        -w /work \
        --user "$(id -u):$(id -g)" \
        -e HOME=/tmp \
        "$NPM_IMAGE" \
        npm "$@"
      ;;
    *)
      echo "エラー: npm 実行モードが未初期化です" >&2
      exit 1
      ;;
  esac
}

# 指定した package.json のバージョンを更新する。
set_pkg_version() {
  local rel_dir="$1"
  run_npm pkg set "version=${VERSION}" --prefix "$rel_dir"
  echo "Updated ${rel_dir}/package.json version -> ${VERSION}"
}

case "$MODULE" in
  nuxt4)
    resolve_npm
    set_pkg_version "packages/nuxt4"
    ;;
  functions)
    resolve_npm
    set_pkg_version "packages/functions"
    ;;
  *)
    echo "エラー: 未知の module: ${MODULE}（nuxt4|functions）" >&2
    exit 1
    ;;
esac
