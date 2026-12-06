import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'

/** Nuxt CLI のプロセス内で出力し、TUI のログ履歴に取り込めるようにする。 */
export function receiveDevLogs(path: string): () => void {
  const socket = createConnection(path)
  socket.unref()
  const lines = createInterface({ input: socket })
  socket.on('error', () => socket.destroy())
  lines.on('line', (line) => {
    let entry: { message?: unknown, stderr?: boolean }
    try {
      entry = JSON.parse(line)
    } catch {
      return
    }
    if (typeof entry?.message !== 'string') return
    if (entry.stderr) console.error(entry.message)
    else console.log(entry.message)
  })
  return () => {
    lines.close()
    socket.destroy()
  }
}
