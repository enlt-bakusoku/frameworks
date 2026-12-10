import { setTimeout as delay } from 'node:timers/promises'

// Firebase CLI handles SIGINT in JavaScript to export data and stop its emulators.
if (process.channel) {
  let lastSignalRegistration = -Infinity
  process.on('newListener', event => {
    if (event === 'SIGINT') lastSignalRegistration = performance.now()
  })
  process.on('message', async message => {
    if (message !== 'stop') return
    // Allow the CLI's debounce window to elapse after registering its signal handler.
    while (performance.now() - lastSignalRegistration < 150) {
      await delay(150 - (performance.now() - lastSignalRegistration))
    }
    if (!process.emit('SIGINT')) process.exit(0)
  })
  process.channel.unref()
}
