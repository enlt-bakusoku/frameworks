import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createResolver,
  defineNuxtModule,
} from '@nuxt/kit'
import type { Nuxt } from '@nuxt/schema'
import { receiveDevLogs } from './dev-logs'
import { enableTasksEmulator } from './tasks-emulator'

// リゾルバー（module.mjs 基準 → dist/）
const resolver = createResolver(import.meta.url)

// ビルダー型が無いとき hook の引数は NitroConfigFallback になり、alias を持たない。
// Nitro 自体は alias を受け付ける。
declare module '@nuxt/schema' {
  interface NitroConfigFallback {
    alias?: Record<string, string>
  }
}

interface BakusokuDevtoolsTab {
  name: string
  title: string
  icon?: string
  view?: {
    type: 'iframe'
    src: string
  }
}

interface BakusokuDevtoolsContext {
  docks: {
    register: (entry: {
      id: string
      title: string
      icon?: string
      type: 'iframe'
      url: string
      groupId?: string
      category?: 'modules'
    }) => void
  }
}

/**
 * bakusoku のオプション
 */
export interface BakusokuModuleOptions {
  firebase?: Record<string, string>
  /** 利用側の shared/schemas/user へのパス（rootDir 相対）。未指定時はフレームワーク標準スタブ。 */
  userSchemas?: string
}

/**
 * bakusoku のモジュール定義
 *
 * UI / VueFire / stores / plugins / middleware / server は Layer。
 * 本モジュールはユーザースキーマとタスクカタログのエイリアスを設定する。
 */
export default defineNuxtModule<BakusokuModuleOptions>({
  meta: {
    name: '@enlt-bakusoku/nuxt4',
    configKey: 'bakusoku',
  },
  defaults: {},
  /** Nuxt レイヤーと機能オプションを読み込み、必要な設定とフックを登録する。 */
  async setup(options, nuxt) {
    if (nuxt.options.nitro.preset === 'firebase') {
      // Keep Vue's server-renderer in the Firebase artifact instead of tracing a pnpm-relative entry.
      nuxt.options.experimental.externalVue = false
    }
    const logSocket = process.env.BAKUSOKU_DEV_LOG_SOCKET
    if (nuxt.options.dev && logSocket) {
      nuxt.hook('close', receiveDevLogs(logSocket))
    }
    registerDevtoolsTab(nuxt)
    warnIfUiLayerMissing(nuxt)
    const emulators = readVuefireEmulators(nuxt)
    await enableTasksEmulator({
      dev: nuxt.options.dev,
      emulatorsEnabled: emulators.enabled,
      hubHost: emulators.host,
    })

    const baseUserSchemasPath = resolver.resolve('./runtime/shared/schemas/user')
    const userSchemasPath = options.userSchemas
      ? createResolver(nuxt.options.rootDir).resolve(options.userSchemas)
      : baseUserSchemasPath
    applyUserSchemasAlias(nuxt, userSchemasPath, baseUserSchemasPath)
    applyTasksCatalogAlias(nuxt, resolveTasksCatalog(nuxt.options.rootDir))
    nuxt.hook('nitro:init', (nitro) => {
      if (nitro.options.preset === 'firebase') {
        nitro.hooks.hook('compiled', () => {
          execFileSync(process.execPath, [
            resolver.resolve('../scripts/prepare-firebase-artifact.mjs'),
            nitro.options.output.serverDir,
          ], { cwd: nuxt.options.rootDir, stdio: 'inherit' })
        })
      }
    })
  },
})

/**
 * VueFire のエミュレータ設定を読む。
 */
function readVuefireEmulators(nuxt: Nuxt): { enabled: boolean, host: string } {
  const vuefire = (nuxt.options as {
    vuefire?: { emulators?: boolean | { enabled?: boolean, host?: string } }
  }).vuefire
  const emulators = vuefire?.emulators
  if (emulators === false) {
    return { enabled: false, host: '127.0.0.1' }
  }
  if (typeof emulators !== 'object' || emulators === null) {
    return { enabled: nuxt.options.dev, host: '127.0.0.1' }
  }
  return {
    enabled: emulators.enabled ?? nuxt.options.dev,
    host: emulators.host || '127.0.0.1',
  }
}

/**
 * Nuxt DevTools に Bakusoku タブを追加する。
 * DevTools v4 は dock、v3 は customTabs。表示は同一オリジンの iframe。
 */
function registerDevtoolsTab(nuxt: Nuxt) {
  if (!nuxt.options.dev || process.env.NUXT_PUBLIC_ENABLE_DEBUG === 'false') {
    return
  }

  const hooks = nuxt.hooks as {
    hook: {
      (name: 'devtools:ready', callback: (ctx: BakusokuDevtoolsContext) => void): void
      (name: 'devtools:customTabs', callback: (tabs: BakusokuDevtoolsTab[]) => void): void
    }
  }

  hooks.hook('devtools:ready', (ctx) => {
    ctx.docks.register({
      id: 'bakusoku',
      title: 'Bakusoku',
      icon: 'carbon:debug',
      type: 'iframe',
      url: '/bakusoku-devtools',
      groupId: 'nuxt',
      category: 'modules',
    })
  })

  hooks.hook('devtools:customTabs', (tabs) => {
    if (isViteDevtools(nuxt) || tabs.some(tab => tab.name === 'bakusoku')) {
      return
    }
    tabs.push({
      name: 'bakusoku',
      title: 'Bakusoku',
      icon: 'carbon:debug',
      view: {
        type: 'iframe',
        src: '/bakusoku-devtools',
      },
    })
  })
}

/** 設定が Vite DevTools の構成に該当するか判定する。 */
function isViteDevtools(nuxt: Nuxt): boolean {
  const devtools = (nuxt as Nuxt & { devtools?: object }).devtools
  return !!devtools && 'devtoolsKit' in devtools
}

/**
 * Functions の生成済みカタログを解決する。
 */
function resolveTasksCatalog(rootDir: string) {
  const generated = resolve(rootDir, 'functions/src/v1/catalog.generated.ts')
  return existsSync(generated) ? generated : resolver.resolve('./runtime/tasks-catalog')
}

/** タスクカタログの実体に解決されるよう Nuxt のエイリアスを設定する。 */
function applyTasksCatalogAlias(nuxt: Nuxt, tasksCatalogPath: string) {
  nuxt.options.alias['#bakusoku/tasks-catalog'] = tasksCatalogPath
  nuxt.hook('nitro:config', (nitroConfig) => {
    nitroConfig.alias = nitroConfig.alias ?? {}
    nitroConfig.alias['#bakusoku/tasks-catalog'] = tasksCatalogPath
  })
}

/** ユーザースキーマの実体に解決されるよう Nuxt のエイリアスを設定する。 */
function applyUserSchemasAlias(
  nuxt: Nuxt,
  userSchemasPath: string,
  baseUserSchemasPath: string,
) {
  nuxt.options.alias['#bakusoku/user-schemas'] = userSchemasPath
  nuxt.options.alias['#bakusoku/user-schemas-base'] = baseUserSchemasPath

  nuxt.hook('nitro:config', (nitroConfig) => {
    nitroConfig.alias = nitroConfig.alias ?? {}
    nitroConfig.alias['#bakusoku/user-schemas'] = userSchemasPath
    nitroConfig.alias['#bakusoku/user-schemas-base'] = baseUserSchemasPath
  })
}

/**
 * UI Layer（extends）が載っていない場合に警告する。
 * nuxt-module-build prepare はパッケージルートで module のみを載せるため対象外。
 */
function warnIfUiLayerMissing(nuxt: Nuxt) {
  const modulePkgRoot = resolver.resolve('..').replace(/\\/g, '/')
  const rootDir = nuxt.options.rootDir.replace(/\\/g, '/')
  if (rootDir === modulePkgRoot) {
    return
  }

  const hasUiLayer = nuxt.options._layers.some((layer) => {
    const metaName = String(layer.meta?.name ?? '')
    if (
      metaName === '@enlt-bakusoku/nuxt4-layer'
      || metaName === '@enlt-bakusoku/nuxt4/layer'
    ) {
      return true
    }

    const haystack = [
      layer.cwd,
      layer.configFile,
      // c12 / Nuxt が保持する解決元（workspace・exports 経由の検出用）
      (layer as { source?: string }).source,
      (layer as { _configFile?: string })._configFile,
      metaName,
    ]
      .map(value => String(value ?? '').replace(/\\/g, '/'))
      .join('\n')

    return (
      /@enlt-bakusoku\/nuxt4(-layer|(\/src)?\/layer)\b/.test(haystack)
      || /\/packages\/nuxt4(\/src)?\/layer\b/.test(haystack)
      || /\/packages\/nuxt(\/src)?\/layer\b/.test(haystack)
      || /\/alpha-framework(\/src)?\/layer\b/.test(haystack)
    )
  })

  if (!hasUiLayer) {
    console.warn(
      '[@enlt-bakusoku/nuxt4] UI Layer が見つかりません。'
      + ' nuxt.config に extends: [\'@enlt-bakusoku/nuxt4/layer\'] を追加してください。',
    )
  }
}
