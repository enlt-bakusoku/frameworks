export interface EmulatorEndpoint {
  host?: string
  port?: number
}

export interface TasksEmulatorInput {
  dev: boolean
  emulatorsEnabled: boolean
  hubHost: string
  currentHost?: string
  fetchHub: (url: string) => Promise<{ tasks?: EmulatorEndpoint } | null>
}

/**
 * VueFire は auth / firestore などの環境変数を作るが、Cloud Tasks は対象外。
 * 開発中でエミュレータが有効なとき、ハブの tasks から Admin SDK 向けの宛先を決める。
 * 既に CLOUD_TASKS_EMULATOR_HOST がある場合はその値を使う。
 */
export async function resolveTasksEmulatorHost(input: TasksEmulatorInput): Promise<string | undefined> {
  if (input.currentHost) {
    return input.currentHost
  }
  if (!input.dev || !input.emulatorsEnabled) {
    return undefined
  }
  const body = await input.fetchHub(`http://${input.hubHost}:4400/emulators`)
  const port = body?.tasks?.port
  if (!port) {
    return undefined
  }
  const host = body?.tasks?.host
  const reachable = !host || host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
  return `${reachable}:${port}`
}

/** 開発時の Cloud Tasks の接続先をエミュレーターに設定する。 */
export async function enableTasksEmulator(options: {
  dev: boolean
  emulatorsEnabled: boolean
  hubHost: string
}): Promise<void> {
  const host = await resolveTasksEmulatorHost({
    ...options,
    currentHost: process.env.CLOUD_TASKS_EMULATOR_HOST,
    fetchHub: fetchEmulatorHub,
  })
  if (!host || process.env.CLOUD_TASKS_EMULATOR_HOST) {
    return
  }
  process.env.CLOUD_TASKS_EMULATOR_HOST = host
  console.info(`[@enlt-bakusoku/nuxt4] Enabling tasks emulator at ${host}`)
}

/** Emulator Hub に起動中のエミュレーター情報を問い合わせる。 */
async function fetchEmulatorHub(url: string): Promise<{ tasks?: EmulatorEndpoint } | null> {
  try {
    const response = await fetch(url)
    if (!response.ok) {
      return null
    }
    return await response.json() as { tasks?: EmulatorEndpoint }
  }
  catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code
    if (code !== 'ECONNREFUSED') {
      console.error('[@enlt-bakusoku/nuxt4] Error fetching emulators', error)
    }
    return null
  }
}
