<template>
  <div :class="inDashboard ? '' : 'px-3 py-4 sm:px-4 md:py-6 lg:py-8'">
    <div v-if="!inDashboard" class="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold">Bakusoku Demo</h1>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          {{ pageDescription }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UBadge color="primary" variant="subtle" size="lg">
          nuxt4 {{ FRAMEWORK_VERSION }}
        </UBadge>
        <UButton
          color="error"
          variant="outline"
          icon="i-lucide-log-out"
          :loading="isLoading"
          @click="handleLogout"
        >
          ログアウト
        </UButton>
      </div>
    </div>

    <div class="mx-auto flex max-w-6xl flex-col gap-8">
        <UCard v-if="isLoading" class="py-12 text-center">
          <div class="flex flex-col items-center gap-4">
            <UIcon name="i-lucide-loader-circle" class="size-10 animate-spin text-primary" />
            <p class="text-gray-600 dark:text-gray-400">読み込み中...</p>
          </div>
        </UCard>

        <template v-else>
          <!-- セッション概要 -->
          <section class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <UCard
              v-for="stat in sessionStats"
              :key="stat.label"
              :ui="{ body: 'space-y-1' }"
            >
              <p class="text-sm font-medium text-gray-500 dark:text-gray-400">
                {{ stat.label }}
              </p>
              <ClientOnly v-if="stat.clientOnly">
                <p class="truncate text-lg font-semibold">
                  {{ stat.value }}
                </p>
                <template #fallback>
                  <p class="truncate text-lg font-semibold">—</p>
                </template>
              </ClientOnly>
              <p v-else class="wrap-anywhere text-lg font-semibold">
                {{ stat.value }}
              </p>
              <p v-if="stat.email" class="wrap-anywhere text-sm text-gray-600 dark:text-gray-400">
                {{ stat.email }}
              </p>
              <p v-if="stat.hint" class="text-xs text-gray-500 dark:text-gray-400">
                {{ stat.hint }}
              </p>
            </UCard>
          </section>

          <!-- 機能紹介 -->
          <section class="space-y-4">
            <h2 class="text-xl font-semibold">機能一覧</h2>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <UCard
                v-for="feature in features"
                :key="feature.title"
                class="h-full"
                :ui="{ body: 'flex h-full flex-col gap-4' }"
              >
                <div class="flex items-start gap-3">
                  <div class="rounded-lg bg-primary/10 p-2.5 text-primary">
                    <UIcon :name="feature.icon" class="size-5" />
                  </div>
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <h3 class="font-semibold">{{ feature.title }}</h3>
                      <UBadge
                        v-if="feature.badge"
                        :color="feature.badgeColor || 'neutral'"
                        variant="subtle"
                        size="sm"
                      >
                        {{ feature.badge }}
                      </UBadge>
                    </div>
                    <p class="text-sm text-gray-600 dark:text-gray-400">
                      {{ feature.description }}
                    </p>
                  </div>
                </div>
                <div v-if="feature.actions.length" class="mt-auto flex flex-wrap gap-2">
                  <UButton
                    v-for="action in feature.actions"
                    :key="action.label"
                    :to="action.to"
                    :color="action.color || 'neutral'"
                    :variant="action.variant || 'outline'"
                    :icon="action.icon"
                    size="sm"
                  >
                    {{ action.label }}
                  </UButton>
                </div>
              </UCard>
            </div>
          </section>

          <!-- サンプル操作フロー -->
          <section class="space-y-4">
            <div>
              <h2 class="text-xl font-semibold">サンプル操作フロー</h2>
              <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
                5分で一通り見せるときの推奨ルートです。
              </p>
            </div>

            <UCard>
              <ol class="space-y-5">
                <li
                  v-for="(step, index) in walkthrough"
                  :key="step.title"
                  class="flex gap-4 border-b border-gray-100 pb-5 last:border-0 last:pb-0 dark:border-gray-800"
                >
                  <div
                    class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white"
                  >
                    {{ index + 1 }}
                  </div>
                  <div class="min-w-0 flex-1 space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <h3 class="font-semibold">{{ step.title }}</h3>
                      <UButton
                        v-if="step.cta"
                        :to="step.to"
                        size="xs"
                        color="neutral"
                        variant="soft"
                        :icon="step.icon"
                        :trailing-icon="step.to ? 'i-lucide-arrow-right' : undefined"
                        :loading="step.action === 'logout' && isLoading"
                        @click="step.action === 'logout' ? handleLogout() : undefined"
                      >
                        {{ step.cta }}
                      </UButton>
                    </div>
                    <p class="text-sm text-gray-600 dark:text-gray-400">
                      {{ step.description }}
                    </p>
                  </div>
                </li>
              </ol>
            </UCard>
          </section>

        </template>
      </div>
  </div>
</template>

<script setup lang="ts">
import { useBakusokuAuthStore } from '../../stores/auth'
import { useBakusokuDateTimeStore } from '../../stores/datetime'
import { useDashboardHeading, useInDashboardLayout } from '../../utils/dashboard-heading'


import { computed, ref, useRuntimeConfig } from '#imports'

const authStore = useBakusokuAuthStore()
const dateTimeStore = useBakusokuDateTimeStore()
const runtimeConfig = useRuntimeConfig()
const inDashboard = useInDashboardLayout()
const isLoading = ref(false)
const isAdmin = computed(() => authStore.user?.role === 'admin')
const tasksEnabled = computed(() => runtimeConfig.public.tasksEnabled === true)

const pageDescription = computed(() => (
  isAdmin.value
    ? '認証、ロール、デバッグ時刻の確認用です。管理機能はサイドバーにあります。'
    : '認証、ロール、デバッグ時刻の確認用です。'
))

useDashboardHeading(computed(() => ({
  title: 'デモ',
  description: pageDescription.value,
})))

const sessionStats = computed(() => [
  {
    label: 'ログイン中',
    value: authStore.user?.displayName || authStore.user?.email || 'ユーザー',
    email: authStore.user?.displayName ? authStore.user.email : undefined,
    hint: authStore.user?.uid ? `uid: ${authStore.user.uid.slice(0, 8)}…` : undefined,
    clientOnly: false,
  },
  {
    label: 'ロール',
    value: authStore.user?.role || '未設定',
    hint: isAdmin.value ? '管理者画面へアクセス可' : '一般ユーザー',
    clientOnly: false,
  },
  {
    label: 'effectiveNow',
    value: dateTimeStore.effectiveNow.toLocaleString('ja-JP'),
    hint: 'Debug Toolbar で上書き可能',
    clientOnly: true,
  },
  {
    label: 'フレームワーク',
    value: '@enlt-bakusoku/nuxt4',
    hint: `v${FRAMEWORK_VERSION}`,
    clientOnly: false,
  },
])

type FeatureAction = {
  label: string
  to?: string
  icon?: string
  color?: 'primary' | 'neutral' | 'error' | 'success' | 'warning' | 'info' | 'secondary'
  variant?: 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost' | 'link'
}

const features = computed(() => {
  const items: Array<{
    title: string
    description: string
    icon: string
    badge?: string
    badgeColor?: 'primary' | 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'secondary'
    actions: FeatureAction[]
  }> = [
    {
      title: '認証フロー',
      description: 'パスワード・Google・メールリンクの3系統。ログアウト後に別方式で入り直すと見せやすいです。',
      icon: 'i-lucide-shield-check',
      badge: 'Auth',
      badgeColor: 'primary',
      actions: [
        { label: 'パスワード変更', to: '/settings/password', icon: 'i-lucide-key-round' },
        { label: '登録画面を見る', to: '/register', icon: 'i-lucide-user-plus' },
      ],
    },
    ...(isAdmin.value
      ? [{
          title: 'ロールとユーザー管理',
          description: 'Firestore プロフィールの role で画面を分岐します。管理者はサイドバーからユーザーの作成・編集・無効化を確認できます。',
          icon: 'i-lucide-users-round',
          badge: 'admin',
          badgeColor: 'success' as const,
          actions: [
            { label: 'ユーザー管理を開く', to: '/admin/users', icon: 'i-lucide-user-cog', color: 'primary' as const, variant: 'soft' as const },
          ],
        }]
      : []),
    ...(isAdmin.value && tasksEnabled.value
      ? [{
          title: 'Tasks',
          description: 'サイドバーのタスク管理から実行し、詳細で履歴を確認します。マイグレーション管理は隣の項目です。',
          icon: 'i-lucide-timer',
          badge: 'Tasks',
          badgeColor: 'info' as const,
          actions: [
            { label: 'タスク管理を開く', to: '/admin/tasks', icon: 'i-lucide-timer', color: 'primary' as const, variant: 'soft' as const },
            { label: 'マイグレーション管理を開く', to: '/admin/migrations', icon: 'i-lucide-database', color: 'neutral' as const, variant: 'soft' as const },
          ],
        }]
      : []),
    {
      title: 'デバッグ時刻',
      description: '画面下の Debug Toolbar か /debug から effectiveNow をずらせます。日時依存ロジックのデモ向きです。',
      icon: 'i-lucide-clock-3',
      badge: 'Debug',
      badgeColor: 'warning',
      actions: [
        { label: 'Debug Dashboard', to: '/debug', icon: 'i-lucide-bug', color: 'primary', variant: 'soft' },
      ],
    },
  ]

  return items
})

type WalkthroughStep = {
  title: string
  description: string
  cta?: string
  to?: string
  icon?: string
  action?: 'logout'
}

const walkthrough = computed((): WalkthroughStep[] => [
  {
    title: 'セッションを確認する',
    description: '上のカードで表示名・ロール・effectiveNow を確認します。ここがデモの出発点です。',
  },
  {
    title: '時刻をずらして live 感を出す',
    description: 'Debug Dashboard か下部ツールバーで +1h / -1d を押し、この画面の effectiveNow が追従することを見せます。',
    cta: 'Debug へ',
    to: '/debug',
    icon: 'i-lucide-bug',
  },
  ...(isAdmin.value
    ? [{
        title: 'ユーザー管理を一巡する',
        description: '一覧・検索・作成・編集・無効化まで。',
        cta: 'ユーザー管理',
        to: '/admin/users',
        icon: 'i-lucide-users',
      }]
    : []),
  {
    title: 'パスワード変更を試す',
    description: 'メール／パスワードアカウント向け。再認証付きの変更フローを確認できます。',
    cta: 'パスワード変更',
    to: '/settings/password',
    icon: 'i-lucide-key-round',
  },
  {
    title: '別の認証方法で入り直す',
    description: 'ログアウト後、Google またはメールリンクで再ログインし、認証手段の切り替えを見せます。',
    cta: 'ログアウトしてログインへ',
    icon: 'i-lucide-log-out',
    action: 'logout',
  },
])

/** 認証ストアを通じてログアウトする。 */
const handleLogout = async () => {
  isLoading.value = true
  try {
    await authStore.logout()
    await navigateTo('/login')
  } catch (error) {
    console.error('ログアウトエラー:', error)
  } finally {
    isLoading.value = false
  }
}
</script>
