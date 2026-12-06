<template>
  <UDashboardGroup unit="rem">
    <UDashboardSidebar
      id="bakusoku"
      :default-size="16"
      :min-size="14"
      :max-size="22"
      :ui="{ footer: 'border-t border-default' }"
    >
      <template #header>
        <NuxtLink to="/" class="flex min-w-0 items-center gap-2 font-semibold text-highlighted">
          <UIcon name="i-lucide-zap" class="size-5 shrink-0 text-primary" />
          <span class="truncate">Bakusoku</span>
        </NuxtLink>
      </template>

      <template #default>
        <UNavigationMenu
          :items="items"
          orientation="vertical"
          class="w-full"
        />
      </template>

      <template #footer>
        <div class="flex w-full items-center gap-2">
          <UAvatar icon="i-lucide-user-round" size="sm" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">
              {{ displayName }}
            </p>
            <p class="truncate text-xs text-gray-500 dark:text-gray-400">
              {{ roleLabel }}
            </p>
          </div>
          <UButton
            icon="i-lucide-log-out"
            color="neutral"
            variant="ghost"
            size="sm"
            aria-label="ログアウト"
            :loading="loggingOut"
            @click="logout"
          />
          <UColorModeButton />
        </div>
      </template>
    </UDashboardSidebar>

    <UDashboardPanel>
      <template #header>
        <UDashboardNavbar :title="title" />
      </template>

      <template #body>
        <p v-if="description" class="text-sm text-gray-500 dark:text-gray-400">
          {{ description }}
        </p>
        <slot />
      </template>
    </UDashboardPanel>
  </UDashboardGroup>
</template>

<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'
import { useBakusokuAuthStore } from '../stores/auth'
import { useDashboardHeadingState } from '../utils/dashboard-heading'
import { computed, navigateTo, ref, useRoute, useRuntimeConfig } from '#imports'

const authStore = useBakusokuAuthStore()
const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const { title, description } = useDashboardHeadingState()
const loggingOut = ref(false)

const isAdmin = computed(() => authStore.user?.role === 'admin')
const tasksEnabled = computed(() => runtimeConfig.public.tasksEnabled === true)

const items = computed<NavigationMenuItem[][]>(() => {
  const main: NavigationMenuItem[] = [
    { label: 'ホーム', icon: 'i-lucide-house', to: '/', exact: true },
  ]
  if (!isAdmin.value) return [main]

  const admin: NavigationMenuItem[] = [
    { label: '管理', type: 'label' },
    { label: 'ユーザー管理', icon: 'i-lucide-users', to: '/admin/users' },
  ]
  if (tasksEnabled.value) {
    admin.push(
      {
        label: 'タスク管理',
        icon: 'i-lucide-timer',
        to: '/admin/tasks',
        active: route.path === '/admin/tasks' || route.path.startsWith('/admin/tasks/'),
      },
      { label: 'マイグレーション管理', icon: 'i-lucide-database', to: '/admin/migrations' },
    )
  }
  return [main, admin]
})

const displayName = computed(() => authStore.user?.displayName || authStore.user?.email || 'ユーザー')

const roleLabel = computed(() => {
  const role = authStore.user?.role
  if (role === 'admin') return '管理者'
  if (role === 'approver') return '承認者'
  if (role === 'user') return '一般'
  return role || '未設定'
})

/** ログアウトしてログイン画面へ遷移する。 */
async function logout() {
  loggingOut.value = true
  try {
    await authStore.logout()
    await navigateTo('/login')
  } catch (error) {
    console.error('ログアウトエラー:', error)
  } finally {
    loggingOut.value = false
  }
}
</script>
