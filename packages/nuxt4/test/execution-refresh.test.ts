import { createRenderer, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { isExecutionActive, useExecutionRefresh } from '../src/layer/app/utils/execution-refresh'

const renderer = createRenderer<object, object>({
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  insert: () => {},
  remove: () => {},
  setText: () => {},
  setElementText: () => {},
  parentNode: () => null,
  nextSibling: () => null,
  patchProp: () => {},
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('polls only while active and visible, refreshes on return, and stops after unmount', async () => {
  vi.useFakeTimers()
  const document = Object.assign(new EventTarget(), { hidden: false })
  vi.stubGlobal('document', document)
  const status = ref('accepted')
  const read = vi.fn(async (_background: boolean) => {})
  const app = renderer.createApp({
    setup() {
      useExecutionRefresh(true, () => isExecutionActive(status.value), read)
      return () => null
    },
  })
  app.mount({})
  try {
    await vi.advanceTimersByTimeAsync(3000)
    expect(read.mock.calls.map(([background]) => background)).toEqual([false, true])

    document.hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(6000)
    expect(read).toHaveBeenCalledTimes(2)

    document.hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(read).toHaveBeenCalledTimes(3)
    status.value = 'succeeded'
    await vi.advanceTimersByTimeAsync(6000)
    expect(read).toHaveBeenCalledTimes(3)
  } finally {
    app.unmount()
  }
  document.dispatchEvent(new Event('visibilitychange'))
  expect(read).toHaveBeenCalledTimes(3)
})

it('does not overlap automatic reads and discards an older result after manual refresh', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  let reload!: () => Promise<void>
  let finishBackground!: () => void
  const applied: string[] = []
  const read = vi.fn(async (background: boolean, isCurrent: () => boolean) => {
    if (background) await new Promise<void>(resolve => { finishBackground = resolve })
    if (isCurrent()) applied.push(background ? 'background' : 'manual')
  })
  const app = renderer.createApp({
    setup() {
      reload = useExecutionRefresh(true, () => true, read)
      return () => null
    },
  })
  app.mount({})
  try {
    await vi.advanceTimersByTimeAsync(9000)
    expect(read).toHaveBeenCalledTimes(2)
    await reload()
    finishBackground()
    await Promise.resolve()
    expect(applied).toEqual(['manual', 'manual'])
  } finally {
    app.unmount()
  }
})
