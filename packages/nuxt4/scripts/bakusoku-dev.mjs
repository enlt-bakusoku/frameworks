#!/usr/bin/env node

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, realpathSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createConnection, createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv, stripVTControlCharacters } from 'node:util'
import { openDevLogRelay } from './dev-log-relay.mjs'

const usage = 'Usage: bakusoku-dev <all|backend|emulators:start|emulators:stop|functions:shell>'
const windows = process.platform === 'win32'

/** 現在のディレクトリから Firebase と npm の設定を持つプロジェクトルートを探す。 */
function findProject() {
  let root = process.cwd()
  while (!['firebase.json', 'package.json'].every(file => existsSync(join(root, file)))) {
    const parent = dirname(root)
    if (parent === root) {
      throw new Error('プロジェクトルートが見つかりません（firebase.json と package.json が必要です）')
    }
    root = parent
  }
  return realpathSync(root)
}

/** プロジェクトの環境変数を読み込み、Firebase プロジェクト ID を検証する。 */
function projectEnv(root) {
  const dotenv = join(root, '.env')
  const env = { ...(existsSync(dotenv) ? parseEnv(readFileSync(dotenv, 'utf8')) : {}), ...process.env }
  if (!env.NUXT_PUBLIC_FIREBASE_PROJECT_ID) {
    throw new Error('NUXT_PUBLIC_FIREBASE_PROJECT_ID が必要です（.env を確認してください）')
  }
  return env
}

/** リレーが未使用の場合は、子プロセスの出力を直接端末へ流す。 */
function writeJobLog(label, line, stderr) {
  const output = stderr ? process.stderr : process.stdout
  output.write(`[${label}] ${line}\n`)
}

/** 子プロセスを起動し、終了結果と割り込み手段を返す。 */
function start(command, args, { root, env, label, stopping, report = writeJobLog }) {
  // Run the project's Firebase CLI directly so Windows can request a graceful shutdown over IPC.
  const firebase = windows && command === 'firebase'
  const ipc = firebase && Boolean(label)
  if (firebase) {
    const require = createRequire(join(root, 'package.json'))
    const manifest = require.resolve('firebase-tools/package.json')
    const entry = join(dirname(manifest), require(manifest).bin.firebase)
    const preload = new URL('./firebase-stop.mjs', import.meta.url).href
    command = process.execPath
    args = [...(ipc ? ['--import', preload] : []), entry, ...args]
  }
  // Background jobs get their own process group. Interactive commands share the terminal.
  const childEnv = label
    ? {
        ...env,
        FORCE_COLOR: env.FORCE_COLOR ?? '1',
      }
    : env
  const stdio = label ? ['ignore', 'pipe', 'pipe'] : ['inherit', 'inherit', 'inherit']
  if (ipc) stdio.push('ipc')
  const child = spawn(command, args, {
    cwd: root,
    env: childEnv,
    detached: Boolean(label),
    stdio,
  })
  if (label) {
    for (const [input, stderr] of [[child.stdout, false], [child.stderr, true]]) {
      createInterface({ input }).on('line', line => {
        // pnpm can print a lifecycle failure when its watcher receives our shutdown signal.
        if (stopping?.aborted && /^\s*ELIFECYCLE\b/.test(stripVTControlCharacters(line))) return
        report(label, line, stderr)
      })
    }
  }
  let exited = false
  const done = new Promise(resolve => {
    child.once('error', error => resolve({ error }))
    child.once('exit', () => { exited = true })
    child.once('close', (code, signal) => resolve({ code, signal }))
  })
  return {
    done,
    /** 起動したプロセスにプラットフォームに応じた停止を要求する。 */
    interrupt() {
      if (!child.pid || ((!label || windows) && exited)) return
      if (ipc) {
        child.send('stop', error => {
          if (error && error.code !== 'ERR_IPC_CHANNEL_CLOSED') report(label, error.message, true)
        })
        return
      }
      if (windows) {
        execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => {
          if (error && !exited) {
            report(label ?? 'dev', error.message, true)
            child.kill()
          }
        })
        return
      }
      try {
        process.kill(label ? -child.pid : child.pid, 'SIGINT')
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    },
  }
}

/** 子プロセスの終了結果を検証し、起動や実行の失敗を例外として伝える。 */
function requireSuccess(result, label) {
  if (result.error) throw result.error
  if (result.code !== 0) {
    throw new Error(`${label} が終了しました (${result.signal ?? result.code})`)
  }
}

/** Functions パッケージに監視ビルド用のスクリプトがあるか確認する。 */
function hasFunctionsWatch(root) {
  const path = join(root, 'functions', 'package.json')
  return existsSync(path) && Boolean(JSON.parse(readFileSync(path, 'utf8')).scripts?.['build:watch'])
}

/** 待ち受け設定を接続確認に使えるホスト名とポートに変換する。 */
function emulatorAddress(config, port) {
  const host = config?.host
  return {
    host: !host || host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host,
    port: config?.port ?? port,
  }
}

/** IPv6 の括弧を含め、接続先をホストとポートの文字列に整える。 */
function addressText({ host, port }) {
  return `${host.includes(':') ? `[${host}]` : host}:${port}`
}

/** 指定された接続先への TCP 接続が成立するか確認する。 */
function tcpReady(address, signal) {
  return new Promise(resolve => {
    const socket = createConnection({ ...address, signal })
    let connected = false
    socket.once('connect', () => {
      connected = true
      socket.destroy()
    })
    socket.once('error', () => {})
    socket.setTimeout(1000, () => socket.destroy())
    socket.once('close', () => resolve(connected))
  })
}

/** UI と設定済みのエミュレーターが接続可能になるまで待つ。 */
async function waitReady(emulators, stopping) {
  const timeout = AbortSignal.timeout(60_000)
  const signal = AbortSignal.any([stopping, timeout])
  const checks = []
  if (emulators.ui?.enabled !== false) {
    const url = `http://${addressText(emulatorAddress(emulators.ui, 4000))}/`
    checks.push([url, async () => {
      try {
        const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]) })
        await response.body?.cancel()
        return true
      } catch {
        return false
      }
    }])
  }
  for (const [name, defaultPort] of [['auth', 9099], ['firestore', 8080]]) {
    if (emulators[name]) {
      const address = emulatorAddress(emulators[name], defaultPort)
      checks.push([addressText(address), () => tcpReady(address, signal)])
    }
  }
  await Promise.all(checks.map(async ([address, ready]) => {
    try {
      signal.throwIfAborted()
      while (!await ready()) {
        await delay(500, undefined, { signal })
      }
    } catch (error) {
      if (timeout.aborted && !stopping.aborted) {
        throw new Error(`Emulator の起動待ちがタイムアウトしました: ${address}`, { cause: error })
      }
      throw error
    }
  }))
}

/** プロジェクトごとの制御ソケットのパスを求め、親ディレクトリのアクセス権を検証する。 */
function controlPath(root) {
  const projectKey = createHash('sha256').update(root).digest('hex').slice(0, 32)
  if (windows) return '\\\\.\\pipe\\bakusoku-dev-' + projectKey

  const uid = process.getuid()
  const dir = `/tmp/bakusoku-dev-${uid}`
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const info = lstatSync(dir)
  if (!info.isDirectory() || info.uid !== uid || (info.mode & 0o077) !== 0) {
    throw new Error(`Emulator の制御ディレクトリを使用できません: ${dir}`)
  }
  return join(dir, `${projectKey}.sock`)
}

/** 制御ソケットに接続し、必要に応じて停止を要求する。 */
function requestControl(path, stop) {
  return new Promise((resolve, reject) => {
    const client = createConnection(path)
    client.once('connect', () => {
      // Windows named pipes cannot half-close while waiting for the server's reply.
      if (windows) client.write(stop ? '1' : '0')
      else client.end(stop ? '1' : undefined)
    })
    client.once('error', reject)
    client.once('end', resolve)
    if (windows) {
      client.once('data', () => {
        client.destroy()
        resolve()
      })
    }
  })
}

/** 起動確認や停止要求を受け付ける制御ソケットを開く。 */
async function openControl(path, stop) {
  const clients = new Set()
  const server = createServer({ allowHalfOpen: true }, client => {
    clients.add(client)
    client.once('close', () => clients.delete(client))
    client.on('error', () => client.destroy())
    client.on('data', data => {
      if (data.includes(49)) stop()
      else if (windows && data.includes(48)) client.end('0')
    })
    client.once('end', () => {
      // A connection without a stop request is only checking for a live server.
      if (client.bytesRead === 0) client.end()
    })
  })
  /** 制御ソケットでの待ち受け開始を Promise で扱う。 */
  const listen = () => new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(path, () => {
      server.off('error', reject)
      resolve()
    })
  })
  try {
    await listen()
  } catch (error) {
    // 既存のプロセスから応答がある場合は、その制御ソケットを維持する。
    if (error.code !== 'EADDRINUSE') throw error
    const socket = windows ? undefined : statSync(path, { throwIfNoEntry: false })
    try {
      await requestControl(path, false)
    } catch (probeError) {
      if (!['ENOENT', 'ECONNREFUSED'].includes(probeError.code)) throw probeError
      if (!windows) {
        const current = statSync(path, { throwIfNoEntry: false })
        // 確認中に別のプロセスがソケットを作り直した場合に備え、確認したものと同じときだけ削除する。
        if (current?.isSocket() && current.ino === socket?.ino) unlinkSync(path)
      }
      await listen()
      return () => closeControl(server, clients)
    }
    throw new Error('このプロジェクトの Emulator はすでに起動しています', { cause: error })
  }
  return () => closeControl(server, clients)
}

/** 制御ソケットの待ち受けを止め、接続しているクライアントを閉じる。 */
function closeControl(server, clients) {
  server.close()
  for (const client of clients) client.end(windows ? '0' : undefined)
}

/** コマンドに応じてエミュレーターと開発用プロセスを起動し、終了を管理する。 */
async function runEmulators(command, root, env) {
  const stack = command !== 'emulators:start'
  const watch = stack && hasFunctionsWatch(root)
  const emulators = stack ? JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8')).emulators ?? {} : {}
  const abort = new AbortController()
  const jobs = []
  let relay
  /** 停止を通知し、起動済みのプロセスに割り込みを送る。 */
  const stop = () => {
    if (abort.signal.aborted) return
    abort.abort()
    const report = relay?.report ?? writeJobLog
    report('emulators', '終了しています。データのエクスポート完了をお待ちください。', true)
    for (const job of jobs) job.interrupt()
  }
  const closeControl = await openControl(controlPath(root), stop)
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  const rawMode = process.stdin.isRaw
  /** 開発用プロセスを起動して終了管理の対象に加える。 */
  const launch = (bin, args, options) => {
    const job = start(bin, args, { root, env, report: relay?.report, ...options })
    jobs.push(job)
    return job.done
  }
  try {
    if (command === 'all' && process.stdin.isTTY && process.stdout.isTTY && !env.CI && env.NUXT_TUI !== 'plain') {
      try {
        relay = await openDevLogRelay(writeJobLog)
      } catch (error) {
        console.warn('[emulators] Nuxt のログに接続できないため、端末へ直接出力します。', error.message)
      }
    }
    abort.signal.throwIfAborted()
    const emulator = launch('firebase', [
      'emulators:start', `--project=${env.NUXT_PUBLIC_FIREBASE_PROJECT_ID}`,
      '--import=./data', '--export-on-exit',
    ], { label: 'emulators' })
    if (!stack) {
      const result = await emulator
      if (!abort.signal.aborted) requireSuccess(result, 'Emulator')
      return
    }

    const workers = []
    const emulatorExit = emulator.then(result => {
      requireSuccess(result, 'Emulator')
      throw new Error('Emulator が終了しました')
    })
    if (watch || command === 'all') {
      // 依存先の起動完了を待つ間にエミュレーターが終了した場合は、開発用プロセスの起動を中断する。
      await Promise.race([waitReady(emulators, abort.signal), emulatorExit])
      abort.signal.throwIfAborted()
    }
    const pnpmPath = env.npm_config_user_agent?.startsWith('pnpm/') ? env.npm_execpath : undefined
    const scriptPath = pnpmPath && /\.[cm]?js$/i.test(pnpmPath)
    const useCmd = windows && !scriptPath && !/\.exe$/i.test(pnpmPath ?? '')
    // The cmd.exe fallback receives only fixed arguments for the two pnpm scripts.
    const [pnpm, ...pnpmArgs] = scriptPath
      ? [process.execPath, pnpmPath]
      : useCmd ? ['cmd.exe', '/d', '/c', 'pnpm'] : [pnpmPath || 'pnpm']
    if (watch) {
      workers.push(launch(pnpm, [...pnpmArgs, '--dir', 'functions', 'build:watch'], {
        label: 'functions',
        stopping: abort.signal,
      })
        .then(result => {
          requireSuccess(result, 'Functions build:watch')
          throw new Error('Functions build:watch が終了しました')
        }))
    }
    if (command === 'all') {
      const project = env.NUXT_PUBLIC_FIREBASE_PROJECT_ID
      const nuxtEnv = {
        ...env,
        GCLOUD_PROJECT: project,
        GOOGLE_CLOUD_PROJECT: project,
        CLOUD_TASKS_EMULATOR_HOST: env.CLOUD_TASKS_EMULATOR_HOST || addressText(emulatorAddress(emulators.tasks, 9499)),
        ...(relay ? { BAKUSOKU_DEV_LOG_SOCKET: relay.path } : {}),
      }
      relay?.waitForNuxt()
      workers.push(launch(pnpm, [...pnpmArgs, 'dev'], { env: nuxtEnv }).then(result => requireSuccess(result, 'Nuxt')))
    }
    await Promise.race([emulatorExit, ...workers])
  } catch (error) {
    if (!abort.signal.aborted) throw error
  } finally {
    try {
      if (stack || abort.signal.aborted) stop()
      await Promise.all(jobs.map(job => job.done))
    } finally {
      if (process.stdin.isTTY && process.stdin.isRaw !== rawMode) process.stdin.setRawMode(rawMode)
      closeControl()
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      await relay?.close()
    }
  }
}

/** コマンドを検証し、対応する開発用処理を実行する。 */
async function main(args) {
  const [command] = args
  if (args.length === 0 || (args.length === 1 && ['-h', '--help'].includes(command))) {
    console.log(usage)
    return
  }
  if (args.length !== 1 || !['all', 'backend', 'emulators:start', 'emulators:stop', 'functions:shell'].includes(command)) {
    throw new Error(usage)
  }

  const root = findProject()
  if (command === 'emulators:stop') {
    try {
      await requestControl(controlPath(root), true)
    } catch (error) {
      if (!['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw error
      console.log('このプロジェクトで bakusoku-dev が起動した Emulator は実行されていません。')
    }
    return
  }

  const env = projectEnv(root)
  if (command === 'functions:shell') {
    const job = start('firebase', ['functions:shell', `--project=${env.NUXT_PUBLIC_FIREBASE_PROJECT_ID}`], { root, env })
    /** 終了シグナルを Functions シェルに転送する。 */
    const forward = () => job.interrupt()
    // Windows sends terminal Ctrl+C to both attached processes.
    if (!windows) process.on('SIGINT', forward)
    process.on('SIGTERM', forward)
    try {
      const result = await job.done
      if (result.error) throw result.error
      process.exitCode = result.code ?? (result.signal === 'SIGINT' ? 130 : 1)
    } finally {
      process.off('SIGINT', forward)
      process.off('SIGTERM', forward)
    }
    return
  }
  await runEmulators(command, root, env)
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
