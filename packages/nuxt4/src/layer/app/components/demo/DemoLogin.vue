<template>
  <UPage class="login-page p-4 md:p-6 lg:p-8">
    <UPageHeader
      title="爆速開発v2 デモ"
      description="つくる楽しさを、ここから。Bakusoku の機能を体験してみましょう。"
    >
      <template #links>
        <UBadge color="primary" variant="subtle" size="lg">
          nuxt4 {{ FRAMEWORK_VERSION }}
        </UBadge>
        <UButton
          to="/register"
          color="neutral"
          variant="outline"
          icon="i-lucide-user-plus"
        >
          ユーザー作成
        </UButton>
      </template>
    </UPageHeader>

    <UPageBody>
      <div class="mx-auto flex max-w-5xl flex-col gap-8">
        <div class="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <section class="space-y-4">
            <div>
              <h2 class="text-xl font-semibold">ログイン</h2>
              <p class="mt-1 text-sm text-gray-600 dark:text-gray-400">
                デモでは Google・パスワード・メールリンクの3系統を試せます。
              </p>
            </div>

            <ClientOnly>
              <UCard v-if="isLoading" class="text-center py-12">
                <div class="flex flex-col items-center gap-4">
                  <UIcon name="i-heroicons-arrow-path" class="w-10 h-10 animate-spin text-primary-500" />
                  <p class="text-gray-600 dark:text-gray-400">読み込み中...</p>
                </div>
              </UCard>

              <UCard v-else>
                <div class="mb-6">
                  <UButton
                    block
                    color="neutral"
                    variant="outline"
                    :loading="isLoadingGoogle"
                    :disabled="isLoading || isLoadingEmailLink"
                    icon="i-simple-icons-google"
                    @click="handleLoginWithGoogle"
                  >
                    Googleでログイン
                  </UButton>
                  <UAlert
                    v-if="authStore.error"
                    color="error"
                    variant="soft"
                    :title="authStore.error"
                    class="mt-3"
                  />
                </div>

                <USeparator class="my-6" label="または" />

                <UTabs v-model="loginMethod" :items="loginMethods" />

                <div class="mt-6">
                  <div v-if="loginMethod === 0" />
                  <UAuthForm
                    v-else-if="loginMethod === 1"
                    :fields="loginFields"
                    :validate="validateLogin"
                    :loading="isLoading"
                    :disabled="isLoading"
                    title="ログイン"
                    description="メールアドレスとパスワードを入力してください。"
                    icon="i-heroicons-envelope"
                    :submit="{ label: 'ログイン', block: true }"
                    @submit="handleLogin"
                  >
                    <template #validation>
                      <UAlert
                        v-if="authStore.error"
                        color="error"
                        variant="soft"
                        :title="authStore.error"
                      />
                    </template>
                  </UAuthForm>

                  <UAuthForm
                    v-else
                    :fields="emailLinkFields"
                    :validate="validateEmailLink"
                    :loading="isLoadingEmailLink"
                    :disabled="isLoadingEmailLink"
                    title="メールリンクでログイン"
                    description="メールアドレスを入力すると、ログイン用のリンクが送信されます。"
                    icon="i-heroicons-envelope"
                    :submit="{ label: 'ログインリンクを送信', block: true }"
                    @submit="handleSendEmailLink"
                  >
                    <template #validation>
                      <UAlert
                        v-if="emailLinkSent"
                        color="success"
                        variant="soft"
                        title="メールを送信しました"
                        description="メールボックスを確認して、ログインリンクをクリックしてください。"
                        class="mb-4"
                      />
                      <UAlert
                        v-if="authStore.error"
                        color="error"
                        variant="soft"
                        :title="authStore.error"
                      />
                    </template>
                  </UAuthForm>
                </div>
              </UCard>

              <p class="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
                アカウントをお持ちでない方は
                <NuxtLink to="/register" class="text-primary-500 hover:underline">
                  ユーザーを作成
                </NuxtLink>
              </p>
            </ClientOnly>
          </section>

          <aside class="demo-visual">
            <div class="visual-heading">
              <span class="visual-eyebrow">爆速開発を体験する</span>
              <h2>アイディアを、<br>その日のうちに、<br><span>動くものまで作る。</span></h2>
              <p>ログインやユーザー管理。アプリの土台になる機能を、ここから試せます。</p>
            </div>

            <div class="build-figure" aria-hidden="true">
              <div class="build-inputs">
                <span><UIcon name="i-lucide-lightbulb" class="size-5" />アイディア</span>
                <b>＋</b>
                <span><UIcon name="i-lucide-panels-top-left" class="size-5" />テンプレート</span>
              </div>
              <UIcon name="i-lucide-arrow-down" class="build-arrow size-7" />
              <div class="app-figure">
                <div class="app-title"><UIcon name="i-lucide-panels-top-left" class="size-5" />あなたのアプリ</div>
                <div class="app-fields"><span /><span /></div>
                <div class="app-action">ログイン</div>
              </div>
              <p>すぐに動く。ここから作れる。</p>
            </div>

            <div class="visual-features">
              <div v-for="highlight in highlights" :key="highlight.title" class="visual-feature">
                <UIcon :name="highlight.icon" class="size-5 shrink-0" />
                <span>{{ highlight.title }}</span>
                <span class="feature-label">{{ highlight.badge }}</span>
              </div>
            </div>
            <p class="visual-footer">つくるための土台を、ひとつに。</p>
          </aside>
        </div>
      </div>
    </UPageBody>
  </UPage>
</template>

<script setup lang="ts">
import { useRoute, useRouter, useToast, useRequestURL, ref, onMounted } from '#imports'
import type { AuthFormField, FormError, FormSubmitEvent } from '@nuxt/ui'
import { useFirebaseAuth } from 'vuefire'
import { isSignInWithEmailLink } from 'firebase/auth'

const authStore = useBakusokuAuthStore()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const url = useRequestURL()
const firebaseAuth = import.meta.client ? useFirebaseAuth() : null

const isLoading = ref(false)
const isLoadingEmailLink = ref(false)
const isLoadingGoogle = ref(false)
const loginMethod = ref(0)
const emailLinkSent = ref(false)

const loginMethods = [
  { label: 'パスワード', value: 1 },
  { label: 'メールリンク', value: 2 },
]

const loginFields: AuthFormField[] = [
  {
    name: 'email',
    type: 'email',
    label: 'メールアドレス',
    placeholder: 'メールアドレスを入力',
    required: true,
  },
  {
    name: 'password',
    type: 'password',
    label: 'パスワード',
    placeholder: 'パスワードを入力',
    required: true,
  },
]

const emailLinkFields: AuthFormField[] = [
  {
    name: 'email',
    type: 'email',
    label: 'メールアドレス',
    placeholder: 'メールアドレスを入力',
    required: true,
  },
]

const highlights = [
  {
    title: '認証フロー',
    description: 'Google・パスワード・メールリンク。ログアウト後に別方式で入り直すと見せやすいです。',
    icon: 'i-lucide-shield-check',
    badge: 'Auth',
    badgeColor: 'primary' as const,
  },
  {
    title: 'ロールとユーザー管理',
    description: 'admin ロールならサイドバーのユーザー管理で一覧・作成・編集・無効化まで確認できます。',
    icon: 'i-lucide-users-round',
    badge: 'Admin',
    badgeColor: 'success' as const,
  },
  {
    title: 'デバッグ時刻',
    description: '下部ツールバーや /debug から effectiveNow をずらせます。',
    icon: 'i-lucide-clock-3',
    badge: 'Debug',
    badgeColor: 'warning' as const,
  },
]

type LoginSchema = { email: string; password: string }
type EmailLinkSchema = { email: string }

/** メールアドレスとパスワードを検証し、フォーム用のエラーを返す。 */
function validateLogin(state: Partial<LoginSchema>): FormError[] {
  const errors: FormError[] = []
  if (!state.email) {
    errors.push({ name: 'email', message: 'メールアドレスを入力してください' })
  }
  if (!state.password) {
    errors.push({ name: 'password', message: 'パスワードを入力してください' })
  }
  return errors
}

/** フォームの入力値でメールアドレスとパスワードによるログインを実行する。 */
async function handleLogin(event: FormSubmitEvent<LoginSchema>) {
  isLoading.value = true
  try {
    await authStore.login(event.data.email, event.data.password)

    const redirect = route.query.redirect as string | undefined
    await router.push(redirect || '/')
  } catch (error) {
    console.error('ログインエラー:', error)
  } finally {
    isLoading.value = false
  }
}

/** Google ログインを実行し、結果をフォームに反映する。 */
async function handleLoginWithGoogle() {
  isLoadingGoogle.value = true
  try {
    await authStore.loginWithGoogle()
    toast.add({ title: 'ログインしました', color: 'success' })
    const redirect = route.query.redirect as string | undefined
    await router.push(redirect || '/')
  } catch (error) {
    console.error('Googleログインエラー:', error)
  } finally {
    isLoadingGoogle.value = false
  }
}

/** ログインリンクの送信先メールアドレスを検証する。 */
function validateEmailLink(state: Partial<EmailLinkSchema>): FormError[] {
  const errors: FormError[] = []
  if (!state.email) {
    errors.push({ name: 'email', message: 'メールアドレスを入力してください' })
  } else if (!state.email.includes('@')) {
    errors.push({ name: 'email', message: '有効なメールアドレスを入力してください' })
  }
  return errors
}

/** 入力されたメールアドレスにログインリンクを送信する。 */
async function handleSendEmailLink(event: FormSubmitEvent<EmailLinkSchema>) {
  isLoadingEmailLink.value = true
  emailLinkSent.value = false

  try {
    await authStore.sendEmailLink(event.data.email)
    emailLinkSent.value = true
    toast.add({
      title: 'メールを送信しました',
      description: 'メールボックスを確認して、ログインリンクをクリックしてください。',
      color: 'success',
    })
  } catch (error) {
    console.error('メールリンク送信エラー:', error)
  } finally {
    isLoadingEmailLink.value = false
  }
}

onMounted(async () => {
  if (!firebaseAuth) return

  if (isSignInWithEmailLink(firebaseAuth, url.toString())) {
    isLoading.value = true
    loginMethod.value = 2
    try {
      await authStore.signInWithEmailLink()
      toast.add({
        title: 'ログインしました',
        color: 'success',
      })
      const redirect = route.query.redirect as string | undefined
      await router.push(redirect || '/')
    } catch (error) {
      console.error('メールリンクログインエラー:', error)
      toast.add({
        title: 'ログインに失敗しました',
        description: authStore.error || 'メールリンクが無効または期限切れです。',
        color: 'error',
      })
    } finally {
      isLoading.value = false
    }
  } else {
    loginMethod.value = 1
  }
})
</script>

<style scoped>
.login-page {
  --ui-primary: #0017c1;
  --ui-bg: #fff;
  --ui-bg-elevated: #f2f2f2;
  --ui-bg-muted: #f2f2f2;
  --ui-bg-accented: #e6e6e6;
  --ui-text: #333;
  --ui-text-highlighted: #1a1a1a;
  --ui-text-muted: #666;
  --ui-text-dimmed: #666;
  --ui-text-toned: #333;
  --ui-border: #949494;
  --ui-border-accented: #666;
  color: #333;
  background: #fff;
}
.demo-visual { padding: 32px; border: 1px solid #949494; border-radius: 16px; background: #fff; color: #333; }
.visual-eyebrow { color: #0017c1; font-size: 13px; font-weight: 700; }
.visual-heading h2 { margin: 16px 0; font-size: clamp(26px, 3vw, 36px); line-height: 1.5; font-weight: 700; }
.visual-heading h2 span { color: #0017c1; }
.visual-heading p { font-size: 14px; line-height: 1.8; }
.build-figure { margin: 28px 0; padding: 24px 16px; border: 1px solid #b3b3b3; border-radius: 12px; text-align: center; }
.build-inputs { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px; }
.build-inputs span { display: flex; align-items: center; gap: 6px; padding: 8px; border: 1px solid #0017c1; border-radius: 6px; background: #e8f1fe; color: #00118f; font-size: 12px; font-weight: 700; }
.build-arrow { display: block; margin: 16px auto; color: #0017c1; }
.app-figure { max-width: 220px; margin: auto; border: 1px solid #949494; border-radius: 8px; padding: 16px; text-align: left; }
.app-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; }
.app-fields { display: grid; gap: 8px; margin: 16px 0; }
.app-fields span { height: 20px; border: 1px solid #b3b3b3; border-radius: 4px; background: #f2f2f2; }
.app-action { border-radius: 6px; background: #0017c1; color: #fff; padding: 8px; text-align: center; font-size: 12px; font-weight: 700; }
.build-figure p { margin-top: 16px; font-size: 12px; color: #666; }
.visual-features { display: grid; gap: 16px; }
.visual-feature { display: flex; align-items: center; gap: 12px; font-size: 13px; }
.visual-feature > :first-child { color: #0017c1; }
.feature-label { margin-left: auto; font-size: 11px; color: #666; }
.visual-footer { margin-top: 24px; padding-top: 16px; border-top: 1px solid #949494; font-size: 12px; color: #666; }
@media (max-width: 380px) {
  .demo-visual { padding: 20px; }
  .build-figure { padding: 20px 10px; }
}
</style>
