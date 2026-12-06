<template>
  <div :class="inDashboard ? '' : 'p-4 pt-14 md:p-6 lg:p-8'">
    <div v-if="!inDashboard" class="mb-6">
      <h1 class="text-2xl font-semibold">Debug Dashboard</h1>
      <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
        開発時の検証・デバッグ用ページ。Nuxt DevTools の Bakusoku タブからも、この画面と同じ情報を操作できます。
      </p>
    </div>
      <div class="mx-auto flex max-w-5xl flex-col gap-6">
        <div class="flex justify-end">
          <UButton
            size="xs"
            variant="outline"
            color="neutral"
            icon="i-lucide-trash-2"
            @click="debugStore.clearAllLogs()"
          >
            ログをクリア
          </UButton>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
          <UCard>
            <template #header>
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-monitor-smartphone" />
                <span class="font-semibold">環境情報</span>
              </div>
            </template>
            <div class="space-y-2 text-xs">
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">NODE_ENV</span>
                <span>{{ nodeEnv }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">APP_ENV</span>
                <span>{{ appEnv || '-' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">Firebase projectId</span>
                <span class="truncate">{{ firebaseProjectId || '-' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">authDomain</span>
                <span class="truncate">{{ firebaseAuthDomain || '-' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">emulators</span>
                <span class="truncate text-right">{{ emulatorSummary }}</span>
              </div>
            </div>
          </UCard>

          <UCard>
            <template #header>
              <div class="flex items-center gap-2">
                <UIcon name="i-lucide-user" />
                <span class="font-semibold">認証情報</span>
              </div>
            </template>
            <div class="space-y-2 text-xs">
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">ログイン状態</span>
                <span>{{ authStore.isAuthenticated ? 'ログイン中' : '未ログイン' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">UID</span>
                <span class="truncate">{{ authStore.user?.uid || '-' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">メール</span>
                <span class="truncate">{{ authStore.user?.email || '-' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">ロール</span>
                <span>{{ authStore.user?.role || '-' }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">トークン有効期限</span>
                <span>{{ tokenExpiryText }}</span>
              </div>
              <div class="flex justify-between gap-4">
                <span class="text-gray-500">sign-in provider</span>
                <span class="truncate">{{ tokenSignInProvider || '-' }}</span>
              </div>
              <div class="flex flex-wrap gap-2 pt-1">
                <UButton
                  size="xs"
                  variant="soft"
                  color="neutral"
                  :loading="tokenLoading"
                  @click="refreshTokenInfo"
                >
                  トークン再取得
                </UButton>
                <DebugTestAdmin />
              </div>
            </div>
          </UCard>

          <DebugNowControl
            :now="dateTimeStore.effectiveNow.toISOString()"
            :overridden="dateTimeStore.nowOverride != null"
            @shift="shiftNow"
            @set="setNow"
            @reset="resetNow"
          />
        </div>

        <DebugHttpRequests :entries="debugStore.httpEntries" @clear="debugStore.clearHttp()" />

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <DebugNavigation
            :entries="debugStore.navEntries"
            :route="{ fullPath: route.fullPath, name: route.name == null ? null : String(route.name) }"
            @clear="debugStore.clearNav()"
          />

          <DebugFirestoreOperations :entries="debugStore.firestoreEntries" @clear="debugStore.clearFirestore()" />
        </div>

        <DebugApplicationLogs :entries="debugStore.logEntries" @clear="debugStore.clearLogs()" />

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <DebugErrorLogs :entries="debugStore.errorEntries" @clear="debugStore.clearErrors()" />

          <DebugPublicConfig :entries="publicConfigEntries" />
        </div>
      </div>
  </div>
</template>

<script setup lang="ts">
import { computed, createError, onMounted, ref, useRoute, useRuntimeConfig } from '#imports'
import { useBakusokuAuthStore } from '../../stores/auth'
import { useBakusokuDateTimeStore } from '../../stores/datetime'
import { useBakusokuDebugStore } from '../../stores/debug'
import DebugApplicationLogs from '../debug/DebugApplicationLogs.vue'
import DebugErrorLogs from '../debug/DebugErrorLogs.vue'
import DebugFirestoreOperations from '../debug/DebugFirestoreOperations.vue'
import DebugHttpRequests from '../debug/DebugHttpRequests.vue'
import DebugNavigation from '../debug/DebugNavigation.vue'
import DebugNowControl from '../debug/DebugNowControl.vue'
import DebugPublicConfig from '../debug/DebugPublicConfig.vue'
import DebugTestAdmin from '../debug/DebugTestAdmin.vue'
import { useDashboardHeading, useInDashboardLayout } from '../../utils/dashboard-heading'
import { isBakusokuDebugEnabled } from '../../utils/is-debug-enabled'

if (!isBakusokuDebugEnabled()) {
  throw createError({ statusCode: 404, statusMessage: 'Not Found' })
}

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const inDashboard = useInDashboardLayout()

useDashboardHeading({
  title: 'デバッグ',
  description: '開発時の検証用です。Nuxt DevTools の Bakusoku タブからも同じ情報を操作できます。',
})
const authStore = useBakusokuAuthStore()
const dateTimeStore = useBakusokuDateTimeStore()
const debugStore = useBakusokuDebugStore()

const nodeEnv = process.env.NODE_ENV
const appEnv = runtimeConfig.public.appEnv

const publicVuefire = (runtimeConfig.public.vuefire ?? {}) as {
  config?: Record<string, string>
  emulators?: Record<string, { host?: string; port?: number }>
}

const firebaseProjectId = publicVuefire.config?.projectId ?? ''
const firebaseAuthDomain = publicVuefire.config?.authDomain ?? ''

const emulatorSummary = computed(() => {
  const emulators = publicVuefire.emulators
  if (!emulators || !Object.keys(emulators).length) {
    return 'なし'
  }
  return Object.entries(emulators)
    .map(([name, value]) => `${name}=${value?.host}:${value?.port}`)
    .join(', ')
})

const publicConfigEntries = computed(() => {
  const pub = runtimeConfig.public as Record<string, unknown>
  return Object.keys(pub)
    .sort()
    .map((key) => {
      const value = pub[key]
      if (value == null) {
        return { key, value: String(value) }
      }
      if (typeof value === 'object') {
        try {
          return { key, value: JSON.stringify(value) }
        }
        catch {
          return { key, value: '[object]' }
        }
      }
      return { key, value: String(value) }
    })
})

const tokenLoading = ref(false)
const tokenExpiryText = ref('-')
const tokenSignInProvider = ref('')

/** Firebase Auth のトークン情報を取得し、デバッグ表示を更新する。 */
async function refreshTokenInfo(): Promise<void> {
  tokenLoading.value = true
  try {
    if (!import.meta.client) {
      tokenExpiryText.value = 'client のみ'
      tokenSignInProvider.value = ''
      return
    }

    const { useFirebaseAuth } = await import('vuefire')
    const auth = useFirebaseAuth()
    const current = auth?.currentUser
    if (!current) {
      tokenExpiryText.value = '未ログイン'
      tokenSignInProvider.value = ''
      return
    }

    const result = await current.getIdTokenResult()
    tokenExpiryText.value = new Date(result.expirationTime).toLocaleString('ja-JP')
    tokenSignInProvider.value = result.signInProvider ?? ''
  }
  catch (error) {
    tokenExpiryText.value = error instanceof Error ? error.message : '取得失敗'
    tokenSignInProvider.value = ''
  }
  finally {
    tokenLoading.value = false
  }
}

onMounted(() => {
  void refreshTokenInfo()
})

/** デバッグ時刻の上書きを解除して実時刻に戻す。 */
function resetNow(): void {
  debugStore.clearOverride()
}

/** 現在のデバッグ時刻を指定した差分だけ変更する。 */
function shiftNow(ms: number): void {
  debugStore.setNowOverride(new Date(dateTimeStore.effectiveNow.getTime() + ms))
}

/** 入力された日時を解釈してデバッグ時刻に設定する。 */
function setNow(iso: string): void {
  const next = new Date(iso)
  if (Number.isNaN(next.getTime())) {
    return
  }
  debugStore.setNowOverride(next)
}

</script>
