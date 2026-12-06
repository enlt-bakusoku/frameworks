<template>
  <div :class="inDashboard ? 'mx-auto w-full max-w-md self-center' : 'p-4 md:p-6 lg:p-8'">
    <div v-if="!inDashboard" class="mx-auto mb-6 flex max-w-md flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-2xl font-semibold">パスワード変更</h1>
        <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
          現在のパスワードを確認して、新しいログインパスワードへ変更します
        </p>
      </div>
      <UButton
        to="/"
        variant="ghost"
        color="neutral"
        icon="i-heroicons-arrow-left"
      >
        トップへ戻る
      </UButton>
    </div>

    <div class="mx-auto max-w-md">
        <UCard>
          <UAuthForm
            ref="passwordForm"
            :fields="passwordFields"
            :validate="validatePasswordChange"
            :loading="isLoading"
            :disabled="isLoading"
            title="パスワード変更"
            description="メールアドレスとパスワードでログインしているアカウントが対象です。"
            icon="i-heroicons-key"
            :submit="{ label: '変更する', block: true, color: 'primary' }"
            @submit="handleSubmit"
          >
            <template #validation>
              <UAlert
                v-if="formError"
                color="error"
                variant="soft"
                :title="formError"
              />
            </template>
          </UAuthForm>
        </UCard>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useBakusokuAuthStore } from '../../stores/auth'
import { useDashboardHeading, useInDashboardLayout } from '../../utils/dashboard-heading'

import type { AuthFormField, FormError, FormSubmitEvent } from '@nuxt/ui'
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
} from 'firebase/auth'
import { useFirebaseAuth } from 'vuefire'
import {
  changePasswordSchema,
  type ChangePasswordInput,
} from '#bakusoku/user-schemas-base'


const authStore = useBakusokuAuthStore()
const inDashboard = useInDashboardLayout()
const toast = useToast()

useDashboardHeading({
  title: 'パスワード変更',
  description: '現在のパスワードを確認して、新しいログインパスワードへ変更します。',
})
const firebaseAuth = import.meta.client ? useFirebaseAuth() : null
const isLoading = ref(false)
const formError = ref<string | null>(null)
const passwordFormRef = useTemplateRef<{
  state: ChangePasswordInput
}>('passwordForm')

const passwordFields: AuthFormField[] = [
  {
    name: 'currentPassword',
    type: 'password',
    label: '現在のパスワード',
    placeholder: '現在のパスワードを入力',
    required: true,
  },
  {
    name: 'newPassword',
    type: 'password',
    label: '新しいパスワード',
    placeholder: '新しいパスワードを入力（6文字以上）',
    required: true,
  },
  {
    name: 'confirmPassword',
    type: 'password',
    label: '新しいパスワード（確認）',
    placeholder: '新しいパスワードを再入力',
    required: true,
  },
]

/** パスワード変更フォームの入力値を検証する。 */
function validatePasswordChange(state: Partial<ChangePasswordInput>): FormError[] {
  const result = changePasswordSchema.safeParse(state)
  if (result.success) {
    return []
  }

  return result.error.issues.map((issue) => ({
    name: String(issue.path[0] ?? ''),
    message: issue.message,
  }))
}

/** パスワード変更フォームの入力値を初期化する。 */
function resetForm() {
  const state = passwordFormRef.value?.state
  if (!state) return
  state.currentPassword = ''
  state.newPassword = ''
  state.confirmPassword = ''
}

/** Firebase Auth の再認証エラーを画面表示用のメッセージに変換する。 */
function mapReauthError(err: unknown): string {
  const code = (err as { code?: string })?.code
  const messageMap: Record<string, string> = {
    'auth/wrong-password': '現在のパスワードが正しくありません。',
    'auth/invalid-credential': '現在のパスワードが正しくありません。',
    'auth/invalid-login-credentials': '現在のパスワードが正しくありません。',
    'auth/too-many-requests':
      '試行回数が多すぎます。しばらくしてから再度お試しください。',
  }
  if (code && messageMap[code]) {
    return messageMap[code]
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return 'パスワード変更に失敗しました。'
}

/**
 * 現在のパスワードで再認証したうえで変更する。
 * フレームワークに changePasswordWithCurrentPassword がある場合はそれを使う。
 */
async function changePasswordWithReauth(
  currentPassword: string,
  newPassword: string,
) {
  const storeWithReauth = authStore as typeof authStore & {
    changePasswordWithCurrentPassword?: (
      currentPassword: string,
      newPassword: string,
    ) => Promise<void>
  }

  if (typeof storeWithReauth.changePasswordWithCurrentPassword === 'function') {
    await storeWithReauth.changePasswordWithCurrentPassword(
      currentPassword,
      newPassword,
    )
    return
  }

  // ストアに再認証付きの変更処理がない場合は、Firebase Auth で再認証する。
  if (!firebaseAuth) {
    throw new Error('Firebaseが初期化されていません。')
  }

  const firebaseUser = firebaseAuth.currentUser
  if (!firebaseUser) {
    throw new Error('ログインしていません。')
  }
  if (!firebaseUser.email) {
    throw new Error(
      'メール/パスワードでログインしているアカウントのみパスワードを変更できます。',
    )
  }

  try {
    const credential = EmailAuthProvider.credential(
      firebaseUser.email,
      currentPassword,
    )
    await reauthenticateWithCredential(firebaseUser, credential)
  } catch (err: unknown) {
    throw new Error(mapReauthError(err))
  }

  await authStore.changePassword(newPassword)
}

/** パスワード変更を実行し、結果を画面に反映する。 */
async function handleSubmit(event: FormSubmitEvent<ChangePasswordInput>) {
  isLoading.value = true
  formError.value = null
  try {
    await changePasswordWithReauth(
      event.data.currentPassword,
      event.data.newPassword,
    )
    resetForm()
    toast.add({
      title: 'パスワードを変更しました',
      description: '次回ログインから新しいパスワードを使用できます。',
      color: 'success',
    })
  } catch (error) {
    console.error('パスワード変更エラー:', error)
    formError.value =
      authStore.error
      ?? (error instanceof Error ? error.message : 'パスワード変更に失敗しました。')
    toast.add({
      title: 'パスワード変更に失敗しました',
      description: formError.value,
      color: 'error',
    })
  } finally {
    isLoading.value = false
  }
}
</script>
