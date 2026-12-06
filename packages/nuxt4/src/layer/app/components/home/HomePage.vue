<template>
  <UPage class="p-4 md:p-6 lg:p-8">
    <UPageHeader
      title="ようこそ"
      description="ここからアプリケーションの開発を始めましょう。"
    />
    <UPageBody>
      <div class="max-w-2xl mx-auto">
        <!-- ローディング状態 -->
        <UCard v-if="isLoading" class="text-center py-12">
          <div class="flex flex-col items-center gap-4">
            <UIcon name="i-heroicons-arrow-path" class="w-10 h-10 animate-spin text-primary-500" />
            <p class="text-gray-600 dark:text-gray-400">読み込み中...</p>
          </div>
        </UCard>

        <!-- ログイン済み状態 -->
        <div v-else class="space-y-6">
          <UCard>
            <template #header>
              <h2 class="text-2xl font-semibold">ユーザー情報</h2>
            </template>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div class="space-y-1">
                <p class="text-sm font-medium text-gray-500 dark:text-gray-400">表示名</p>
                <p class="text-lg font-semibold">{{ authStore.user?.displayName || '未設定' }}</p>
              </div>
              <div class="space-y-1">
                <p class="text-sm font-medium text-gray-500 dark:text-gray-400">メールアドレス</p>
                <p class="text-lg font-semibold">{{ authStore.user?.email || '未設定' }}</p>
              </div>

            </div>
            <template #footer>
              <div class="flex justify-end gap-2">
                <UButton
                  color="error"
                  variant="outline"
                  @click="handleLogout"
                >
                  ログアウト
                </UButton>
              </div>
            </template>
          </UCard>
        </div>
      </div>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import { useBakusokuAuthStore } from '../../stores/auth'


import { ref } from '#imports'

// 認証情報
const authStore = useBakusokuAuthStore()
// ローディング状態
const isLoading = ref(false)

/**
 * ログアウト
 */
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
