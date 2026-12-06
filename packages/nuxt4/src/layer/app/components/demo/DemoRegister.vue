<template>
  <UPage class="p-4 md:p-6 lg:p-8">
    <UPageHeader
      title="ユーザー作成"
      description="新規アカウントを作成します"
    />
    <UPageBody>
      <div class="max-w-md mx-auto">
        <UCard>
          <UAuthForm
            ref="createUserForm"
            :fields="createUserFields"
            :validate="validateCreateUser"
            :loading="isLoading"
            :disabled="isLoading"
            title="ユーザー作成"
            description="メールアドレス、表示名、パスワードを入力してください。"
            icon="i-heroicons-user-plus"
            :submit="{ label: 'ユーザーを作成', block: true, color: 'primary' }"
            @submit="handleCreateUser"
          >
            <template #validation>
              <UAlert
                v-if="userStore.error"
                color="error"
                variant="soft"
                :title="userStore.error"
              />
            </template>
          </UAuthForm>
        </UCard>

        <p class="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
          既にアカウントをお持ちの方は
          <NuxtLink to="/login" class="text-primary-500 hover:underline">
            ログイン
          </NuxtLink>
        </p>
      </div>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import { useBakusokuAuthStore } from '../../stores/auth'
import { useBakusokuUserStore } from '../../stores/user'

import type { AuthFormField, FormError, FormSubmitEvent } from '@nuxt/ui'
import { createUserSchema, type CreateUserInput } from '#bakusoku/user-schemas'

const authStore = useBakusokuAuthStore()
const userStore = useBakusokuUserStore()
const toast = useToast()
const router = useRouter()
const isLoading = ref(false)
const createUserFormRef = useTemplateRef<{ state: { email: string; displayName: string; password: string } }>('createUserForm')

const createUserFields: AuthFormField[] = [
  {
    name: 'email',
    type: 'email',
    label: 'メールアドレス',
    placeholder: 'メールアドレスを入力',
    required: true,
  },
  {
    name: 'displayName',
    type: 'text',
    label: '表示名',
    placeholder: '表示名を入力',
    required: true,
  },
  {
    name: 'password',
    type: 'password',
    label: 'パスワード',
    placeholder: 'パスワードを入力（6文字以上）',
    required: true,
  },
]

/**
 * Zodスキーマを使用したバリデーション関数
 */
function validateCreateUser(state: Partial<CreateUserInput>): FormError[] {
  // Zodスキーマでバリデーション（部分的な値でもチェック可能）
  const result = createUserSchema.safeParse(state)

  if (result.success) {
    return []
  }

  // ZodのエラーをFormError形式に変換
  const errors: FormError[] = result.error.issues.map((issue) => {
    // パスの最初の要素をフィールド名として使用
    const fieldName = issue.path[0] as string
    return {
      name: fieldName,
      message: issue.message,
    }
  })

  return errors
}

/** 登録フォームの内容でユーザーを作成し、結果を画面に反映する。 */
async function handleCreateUser(event: FormSubmitEvent<CreateUserInput>) {
  isLoading.value = true
  try {
    await userStore.createUser({
      email: event.data.email,
      displayName: event.data.displayName,
      password: event.data.password,
      role: 'user',
    })
    let verificationSent = false
    try {
      await authStore.login(event.data.email, event.data.password)
    } catch {
      verificationSent = authStore.error?.includes('確認メールを送信しました') === true
      if (!verificationSent) throw new Error(authStore.error ?? '確認メールを送信できませんでした。')
    }
    toast.add({
      title: verificationSent ? '確認メールを送信しました' : 'ユーザーを作成しました',
      description: verificationSent
        ? 'メールのリンクを開いてからログインしてください。'
        : 'ログインページからログインしてください。',
      color: 'success',
    })
    const state = createUserFormRef.value?.state
    if (state) {
      state.email = ''
      state.displayName = ''
      state.password = ''
    }
    await router.push('/login')
  } catch (error) {
    console.error('ユーザー作成エラー:', error)
    toast.add({
      title: 'ユーザー作成に失敗しました',
      description: userStore.error ?? (error as Error).message,
      color: 'error',
    })
  } finally {
    isLoading.value = false
  }
}
</script>
