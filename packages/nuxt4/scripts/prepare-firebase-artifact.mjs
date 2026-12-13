import { copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

// Firebase CLI v15 で SSR をデプロイした際、.output/server の
// firebase-functions のバージョン解決と lib/v2/index.js の読み込みが失敗した。
// SSR の Nitro 設定では traceInclude で CLI が読む CommonJS エントリを含める。
// ここでは Cloud Build が .output/server 単体から公開依存を再インストールできるよう、
// 実行用の package.json と、成果物の依存に合う pnpm-lock.yaml を用意する。
const root = process.cwd()
const serverDir = resolve(process.argv[2] || resolve(root, '.output/server'))
const source = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const manifestPath = resolve(serverDir, 'package.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

manifest.packageManager = source.packageManager
manifest.main = 'index.mjs'
if (source.engines) {
  manifest.engines = source.engines
}
if (source.pnpm) {
  manifest.pnpm = source.pnpm
}
manifest.dependencies ??= {}
const frameworkVersion = source.dependencies?.['@google-cloud/functions-framework']
if (frameworkVersion) {
  manifest.dependencies['@google-cloud/functions-framework'] = frameworkVersion
}
delete manifest.devDependencies
delete manifest.scripts
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
writeFileSync(resolve(serverDir, '.npmrc'), 'registry=https://registry.npmjs.org/\nnode-linker=hoisted\n')

// Seed resolution from the imported lock to retain existing dependency versions.
copyFileSync(resolve(root, 'pnpm-lock.yaml'), resolve(serverDir, 'pnpm-lock.yaml'))
for (const name of ['package-lock.json', 'yarn.lock']) {
  rmSync(resolve(serverDir, name), { force: true })
}
execFileSync('pnpm', ['install', '--ignore-workspace', '--lockfile-only', '--ignore-scripts', '--prefer-offline', '--no-frozen-lockfile'], {
  cwd: serverDir,
  stdio: 'inherit',
})

