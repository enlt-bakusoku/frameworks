#!/usr/bin/env node

import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const root = process.cwd()
const sources = process.argv.length > 2 ? process.argv.slice(2) : ['.output/server']
if (process.argv.length === 2 && existsSync(resolve(root, 'functions', 'package.json'))) {
  sources.unshift('functions/.firebase')
}

for (const source of sources) {
  const target = mkdtempSync(join(tmpdir(), 'bakusoku-deploy-'))
  try {
    for (const name of ['package.json', 'pnpm-lock.yaml', '.npmrc']) {
      const from = resolve(root, source, name)
      if (!existsSync(from)) {
        throw new Error(`Missing ${source}/${name}. Run a firebase preset build first for .output/server.`)
      }
      cpSync(from, join(target, name), { recursive: true })
    }
    // Copy only compiled application code, never local environment files.
    for (const name of source.endsWith('/.firebase') ? ['.output'] : ['index.mjs', 'chunks']) {
      cpSync(resolve(root, source, name), join(target, name), { recursive: true })
    }
    const cleanHome = join(target, '.clean-home')
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !/token|npm_config|pnpm_|corepack_/i.test(key)))
    env.HOME = cleanHome
    env.NPM_CONFIG_USERCONFIG = join(target, '.empty-npmrc')
    writeFileSync(env.NPM_CONFIG_USERCONFIG, '')
    execFileSync('pnpm', ['install', '--prod', '--frozen-lockfile', '--store-dir', join(target, '.store')], {
      cwd: target, stdio: 'inherit', env,
    })
    const require = createRequire(join(target, 'package.json'))
    for (const name of ['firebase-functions', 'firebase-admin', '@google-cloud/functions-framework']) {
      if (!require.resolve(name).startsWith(target + sep)) throw new Error(`External dependency: ${name}`)
      require(name)
    }
    // Firebase CLI reads this CommonJS path on disk; package "exports" may block require.resolve.
    const v2Entry = join(target, 'node_modules/firebase-functions/lib/v2/index.js')
    if (!existsSync(v2Entry)) {
      throw new Error('Missing firebase-functions/lib/v2/index.js in the artifact')
    }
    /** 配備成果物のシンボリックリンクを走査して参照先を検証する。 */
    function checkLinks(dir) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isSymbolicLink() && !realpathSync(path).startsWith(target + sep)) {
          throw new Error('Deployment contains an external symlink')
        }
        if (entry.isDirectory()) checkLinks(path)
      }
    }
    checkLinks(target)
    const manifest = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'))
    execFileSync(process.execPath, ['--input-type=module', '-e',
      `await import(${JSON.stringify('./' + manifest.main)}); process.exit(0)`], {
      cwd: target,
      stdio: 'inherit',
      timeout: 30000,
    })
    console.log(`${source}: production install, module loading and symlinks verified`)
  } finally {
    rmSync(target, { recursive: true, force: true })
  }
}
