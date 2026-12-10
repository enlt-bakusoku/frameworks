import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

const HISTORY_LIMIT = 200
const CONNECTION_TIMEOUT_MS = 10_000

/** 子プロセスの出力を Nuxt へ渡し、接続できない場合は端末への出力に戻す。 */
export async function openDevLogRelay(writeToTerminal) {
  const directory = process.platform === 'win32' ? undefined : await mkdtemp('/tmp/bakusoku-logs-')
  const path = directory ? join(directory, 'logs.sock') : '\\\\.\\pipe\\bakusoku-logs-' + randomUUID()
  const queued = []
  let connection
  let forwarding = false
  let fallback

  /** まだ端末に出していないログを、リレーを使わずに表示する。 */
  function flushToTerminal() {
    forwarding = false
    for (const item of queued) {
      if (!item.printed) {
        writeToTerminal(item.label, item.line, item.stderr)
        item.printed = true
      }
    }
  }

  /** Nuxt の起動中や再起動中に出たログを、接続が来るまで一時保管する。 */
  function waitForNuxt() {
    clearTimeout(fallback)
    forwarding = true
    fallback = setTimeout(flushToTerminal, CONNECTION_TIMEOUT_MS)
    fallback.unref()
  }

  /** 端末操作用の制御文字を除き、ログを1行ずつ Nuxt に渡す。 */
  function forward(socket, { label, line, stderr }) {
    const text = stripVTControlCharacters(line).replace(/\p{Cc}/gu, char => char === '\t' ? char : '')
    if (text.trim()) socket.write(JSON.stringify({ message: `[${label}] ${text}`, stderr }) + '\n')
  }

  const server = createServer((socket) => {
    connection?.destroy()
    connection = socket
    clearTimeout(fallback)
    forwarding = true
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      if (connection !== socket) return
      connection = undefined
      waitForNuxt()
    })
    for (const item of queued.splice(0)) forward(socket, item)
  })

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(path, () => {
        server.off('error', reject)
        resolve()
      })
    })
  } catch (error) {
    if (directory) await rm(directory, { recursive: true, force: true })
    throw error
  }

  return {
    path,
    waitForNuxt,
    /** 起動前のログも保持し、Nuxt 接続後は端末への二重出力を避ける。 */
    report(label, line, stderr) {
      const item = { label, line, stderr, printed: !forwarding }
      if (connection?.writable && connection.writableLength < 256 * 1024) {
        forward(connection, item)
        return
      }
      if (connection?.writable) connection.destroy()
      if (item.printed) writeToTerminal(label, line, stderr)
      queued.push(item)
      if (queued.length > HISTORY_LIMIT) queued.shift()
    },
    /** 保留中のログを表示し、今回の起動専用のソケットを片付ける。 */
    async close() {
      clearTimeout(fallback)
      const socket = connection
      connection = undefined
      socket?.destroy()
      await new Promise(resolve => server.close(resolve))
      flushToTerminal()
      if (directory) await rm(directory, { recursive: true, force: true })
    },
  }
}
