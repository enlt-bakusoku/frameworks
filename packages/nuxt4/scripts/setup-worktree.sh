#!/usr/bin/env bash
# ワークツリーのルートで実行:
#   bakusoku-setup-worktree [コピー元のリポジトリ]
set -euo pipefail

if [[ $# -gt 1 ]]; then
  printf 'Usage: bakusoku-setup-worktree [source-repository]\n' >&2
  exit 1
fi

target_dir="$(git rev-parse --show-toplevel)"
common_dir="$(git rev-parse --path-format=absolute --git-common-dir)"
source_dir="${1:-$(dirname "$common_dir")}"

if [[ ! -f "$target_dir/package.json" ]]; then
  printf 'Error: 実行先に package.json がありません。\n' >&2
  exit 1
fi
command -v pnpm >/dev/null || { printf 'Error: pnpm が必要です。\n' >&2; exit 1; }

if [[ -e "$target_dir/.env" || -L "$target_dir/.env" ]]; then
  printf '既存の .env を保持します。\n'
else
  if [[ ! -f "$source_dir/.env" ]]; then
    printf 'Error: コピー元の .env がありません。コピー元を引数で指定してください。\n' >&2
    exit 1
  fi
  (umask 077; cp -- "$source_dir/.env" "$target_dir/.env")
  chmod 600 "$target_dir/.env"
  printf '.env をコピーしました。\n'
fi

if [[ -e "$target_dir/data" || -L "$target_dir/data" ]]; then
  printf '既存の data/ を保持します。\n'
else
  if [[ ! -d "$source_dir/data" ]]; then
    printf 'Error: コピー元の data/ がありません。コピー元を引数で指定してください。\n' >&2
    exit 1
  fi
  cp -a -- "$source_dir/data" "$target_dir/data"
  printf 'data/ を丸ごとコピーしました。\n'
fi

# npmjs 用のプロジェクト設定を雛形から用意する。
if [[ -e "$target_dir/.npmrc" || -L "$target_dir/.npmrc" ]]; then
  printf '既存の .npmrc を保持します。\n'
elif [[ -f "$target_dir/.npmrc.example" ]]; then
  (umask 077; cp -- "$target_dir/.npmrc.example" "$target_dir/.npmrc")
  chmod 600 "$target_dir/.npmrc"
  printf '.npmrc をコピーしました。\n'
fi

printf 'ルートの依存関係をインストールします。\n'
(cd "$target_dir" && pnpm install)
if [[ -f "$target_dir/functions/package.json" ]]; then
  printf 'functions の依存関係をインストールします。\n'
  (cd "$target_dir/functions" && pnpm install)
fi
printf 'ワークツリーの準備が完了しました。\n'
