import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { beforeEach, expect, it, vi } from 'vitest'
import recover from '../src/layer/server/api/tasks/migrations/recovery.post'

const sdk = vi.hoisted(() => ({
  verifySessionCookie: vi.fn(),
  getProfile: vi.fn(),
  resolve: vi.fn(),
}))

vi.mock('@enlt-bakusoku/functions/enqueue-task', async (importOriginal) => ({
  ...await importOriginal<typeof import('@enlt-bakusoku/functions/enqueue-task')>(),
  resolveStalledMigrationPlan: sdk.resolve,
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

it('allows only an active administrator to send a confirmed state', async () => {
  const body = { executionId: 'stalled-rollback', applied: false, actorUid: 'spoofed' }
  await expect(recover(recoveryEvent(body))).rejects.toMatchObject({ statusCode: 401 })

  sdk.getProfile.mockResolvedValueOnce({ data: () => ({ role: 'user' }) })
  await expect(recover(recoveryEvent(body, 'user-session'))).rejects.toMatchObject({ statusCode: 403 })
  sdk.getProfile.mockResolvedValueOnce({ data: () => ({ role: 'admin', disabled: true }) })
  await expect(recover(recoveryEvent(body, 'disabled-session'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.resolve).not.toHaveBeenCalled()

  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })
  await expect(recover(recoveryEvent({ ...body, applied: 'false' }, 'admin-session'))).rejects.toMatchObject({ statusCode: 400 })
  await expect(recover(recoveryEvent(body, 'admin-session'))).resolves.toEqual({ success: true })
  expect(sdk.resolve).toHaveBeenCalledExactlyOnceWith({
    executionId: 'stalled-rollback', applied: false, actorUid: 'signed-in-operator',
  })
})
