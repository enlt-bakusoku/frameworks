/**
 * bakusoku UI Layer
 *
 * app/（components / layouts / stores / plugins / middleware）と
 * server/、VueFire（+ Pinia / Nuxt UI）のデフォルト設定を提供する。
 * #bakusoku/user-schemas は Module 側。
 *
 * 消費側:
 * ```ts
 * export default defineNuxtConfig({
 *   extends: ['@enlt-bakusoku/nuxt4/layer'],
 *   modules: ['@enlt-bakusoku/nuxt4'],
 * })
 * ```
 */
// @ts-nocheck
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { prepareBuildCredentials } from './build-credentials.mjs'

const root = dirname(fileURLToPath(import.meta.url))

/** 環境変数からタスク機能を有効にするか判定する。 */
function resolveTasksEnabled() {
  const flag = process.env.NUXT_PUBLIC_TASKS_ENABLED ?? process.env.NUXT_PUBLIC_FUNCTIONS_ENABLED
  if (flag === 'false') return false
  if (flag === 'true') return true
  return existsSync(join(process.cwd(), 'functions', 'package.json'))
}

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',

  hooks: {
    'modules:before': prepareBuildCredentials,
  },

  modules: [
    '@nuxt/ui',
    'nuxt-vuefire',
    '@pinia/nuxt',
  ],

  // Layer の app/stores を各 layer.app 基準でスキャンする。
  // 未指定時は消費側 srcDir の絶対パスになり、Layer 側 stores が拾われない。
  pinia: {
    storesDirs: ['stores'],
  },

  components: [
    {
      path: join(root, 'app/components'),
      prefix: 'Bksk',
      pathPrefix: false,
    },
  ],

  nitro: {
    commonJS: {
      // Node.js 24 の名前空間には module.exports も含まれるため、
      // Firebase Admin が使う jsonwebtoken は default から verify を取得する。
      requireReturnsDefault: (id: string) => id === 'jsonwebtoken' ? 'preferred' : 'auto',
    },
  },

  vuefire: {
    auth: {
      enabled: true,
      sessionCookie: true,
    },
    config: {
      apiKey: process.env.NUXT_PUBLIC_FIREBASE_API_KEY || 'demo-api-key',
      authDomain: process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'demo-no-project.firebaseapp.com',
      projectId: process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || 'demo-no-project',
      storageBucket: process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'demo-no-project.firebasestorage.app',
      appId: process.env.NUXT_PUBLIC_FIREBASE_APP_ID || 'demo-app-id',
      measurementId: process.env.NUXT_PUBLIC_FIREBASE_MEASUREMENT_ID || 'demo-measurement-id',
    },
    emulators: {
      enabled: process.env.NODE_ENV === 'development',
      host: 'localhost',
      auth: { options: { disableWarnings: true } },
    },
  },

  runtimeConfig: {
    logLevel: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
    public: {
      logLevel: process.env.NUXT_PUBLIC_LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'warn' : 'debug'),
      tasksEnabled: resolveTasksEnabled(),
    },
  },
})
