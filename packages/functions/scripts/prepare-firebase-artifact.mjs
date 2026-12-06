#!/usr/bin/env node

import { cpSync, mkdirSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

// 当初は Cloud Build が非公開パッケージを取得できない問題に対応するため、
// 依存を tarball にしてデプロイ成果物に同梱していた。
// 現在は公開済みの依存を npmjs から取得し、functions/.firebase を
// Firebase CLI の関数検出と Cloud Build の両方で使えるように整える。
const root = process.cwd()
const target = join(root, '.firebase')
rmSync(target, { recursive: true, force: true })
mkdirSync(target)
for (const name of ['pnpm-lock.yaml', '.output']) {
  cpSync(join(root, name), join(target, name), { recursive: true })
}
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
delete manifest.devDependencies
delete manifest.scripts
writeFileSync(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
writeFileSync(join(target, '.npmrc'), 'registry=https://registry.npmjs.org/\nnode-linker=hoisted\n')
// Firebase resolves project-specific environment files from the configured source.
for (const name of readdirSync(root)) {
  if (name === '.env' || (name.startsWith('.env.') && !name.endsWith('.example'))) {
    cpSync(join(root, name), join(target, name))
  }
}
execFileSync('pnpm', ['install', '--lockfile-only', '--ignore-scripts', '--no-frozen-lockfile'], {
  cwd: target, stdio: 'inherit',
})
// Firebase's local discovery needs the compiled entry point and its runtime dependencies.
execFileSync('pnpm', ['install', '--prod', '--frozen-lockfile', '--ignore-scripts'], {
  cwd: target, stdio: 'inherit',
})
