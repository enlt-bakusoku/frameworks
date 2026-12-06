<template>
  <div class="min-h-screen bg-default p-3 text-xs text-default">
    <div class="mb-3 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-bug" class="size-4 text-error" />
          <h1 class="text-sm font-semibold">Bakusoku</h1>
          <UBadge
            :color="bridge ? 'success' : 'neutral'"
            variant="subtle"
            size="sm"
          >
            {{ bridge ? '接続中' : '未接続' }}
          </UBadge>
        </div>
        <p class="mt-1 truncate text-[11px] text-muted">{{ status }}</p>
      </div>
      <UButton
        size="xs"
        variant="outline"
        color="neutral"
        icon="i-lucide-trash-2"
        :disabled="!bridge"
        @click="bridge?.clearAllLogs()"
      >
        クリア
      </UButton>
    </div>

    <p v-if="!snapshot" class="text-muted">
      操作中のアプリに接続しています。
    </p>

    <div v-else class="flex flex-col gap-3">
      <UTabs v-model="tab" :items="tabs" :content="false" size="xs" variant="link" />

      <div v-if="tab === 'overview'" class="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <UCard>
          <template #header>
            <div class="flex items-center gap-2 text-sm font-semibold">
              <UIcon name="i-lucide-monitor-smartphone" />
              環境
            </div>
          </template>
          <dl class="space-y-2">
            <div v-for="row in envRows" :key="row.label" class="flex items-start justify-between gap-3">
              <dt class="shrink-0 text-muted">{{ row.label }}</dt>
              <dd class="min-w-0 break-all text-right font-mono">{{ row.value }}</dd>
            </div>
          </dl>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-sm font-semibold">
                <UIcon name="i-lucide-user" />
                認証
              </div>
              <UBadge
                :color="snapshot.auth.isAuthenticated ? 'success' : 'neutral'"
                variant="subtle"
                size="sm"
              >
                {{ snapshot.auth.isAuthenticated ? 'ログイン中' : '未ログイン' }}
              </UBadge>
            </div>
          </template>
          <dl class="space-y-2">
            <div v-for="row in authRows" :key="row.label" class="flex items-start justify-between gap-3">
              <dt class="shrink-0 text-muted">{{ row.label }}</dt>
              <dd class="min-w-0 break-all text-right font-mono">{{ row.value }}</dd>
            </div>
          </dl>
          <UButton
            class="mt-3"
            size="xs"
            variant="soft"
            color="neutral"
            icon="i-lucide-refresh-cw"
            @click="bridge?.refreshToken()"
          >
            トークン再取得
          </UButton>
        </UCard>

        <DebugNowControl
          class="xl:col-span-2"
          :now="snapshot.now"
          :overridden="snapshot.nowOverridden"
          @shift="ms => bridge?.shiftNow(ms)"
          @set="iso => bridge?.setNow(iso)"
          @reset="bridge?.resetNow()"
        />
        <p class="break-all text-muted xl:col-span-2">
          {{ snapshot.route.name || 'route' }}
          <span class="font-mono text-default">{{ snapshot.route.fullPath }}</span>
        </p>
      </div>

      <DebugHttpRequests
        v-else-if="tab === 'http'"
        :entries="snapshot.http"
        @clear="bridge?.clearHttp()"
      />

      <div v-else-if="tab === 'logs'" class="flex flex-col gap-3">
        <DebugApplicationLogs :entries="snapshot.logs ?? []" @clear="bridge?.clearLogs()" />
        <DebugNavigation :entries="snapshot.nav" @clear="bridge?.clearNav()" />
        <DebugFirestoreOperations :entries="snapshot.firestore" @clear="bridge?.clearFirestore()" />
        <DebugErrorLogs :entries="snapshot.errors" @clear="bridge?.clearErrors()" />
      </div>

      <DebugPublicConfig v-else :entries="snapshot.publicConfig" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, createError, onMounted, onUnmounted, ref } from '#imports'
import type { BakusokuDebugBridge, BakusokuDebugSnapshot } from '../utils/debug-bridge'
import DebugApplicationLogs from '../components/debug/DebugApplicationLogs.vue'
import DebugErrorLogs from '../components/debug/DebugErrorLogs.vue'
import DebugFirestoreOperations from '../components/debug/DebugFirestoreOperations.vue'
import DebugHttpRequests from '../components/debug/DebugHttpRequests.vue'
import DebugNavigation from '../components/debug/DebugNavigation.vue'
import DebugNowControl from '../components/debug/DebugNowControl.vue'
import DebugPublicConfig from '../components/debug/DebugPublicConfig.vue'

definePageMeta({
  layout: false,
})

if (!import.meta.dev) {
  throw createError({ statusCode: 404, statusMessage: 'Not Found' })
}

interface HostNuxt {
  $bakusokuDebug?: BakusokuDebugBridge
  vueApp?: {
    config?: {
      globalProperties?: {
        $bakusokuDebug?: BakusokuDebugBridge
      }
    }
  }
}

interface DevtoolsClient {
  host?: {
    nuxt?: HostNuxt
  }
}

interface DevtoolsHostClient {
  nuxt?: HostNuxt
}

const snapshot = ref<BakusokuDebugSnapshot | null>(null)
const bridge = ref<BakusokuDebugBridge | null>(null)
const status = ref('操作中のアプリへ接続しています…')
const tab = ref('overview')

const tabs = computed(() => [
  { label: '概要', value: 'overview' },
  { label: `HTTP ${snapshot.value?.http.length ?? 0}`, value: 'http' },
  { label: `ログ ${logCount.value}`, value: 'logs' },
  { label: '設定', value: 'config' },
])

const logCount = computed(() => {
  const current = snapshot.value
  if (!current) {
    return 0
  }
  return (current.logs?.length ?? 0) + current.nav.length + current.firestore.length + current.errors.length
})

const envRows = computed(() => {
  const current = snapshot.value
  if (!current) {
    return []
  }
  return [
    { label: 'NODE_ENV', value: current.nodeEnv || '-' },
    { label: 'APP_ENV', value: current.appEnv || '-' },
    { label: 'projectId', value: current.firebaseProjectId || '-' },
    { label: 'authDomain', value: current.firebaseAuthDomain || '-' },
    { label: 'emulators', value: current.emulators || '-' },
  ]
})

const authRows = computed(() => {
  const current = snapshot.value
  if (!current) {
    return []
  }
  return [
    { label: 'UID', value: current.auth.uid || '-' },
    { label: 'メール', value: current.auth.email || '-' },
    { label: 'ロール', value: current.auth.role || '-' },
    { label: 'トークン期限', value: current.token.expiry || '-' },
    { label: 'provider', value: current.token.provider || '-' },
  ]
})

let unsubscribe: (() => void) | null = null
let timer: ReturnType<typeof setInterval> | null = null

/** Nuxt アプリからデバッグブリッジを取得する。 */
function bridgeFromNuxt(nuxt: HostNuxt | null | undefined): BakusokuDebugBridge | null {
  if (!nuxt) {
    return null
  }
  return nuxt.$bakusokuDebug
    ?? nuxt.vueApp?.config?.globalProperties?.$bakusokuDebug
    ?? null
}

/** DevTools を開いた側の Nuxt アプリを取得する。 */
function readHostNuxt(): HostNuxt | null {
  const legacy = (window as Window & { __NUXT_DEVTOOLS__?: DevtoolsClient }).__NUXT_DEVTOOLS__
  if (legacy?.host?.nuxt) {
    return legacy.host.nuxt
  }

  const hostWindow = window.parent === window ? window : window.parent
  try {
    return (hostWindow as Window & { __NUXT_DEVTOOLS_HOST__?: DevtoolsHostClient }).__NUXT_DEVTOOLS_HOST__?.nuxt ?? null
  }
  catch {
    return null
  }
}

/** 接続可能な Nuxt アプリからデバッグブリッジを取得する。 */
function readBridge(): BakusokuDebugBridge | null {
  return bridgeFromNuxt(readHostNuxt())
}

/** デバッグブリッジを接続し、状態の更新を購読する。 */
function attach(next: BakusokuDebugBridge): void {
  unsubscribe?.()
  bridge.value = next
  /** デバッグブリッジの最新情報を画面の状態に反映する。 */
  const pull = () => {
    snapshot.value = next.getSnapshot()
  }
  pull()
  unsubscribe = next.subscribe(pull)
  status.value = '操作中のアプリに接続しました'
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

/** デバッグブリッジを探して画面と接続する。 */
function tryConnect(): boolean {
  const next = readBridge()
  if (!next || next === bridge.value) {
    return Boolean(next)
  }
  attach(next)
  return true
}

onMounted(() => {
  if (tryConnect()) {
    return
  }
  let attempts = 0
  timer = setInterval(() => {
    attempts += 1
    if (tryConnect()) {
      return
    }
    if (attempts > 40) {
      status.value = '接続できません。開発サーバーで DevTools を開いているか確認してください。'
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    }
  }, 250)
})

onUnmounted(() => {
  unsubscribe?.()
  if (timer) {
    clearInterval(timer)
  }
})
</script>
