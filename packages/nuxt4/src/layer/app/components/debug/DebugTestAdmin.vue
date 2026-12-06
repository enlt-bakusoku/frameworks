<template>
  <template v-if="enabled && currentUser">
    <UButton
      size="xs"
      variant="soft"
      :icon="isAdmin ? 'i-lucide-user' : 'i-lucide-shield-check'"
      :loading="updating"
      @click="changeRole"
    >
      {{ isAdmin ? '一般ユーザーに戻す' : '管理者にする' }}
    </UButton>
    <UAlert v-if="error" class="basis-full" :title="error" color="error" variant="soft" />
  </template>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useNuxtApp, useRuntimeConfig } from 'nuxt/app'
import { useCurrentUser, useFirebaseAuth } from 'vuefire'
import { useBakusokuAuthStore } from '../../stores/auth'
import { isBakusokuDebugEnabled } from '../../utils/is-debug-enabled'

const config = useRuntimeConfig()
const emulators = config.public.vuefire?.emulators
const enabled = isBakusokuDebugEnabled(config)
  && Boolean(config.public.vuefire?.config?.projectId && emulators?.auth?.host && emulators.auth.port
    && emulators?.firestore?.host && emulators.firestore.port)
const nuxtApp = useNuxtApp()
const auth = import.meta.client && enabled ? useFirebaseAuth() : null
const currentUser = enabled ? useCurrentUser() : ref(null)
const authStore = useBakusokuAuthStore()
const isAdmin = computed(() => authStore.user?.uid === currentUser.value?.uid && authStore.user?.role === 'admin')
const updating = ref(false)
const error = ref('')

watch(() => currentUser.value?.uid, () => { error.value = '' })

/** 現在の認証ユーザーのロールを変更し、画面のプロフィールを読み直す。 */
async function changeRole() {
  const user = auth?.currentUser
  if (!user || user.uid !== currentUser.value?.uid || updating.value) return
  const role = isAdmin.value ? 'user' : 'admin'
  updating.value = true
  error.value = ''
  try {
    const token = await user.getIdToken()
    if (auth?.currentUser !== user) return
    await $fetch('/api/debug/test-admin', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { role },
    })
    if (auth?.currentUser !== user) return
    const profile = await nuxtApp.runWithContext(() => authStore.fetchUserData(user.uid))
    if (profile?.role !== role) {
      error.value = 'ロールは更新されました。画面を再読み込みしてください。'
    }
  } catch (cause) {
    if (auth?.currentUser === user) {
      const failure = cause as { data?: { message?: string } }
      error.value = failure.data?.message || 'ロールの変更に失敗しました。'
    }
  } finally {
    updating.value = false
  }
}
</script>
