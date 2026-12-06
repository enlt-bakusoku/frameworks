import { describe, expect, it } from 'vitest'
import { resolveTasksEmulatorHost } from '../src/tasks-emulator'

const hub = async () => ({ tasks: { host: '0.0.0.0', port: 9499 } })

describe('resolveTasksEmulatorHost', () => {
  it('uses the tasks emulator published by the hub', async () => {
    const host = await resolveTasksEmulatorHost({
      dev: true,
      emulatorsEnabled: true,
      hubHost: 'localhost',
      fetchHub: hub,
    })
    expect(host).toBe('127.0.0.1:9499')
  })

  it('keeps an existing host', async () => {
    const host = await resolveTasksEmulatorHost({
      dev: true,
      emulatorsEnabled: true,
      hubHost: 'localhost',
      currentHost: 'localhost:9501',
      fetchHub: async () => {
        throw new Error('hub should not be read')
      },
    })
    expect(host).toBe('localhost:9501')
  })

  it('stays unset outside development or when emulators are off', async () => {
    const fetchHub = async () => {
      throw new Error('hub should not be read')
    }
    expect(await resolveTasksEmulatorHost({
      dev: false,
      emulatorsEnabled: true,
      hubHost: 'localhost',
      fetchHub,
    })).toBeUndefined()
    expect(await resolveTasksEmulatorHost({
      dev: true,
      emulatorsEnabled: false,
      hubHost: 'localhost',
      fetchHub,
    })).toBeUndefined()
  })

  it('stays unset when the suite has no tasks emulator', async () => {
    const host = await resolveTasksEmulatorHost({
      dev: true,
      emulatorsEnabled: true,
      hubHost: 'localhost',
      fetchHub: async () => ({}),
    })
    expect(host).toBeUndefined()
  })
})
