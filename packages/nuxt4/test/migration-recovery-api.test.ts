import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { beforeEach, expect, it, vi } from 'vitest'
import runMigration from '../src/layer/server/api/tasks/migrations/index.post'
import recover from '../src/layer/server/api/tasks/migrations/recovery.post'

const sdk = vi.hoisted(() => ({
  verifySessionCookie: vi.fn(),
  getProfile: vi.fn(),
  resolve: vi.fn(),
  enqueue: vi.fn(),
}))

vi.mock('#bakusoku/tasks-catalog', () => ({ tasksCatalog: () => ({ migrations: [] }) }))
vi.mock('@enlt-bakusoku/functions/enqueue-task', async (importOriginal) => ({
  ...await importOriginal<typeof import('@enlt-bakusoku/functions/enqueue-task')>(),
  resolveStalledMigrationPlan: sdk.resolve,
  enqueueMigration: sdk.enqueue,
}))

vi.mock('../src/layer/server/utils/firebase-admin', () => ({
  getAdminAuth: () => sdk,
  getAdminFirestore: () => ({
    collection: () => ({ doc: () => ({ get: sdk.getProfile }) }),
  }),
}))

function recoveryEvent(body: object, cookie?: string) {
  const request = new IncomingMessage(new Socket())
  request.method = 'POST'
  request.url = '/api/tasks/migrations/recovery'
  request.headers = { 'content-type': 'application/json', ...(cookie ? { cookie: `__session=${cookie}` } : {}) }
  Object.assign(request, { body: JSON.stringify(body) })
  return createEvent(request, new ServerResponse(request))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { tasksEnabled: true } }))
  sdk.verifySessionCookie.mockResolvedValue({ uid: 'signed-in-operator' })
})

it('allows only an active administrator with migration permission to recover a plan', async () => {
  const body = { executionId: 'stalled-rollback', applied: false, actorUid: 'spoofed' }
  await expect(recover(recoveryEvent(body))).rejects.toMatchObject({ statusCode: 401 })

  sdk.getProfile.mockResolvedValueOnce({ data: () => ({ role: 'user', canRunMigrations: true }) })
  await expect(recover(recoveryEvent(body, 'user-session'))).rejects.toMatchObject({ statusCode: 403 })
  sdk.getProfile.mockResolvedValueOnce({ data: () => ({ role: 'admin', disabled: true, canRunMigrations: true }) })
  await expect(recover(recoveryEvent(body, 'disabled-session'))).rejects.toMatchObject({ statusCode: 403 })
  sdk.getProfile.mockResolvedValueOnce({ data: () => ({ role: 'admin' }) })
  await expect(recover(recoveryEvent(body, 'admin-session'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.resolve).not.toHaveBeenCalled()

  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin', canRunMigrations: true }) })
  await expect(recover(recoveryEvent({ ...body, applied: 'false' }, 'admin-session'))).rejects.toMatchObject({ statusCode: 400 })
  await expect(recover(recoveryEvent(body, 'admin-session'))).resolves.toEqual({ success: true })
  expect(sdk.resolve).toHaveBeenCalledExactlyOnceWith({
    executionId: 'stalled-rollback', applied: false, actorUid: 'signed-in-operator',
  })
})

it.each(['up', 'down'])('requires migration permission to enqueue a %s operation', async (direction) => {
  const body = { executionId: 'next', targetId: '001', direction }

  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin', canRunMigrations: 'true' }) })
  await expect(runMigration(recoveryEvent(body, 'admin-session'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.enqueue).not.toHaveBeenCalled()

  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin', canRunMigrations: true }) })
  sdk.enqueue.mockResolvedValue({ executionId: 'next' })
  await expect(runMigration(recoveryEvent(body, 'admin-session'))).resolves.toEqual({
    success: true,
    data: { executionId: 'next' },
  })
  expect(sdk.enqueue).toHaveBeenCalledExactlyOnceWith({
    ...body, catalog: [], actorUid: 'signed-in-operator',
  })
})
