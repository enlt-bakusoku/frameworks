#!/usr/bin/env node

import { execFile, execFileSync } from 'node:child_process'
import { copyFileSync, existsSync } from 'node:fs'
import { promisify } from 'node:util'

const mode = process.argv[2]
if (mode !== 'ssr' && mode !== 'ssg') {
  throw new Error('Usage: bakusoku-predeploy <ssr|ssg>')
}

const project = process.env.GCLOUD_PROJECT
  || (await promisify(execFile)('firebase', ['use'])).stdout.trim()
const projectEnv = `.env.${project}`
const dotenv = mode === 'ssg' && !existsSync(projectEnv) ? '.env' : projectEnv
if (!existsSync(dotenv)) {
  throw new Error(`${dotenv} が存在しません。デプロイ用の環境変数ファイルを作成してください。`)
}

const args = mode === 'ssr' ? ['build', '--preset', 'firebase'] : ['generate']
execFileSync('pnpm', ['run', ...args, '--dotenv', dotenv], { stdio: 'inherit' })
if (mode === 'ssr') {
  copyFileSync(dotenv, '.output/server/.env')
}
