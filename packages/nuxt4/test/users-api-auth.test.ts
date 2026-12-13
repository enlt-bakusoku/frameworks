import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { FieldValue } from 'firebase-admin/firestore'
import { createEvent } from 'h3'
import { beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  createUserSchema,
  updateUserSchema,
} from '../src/runtime/shared/schemas/user'
import createUser from '../src/layer/server/api/users/index.post'
import updateUser from '../src/layer/server/api/users/[id].put'
import deleteUser from '../src/layer/server/api/users/[id].delete'

const sdk = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  getProfile: vi.fn(),
  getTargetProfile: vi.fn(),
  getUser: vi.fn(),
  getUserByEmail: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
  findProfilesByEmail: vi.fn(),
  setProfile: vi.fn(),
  updateProfile: vi.fn(),
  deleteProfile: vi.fn(),
  queryProfiles: vi.fn(),
  revokeRefreshTokens: vi.fn(),
}))

vi.mock('#bakusoku/user-schemas', () => ({
  createUserSchema: createUserSchema.extend({ canRunMigrations: z.boolean().optional() }),
  updateUserSchema: updateUserSchema.extend({ canRunMigrations: z.boolean().optional() }),
}))
vi.mock('../src/layer/server/utils/firebase-admin', () => ({
  getAdminAuth: () => sdk,
  getAdminFirestore: () => ({
    collection: () => ({
      doc: (uid: string) => ({
        get: () => uid === 'caller' ? sdk.getProfile(uid) : sdk.getTargetProfile(uid),
        create: (data: unknown) => sdk.setProfile(uid, data),
        update: (data: unknown) => sdk.updateProfile(uid, data),
        delete: () => sdk.deleteProfile(uid),
      }),
      where: (field: string, _op: string, value: unknown) => ({
        limit: () => ({ get: () => sdk.findProfilesByEmail(value) }),
        get: () => sdk.queryProfiles(field, value),
      }),
    }),
    runTransaction: async (callback: (tx: {
      get: (ref: { get: () => unknown }) => unknown
      update: (ref: { update: (data: unknown) => unknown }, data: unknown) => void
      delete: (ref: { delete: () => unknown }) => void
    }) => Promise<void>) => {
      const writes: Array<() => unknown> = []
      await callback({
        get: ref => ref.get(),
        update: (ref, data) => { writes.push(() => ref.update(data)) },
        delete: (ref) => { writes.push(() => ref.delete()) },
      })
      for (const write of writes) await write()
    },
  }),
}))
vi.mock('../src/layer/server/utils/logger', () => ({
  useBakusokuServerLogger: () => ({ info: vi.fn(), error: vi.fn() }),
}))

const registration = { email: 'new-user@example.test', displayName: 'New user', password: 'test-password' }
const profiles = new Map<string, Record<string, unknown>>()
const authUsers = new Map<string, Record<string, unknown>>()
const userNotFound = Object.assign(new Error('No Auth user'), { code: 'auth/user-not-found' })

function eventFor(method: string, body?: object, token?: string) {
  const request = new IncomingMessage(new Socket())
  request.method = method
  request.url = '/api/users'
  if (token) request.headers.authorization = `Bearer ${token}`
  if (body) Object.assign(request, { body: JSON.stringify(body) }, {
    headers: { ...request.headers, 'content-type': 'application/json' },
  })

  const event = createEvent(request, new ServerResponse(request))
  event.context.params = { id: 'target-user' }
  return event
}

beforeEach(() => {
  vi.resetAllMocks()
  profiles.clear()
  authUsers.clear()
  profiles.set('target-user', { role: 'admin', disabled: false })
  profiles.set('keeper-admin', { role: 'admin', disabled: false })
  authUsers.set('target-user', { disabled: false })
  sdk.verifyIdToken.mockResolvedValue({ uid: 'caller' })
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'user' }) })
  sdk.getTargetProfile.mockImplementation(async (uid: string) => {
    const data = profiles.get(uid)
    return { exists: !!data, get: (key: string) => data?.[key] }
  })
  sdk.getUser.mockImplementation(async (uid: string) => {
    const user = authUsers.get(uid)
    if (!user) throw userNotFound
    return user
  })
  sdk.getUserByEmail.mockImplementation(async (email: string) => {
    for (const [uid, user] of authUsers) {
      if (user.email === email) return { uid, ...user }
    }
    throw userNotFound
  })
  sdk.queryProfiles.mockImplementation(async (field: string, value: unknown) => {
    const docs = [...profiles.entries()]
      .filter(([, data]) => data[field] === value)
      .map(([id, data]) => ({ id, get: (key: string) => data[key] }))
    return { empty: docs.length === 0, size: docs.length, docs }
  })
  sdk.revokeRefreshTokens.mockImplementation(async (uid: string) => {
    if (!authUsers.has(uid)) throw userNotFound
  })
  sdk.findProfilesByEmail.mockImplementation(async (email: string) => {
    const docs = [...profiles.entries()]
      .filter(([, data]) => data.email === email)
      .map(([id]) => ({ id }))
    return { empty: docs.length === 0, size: docs.length, docs }
  })
  sdk.createUser.mockImplementation(async (user: { uid: string }) => {
    const record = { disabled: false, emailVerified: false, providerData: [{ providerId: 'password' }], ...user }
    authUsers.set(user.uid, record)
    return record
  })
  sdk.updateUser.mockImplementation(async (uid: string, data: Record<string, unknown>) => {
    authUsers.set(uid, { ...await sdk.getUser(uid), ...data })
  })
  sdk.deleteUser.mockImplementation(async (uid: string) => {
    if (!authUsers.delete(uid)) throw userNotFound
  })
  sdk.setProfile.mockImplementation(async (uid: string, profile: Record<string, unknown>) => {
    if (profiles.has(uid)) throw Object.assign(new Error('Document already exists'), { code: 'already-exists' })
    profiles.set(uid, profile)
  })
  sdk.updateProfile.mockImplementation(async (uid: string, patch: Record<string, unknown>) => {
    const updated = { ...profiles.get(uid), ...patch }
    for (const key of Object.keys(patch)) {
      if (FieldValue.delete().isEqual(patch[key] as FieldValue)) delete updated[key]
    }
    profiles.set(uid, updated)
  })
  sdk.deleteProfile.mockImplementation(async (uid: string) => { profiles.delete(uid) })
})

it('allows public registration with the user role', async () => {
  const { uid } = await createUser(eventFor('POST', registration))
  expect(authUsers.has(uid)).toBe(true)
  expect(sdk.verifyIdToken).not.toHaveBeenCalled()
  expect(sdk.createUser).toHaveBeenCalledWith(expect.objectContaining({ emailVerified: false }))
  expect(sdk.setProfile).toHaveBeenCalledWith(uid, expect.objectContaining({ role: 'user' }))
})

it('rejects a signed-in non-administrator before creating a public account', async () => {
  await expect(createUser(eventFor('POST', registration, 'user-token'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(sdk.setProfile).not.toHaveBeenCalled()
})

it('rejects privileged creation by guests and regular users before writing', async () => {
  const body = { ...registration, role: 'admin' }
  await expect(createUser(eventFor('POST', body))).rejects.toMatchObject({ statusCode: 401 })
  await expect(createUser(eventFor('POST', body, 'user-token'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(sdk.setProfile).not.toHaveBeenCalled()
})

it('rejects updates and deletions by unauthenticated and non-admin callers', async () => {
  await expect(updateUser(eventFor('PUT', { role: 'admin' }))).rejects.toMatchObject({ statusCode: 401 })
  await expect(deleteUser(eventFor('DELETE'))).rejects.toMatchObject({ statusCode: 401 })
  await expect(updateUser(eventFor('PUT', { role: 'admin' }, 'user-token'))).rejects.toMatchObject({ statusCode: 403 })
  await expect(deleteUser(eventFor('DELETE', undefined, 'user-token'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.updateUser).not.toHaveBeenCalled()
  expect(sdk.updateProfile).not.toHaveBeenCalled()
  expect(sdk.deleteUser).not.toHaveBeenCalled()
  expect(sdk.deleteProfile).not.toHaveBeenCalled()
})

it('rejects revoked credentials and disabled administrators', async () => {
  sdk.verifyIdToken.mockRejectedValueOnce(new Error('revoked'))
  await expect(deleteUser(eventFor('DELETE', undefined, 'revoked-token'))).rejects.toMatchObject({ statusCode: 401 })
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin', disabled: true }) })
  await expect(deleteUser(eventFor('DELETE', undefined, 'disabled-token'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.deleteUser).not.toHaveBeenCalled()
  expect(sdk.deleteProfile).not.toHaveBeenCalled()
})

it('prevents ordinary administrators from changing the credentials or deleting a migration administrator', async () => {
  profiles.set('target-user', { role: 'admin', canRunMigrations: true })
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })

  for (const body of [{ password: 'replacement-password' }, { email: 'changed@example.test' }]) {
    await expect(updateUser(eventFor('PUT', body, 'admin-token'))).rejects.toMatchObject({ statusCode: 403 })
  }
  await expect(deleteUser(eventFor('DELETE', undefined, 'admin-token'))).rejects.toMatchObject({ statusCode: 403 })
  expect(sdk.updateUser).not.toHaveBeenCalled()
  expect(sdk.updateProfile).not.toHaveBeenCalled()
  expect(sdk.deleteUser).not.toHaveBeenCalled()
})

it('does not grant migration permission through custom registration or update schemas', async () => {
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })
  const { uid } = await createUser(eventFor('POST', {
    ...registration, role: 'admin', canRunMigrations: true,
  }, 'admin-token'))
  await updateUser(eventFor('PUT', { canRunMigrations: true }, 'admin-token'))
  expect(profiles.get(uid)).not.toHaveProperty('canRunMigrations')
  expect(profiles.get('target-user')).not.toHaveProperty('canRunMigrations')
})

it('lets a verified administrator create, update and delete users', async () => {
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })

  const { uid } = await createUser(eventFor('POST', { ...registration, role: 'admin' }, 'admin-token'))
  await expect(updateUser(eventFor('PUT', { disabled: true }, 'admin-token')))
    .resolves.toEqual({ success: true })
  await expect(deleteUser(eventFor('DELETE', undefined, 'admin-token'))).resolves.toEqual({ success: true })

  expect(sdk.verifyIdToken).toHaveBeenCalledWith('admin-token', true)
  expect(sdk.getProfile).toHaveBeenCalledWith('caller')
  expect(sdk.createUser).toHaveBeenCalledWith(expect.objectContaining({ emailVerified: true }))
  expect(sdk.setProfile).toHaveBeenCalledWith(uid, expect.objectContaining({ role: 'admin' }))
  expect(sdk.updateUser).toHaveBeenCalledWith('target-user', { disabled: true })
  expect(sdk.updateProfile).toHaveBeenCalledWith('target-user', expect.objectContaining({ disabled: true }))
  expect(sdk.deleteUser).toHaveBeenCalledWith('target-user')
  expect(sdk.deleteProfile).toHaveBeenCalledWith('target-user')
})

it('removes only the new Auth user when the registration profile cannot be saved', async () => {
  sdk.setProfile.mockRejectedValueOnce(new Error('Firestore write failed'))
  sdk.getTargetProfile.mockRejectedValueOnce(new Error('Firestore read failed'))
  sdk.deleteProfile.mockRejectedValueOnce(new Error('Firestore is offline'))
  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({ statusCode: 503 })

  const [{ uid }] = sdk.createUser.mock.calls[0]!
  expect(sdk.deleteUser).toHaveBeenCalledExactlyOnceWith(uid)
  expect(authUsers.has(uid)).toBe(false)
  expect(authUsers.has('target-user')).toBe(true)
  await expect(createUser(eventFor('POST', registration))).resolves.toHaveProperty('uid')
})

it('resumes registration when an Auth account was left without a profile', async () => {
  sdk.setProfile.mockRejectedValueOnce(new Error('Firestore write failed'))
  sdk.getTargetProfile.mockResolvedValueOnce({ exists: false, get: () => undefined })
  sdk.deleteUser.mockRejectedValueOnce(new Error('Auth delete failed'))
  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({ statusCode: 503 })

  const [{ uid }] = sdk.createUser.mock.calls[0]!
  expect(authUsers.has(uid)).toBe(true)
  expect(profiles.has(uid)).toBe(false)

  await expect(createUser(eventFor('POST', { ...registration, displayName: 'Retried' }))).resolves.toEqual({ uid })
  expect(sdk.createUser).toHaveBeenCalledOnce()
  expect(sdk.updateUser).toHaveBeenCalledWith(uid, {
    email: registration.email,
    password: registration.password,
    displayName: 'Retried',
  })
  expect(profiles.get(uid)).toMatchObject({ uid, email: registration.email, displayName: 'Retried', role: 'user' })
  expect(profiles.get(uid)).not.toHaveProperty('password')
  expect(authUsers.get(uid)).toMatchObject({ displayName: 'Retried', password: registration.password })
})

it('does not take over an email that already has both Auth and a profile', async () => {
  authUsers.set('real-user', {
    uid: 'real-user',
    email: registration.email,
    disabled: false,
    emailVerified: true,
    providerData: [{ providerId: 'password' }],
    displayName: 'Real',
  })
  profiles.set('real-user', { uid: 'real-user', email: registration.email, role: 'user', displayName: 'Real' })

  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({
    statusCode: 400,
    message: 'このメールアドレスは既に使用されています。',
  })
  expect(sdk.updateUser).not.toHaveBeenCalled()
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(sdk.setProfile).not.toHaveBeenCalled()
  expect(authUsers.get('real-user')?.displayName).toBe('Real')
})

it('does not adopt a disabled account or a non-password account that has no profile', async () => {
  authUsers.set('disabled-user', {
    uid: 'disabled-user',
    email: registration.email,
    disabled: true,
    providerData: [{ providerId: 'password' }],
  })
  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({ statusCode: 400 })
  authUsers.delete('disabled-user')

  authUsers.set('google-user', {
    uid: 'google-user',
    email: registration.email,
    disabled: false,
    providerData: [{ providerId: 'google.com' }],
  })
  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({ statusCode: 400 })
  expect(sdk.updateUser).not.toHaveBeenCalled()
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(profiles.has('disabled-user')).toBe(false)
  expect(profiles.has('google-user')).toBe(false)
})

it('recreates Auth for a profile that was left without an account', async () => {
  profiles.set('profile-only', {
    uid: 'profile-only',
    email: registration.email,
    role: 'user',
    displayName: 'Old',
  })

  await expect(createUser(eventFor('POST', { ...registration, displayName: 'Retried' }))).resolves.toEqual({ uid: 'profile-only' })
  expect(sdk.createUser).toHaveBeenCalledWith(expect.objectContaining({
    uid: 'profile-only',
    email: registration.email,
    displayName: 'Retried',
  }))
  expect(authUsers.has('profile-only')).toBe(true)
  expect(profiles.get('profile-only')).toMatchObject({ displayName: 'Retried', role: 'user' })
  expect(profiles.get('profile-only')).not.toHaveProperty('password')
  expect(sdk.deleteUser).not.toHaveBeenCalled()
})

it('keeps a profile whose Auth account still exists under a different email', async () => {
  authUsers.set('moved-user', {
    uid: 'moved-user',
    email: 'other@example.test',
    disabled: false,
    providerData: [{ providerId: 'password' }],
  })
  profiles.set('moved-user', { uid: 'moved-user', email: registration.email, role: 'user', displayName: 'Moved' })

  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({ statusCode: 400 })
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(sdk.updateProfile).not.toHaveBeenCalled()
  expect(sdk.deleteProfile).not.toHaveBeenCalled()
  expect(profiles.get('moved-user')?.displayName).toBe('Moved')
})

it('does not let public registration adopt a profile with a different role', async () => {
  profiles.set('admin-only', { uid: 'admin-only', email: registration.email, role: 'admin', displayName: 'Admin' })

  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({ statusCode: 400 })
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(profiles.get('admin-only')?.role).toBe('admin')
})

it('removes a deletion leftover and then registers the email again', async () => {
  profiles.set('pending-user', { email: registration.email, deletionPending: true, disabled: true })

  const { uid } = await createUser(eventFor('POST', registration))
  expect(uid).not.toBe('pending-user')
  expect(profiles.has('pending-user')).toBe(false)
  expect(authUsers.has(uid)).toBe(true)
  expect(profiles.get(uid)).toMatchObject({ email: registration.email, role: 'user' })
})

it('rejects registration while deletion is still waiting on Auth', async () => {
  authUsers.set('pending-user', {
    uid: 'pending-user',
    email: registration.email,
    disabled: true,
    providerData: [{ providerId: 'password' }],
  })
  profiles.set('pending-user', { email: registration.email, deletionPending: true, disabled: true })

  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({
    statusCode: 409,
    message: 'このユーザーは削除待ちです。',
  })
  expect(sdk.deleteUser).not.toHaveBeenCalled()
  expect(sdk.deleteProfile).not.toHaveBeenCalled()
  expect(profiles.has('pending-user')).toBe(true)
})

it('keeps a completed registration when an Auth or Firestore response is lost', async () => {
  sdk.createUser.mockImplementationOnce(async (user: { uid: string }) => {
    authUsers.set(user.uid, user)
    throw new Error('Auth response was lost')
  })
  sdk.setProfile.mockImplementationOnce(async (uid: string, profile: Record<string, unknown>) => {
    profiles.set(uid, profile)
    throw new Error('Firestore response was lost')
  })
  const { uid } = await createUser(eventFor('POST', registration))

  expect(profiles.get(uid)).toMatchObject({ uid, email: registration.email, role: 'user' })
  expect(profiles.get(uid)).not.toHaveProperty('password')
  expect(authUsers.has(uid)).toBe(true)
  expect(sdk.deleteUser).not.toHaveBeenCalled()
})

it('retries profile updates and uses the current Auth state following concurrent changes', async () => {
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })
  sdk.updateProfile.mockRejectedValueOnce(new Error('Firestore write failed'))
  const body = { disabled: true }
  await expect(updateUser(eventFor('PUT', body, 'admin-token'))).rejects.toMatchObject({ statusCode: 503 })
  expect(authUsers.get('target-user')?.disabled).toBe(false)
  expect(profiles.get('target-user')?.disabled).toBe(false)
  expect(sdk.revokeRefreshTokens).not.toHaveBeenCalled()

  await expect(updateUser(eventFor('PUT', body, 'admin-token'))).resolves.toEqual({ success: true })
  expect(profiles.get('target-user')?.disabled).toBe(true)

  sdk.updateUser.mockImplementationOnce(async () => {
    // 別の更新が Auth 側で先に完了している場合、送信値で上書きしない。
    authUsers.set('target-user', { disabled: false })
  })
  await updateUser(eventFor('PUT', body, 'admin-token'))
  expect(profiles.get('target-user')?.disabled).toBe(false)
})

it('keeps a retryable entry and removes its privileges until both sides of deletion complete', async () => {
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })
  sdk.deleteUser.mockRejectedValueOnce(new Error('Auth deletion failed'))
  sdk.deleteProfile.mockRejectedValueOnce(new Error('Firestore deletion failed'))
  const remove = () => deleteUser(eventFor('DELETE', undefined, 'admin-token'))
  await expect(remove()).rejects.toMatchObject({ statusCode: 503 })
  expect(profiles.get('target-user')).toMatchObject({ deletionPending: true, disabled: true })
  expect(profiles.get('target-user')).not.toHaveProperty('role')
  expect(authUsers.has('target-user')).toBe(true)
  await expect(updateUser(eventFor('PUT', { disabled: false }, 'admin-token'))).rejects.toMatchObject({ statusCode: 409 })
  expect(sdk.updateUser).not.toHaveBeenCalled()

  await expect(remove()).rejects.toMatchObject({ statusCode: 503 })
  expect(authUsers.has('target-user')).toBe(false)
  expect(profiles.get('target-user')?.deletionPending).toBe(true)
  await expect(remove()).resolves.toEqual({ success: true })
  expect(profiles.has('target-user')).toBe(false)
  await expect(remove()).resolves.toEqual({ success: true })
})

it('replaces an unverified password account when the same email registers again', async () => {
  authUsers.set('squatter', {
    uid: 'squatter',
    email: registration.email,
    disabled: false,
    emailVerified: false,
    providerData: [{ providerId: 'password' }],
    displayName: 'Squatter',
    password: 'attacker-password',
  })
  profiles.set('squatter', { uid: 'squatter', email: registration.email, role: 'user', displayName: 'Squatter' })

  await expect(createUser(eventFor('POST', { ...registration, displayName: 'Owner' }))).resolves.toEqual({ uid: 'squatter' })
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(authUsers.get('squatter')).toMatchObject({
    password: registration.password,
    displayName: 'Owner',
    emailVerified: false,
  })
  expect(profiles.get('squatter')).toMatchObject({ displayName: 'Owner', role: 'user' })
})

it('does not change the password of a verified account that has no profile', async () => {
  authUsers.set('verified-user', {
    uid: 'verified-user',
    email: registration.email,
    disabled: false,
    emailVerified: true,
    providerData: [{ providerId: 'password' }],
    password: 'original-password',
  })

  await expect(createUser(eventFor('POST', registration))).rejects.toMatchObject({
    statusCode: 409,
    message: 'このメールアドレスは確認済みです。ログインしてください。',
  })
  expect(authUsers.get('verified-user')?.password).toBe('original-password')
  expect(sdk.updateUser).not.toHaveBeenCalled()
  expect(sdk.createUser).not.toHaveBeenCalled()
  expect(sdk.setProfile).not.toHaveBeenCalled()
})

it('does not disable, demote or delete the last active administrator', async () => {
  sdk.getProfile.mockResolvedValue({ data: () => ({ role: 'admin' }) })
  profiles.delete('keeper-admin')

  const lastAdmin = { statusCode: 409, message: '最後の管理者は無効化、権限変更、削除ができません。' }
  await expect(updateUser(eventFor('PUT', { disabled: true }, 'admin-token'))).rejects.toMatchObject(lastAdmin)
  await expect(updateUser(eventFor('PUT', { role: 'user' }, 'admin-token'))).rejects.toMatchObject(lastAdmin)
  await expect(deleteUser(eventFor('DELETE', undefined, 'admin-token'))).rejects.toMatchObject(lastAdmin)
  expect(sdk.updateUser).not.toHaveBeenCalled()
  expect(sdk.deleteUser).not.toHaveBeenCalled()
  expect(profiles.get('target-user')?.role).toBe('admin')

  profiles.set('target-user', { role: 'user', disabled: false })
  await expect(updateUser(eventFor('PUT', { disabled: true }, 'admin-token'))).resolves.toEqual({ success: true })
  expect(authUsers.get('target-user')?.disabled).toBe(true)
})
