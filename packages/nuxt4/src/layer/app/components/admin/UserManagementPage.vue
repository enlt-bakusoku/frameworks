<template>
  <div class="flex flex-col gap-6">
    <div v-if="!inDashboard" class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold">ユーザー管理</h1>
      <UButton icon="i-lucide-user-plus" @click="openCreate">
        ユーザーを作成
      </UButton>
    </div>

    <UAlert
      v-if="userStore.error"
      color="error"
      variant="soft"
      :title="userStore.error"
    />

        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <div class="flex flex-col gap-3 border-b border-gray-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-gray-800">
            <UInput
              v-model="query"
              icon="i-lucide-search"
              placeholder="表示名・メール・ロール・uid"
              class="w-full sm:max-w-sm"
            />
            <div class="flex items-center justify-between gap-3">
              <p class="text-sm text-gray-500">
                {{ filteredUsers.length }} / {{ userStore.users.length }} 件
              </p>
              <UButton v-if="inDashboard" icon="i-lucide-user-plus" size="sm" @click="openCreate">
                ユーザーを作成
              </UButton>
            </div>
          </div>
          <UTable
            :data="filteredUsers"
            :columns="userColumns"
            :loading="isLoading"
            empty="該当するユーザーはいません。"
          >
            <template #displayName-cell="{ row }">
              <p class="font-medium">{{ row.original.displayName || '未設定' }}</p>
              <p class="mt-1 max-w-48 truncate font-mono text-xs text-gray-500">{{ row.original.uid }}</p>
            </template>
            <template #email-cell="{ row }">
              <p class="wrap-anywhere whitespace-normal">{{ row.original.email || '未設定' }}</p>
            </template>
            <template #role-cell="{ row }">
              <UBadge color="neutral" variant="subtle">
                {{ roleLabel(row.original.role) }}
              </UBadge>
            </template>
            <template #disabled-cell="{ row }">
              <UBadge :color="row.original.deletionPending ? 'warning' : row.original.disabled ? 'error' : 'success'" variant="subtle">
                {{ row.original.deletionPending ? '削除待ち' : row.original.disabled ? '無効' : '有効' }}
              </UBadge>
            </template>
            <template #actions-cell="{ row }">
              <div class="flex justify-end gap-2">
                <UButton v-if="row.original.deletionPending" size="xs" color="error" variant="outline" @click="askUserAction(row.original)">
                  削除を再試行
                </UButton>
                <template v-else>
                  <UButton size="xs" color="neutral" variant="outline" @click="openEdit(row.original)">
                    編集
                  </UButton>
                  <UButton
                    size="xs"
                    :color="row.original.disabled ? 'success' : 'error'"
                    variant="outline"
                    @click="askUserAction(row.original)"
                  >
                    {{ row.original.disabled ? '有効化' : '無効化' }}
                  </UButton>
                </template>
              </div>
            </template>
          </UTable>
    </UCard>

    <UModal v-model:open="createOpen" title="ユーザーを作成" description="Auth にアカウントを作り、同じ uid で Firestore にプロフィールを書きます。">
      <template #body>
        <UForm
          :schema="createUserSchema"
          :state="createState"
          class="space-y-4"
          @submit="handleCreate"
        >
          <UFormField label="メールアドレス" name="email">
            <UInput v-model="createState.email" type="email" class="w-full" />
          </UFormField>
          <UFormField label="表示名" name="displayName">
            <UInput v-model="createState.displayName" class="w-full" />
          </UFormField>
          <UFormField label="パスワード" name="password">
            <UInput v-model="createState.password" type="password" class="w-full" />
          </UFormField>
          <UFormField label="ロール" name="role">
            <USelect v-model="createState.role" :items="roleItems" class="w-full" />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" type="button" @click="createOpen = false">
              キャンセル
            </UButton>
            <UButton type="submit" :loading="isSaving">作成</UButton>
          </div>
        </UForm>
      </template>
    </UModal>

    <UModal v-model:open="editOpen" title="ユーザーを編集" description="表示名とメールは Auth と Firestore の両方、ロールは Firestore だけを更新します。">
      <template #body>
        <UForm
          :schema="editUserSchema"
          :state="editState"
          class="space-y-4"
          @submit="handleEdit"
        >
          <UFormField label="メールアドレス" name="email">
            <UInput v-model="editState.email" type="email" class="w-full" />
          </UFormField>
          <UFormField label="表示名" name="displayName">
            <UInput v-model="editState.displayName" class="w-full" />
          </UFormField>
          <UFormField label="ロール" name="role">
            <USelect v-model="editState.role" :items="roleItems" class="w-full" />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" type="button" @click="editOpen = false">
              キャンセル
            </UButton>
            <UButton type="submit" :loading="isSaving">保存</UButton>
          </div>
        </UForm>
      </template>
    </UModal>

    <UModal v-model:open="confirmOpen" :title="confirmTitle" :description="confirmDescription">
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="confirmOpen = false">
            キャンセル
          </UButton>
          <UButton :color="pendingUser?.deletionPending || pendingDisabled ? 'error' : 'success'" :loading="isSaving" @click="confirmUserAction">
            {{ pendingUser?.deletionPending ? '削除を完了する' : pendingDisabled ? '無効化する' : '有効化する' }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { useBakusokuAuthStore, type BakusokuAuthProfile } from '../../stores/auth'
import { useBakusokuUserStore } from '../../stores/user'
import { useInDashboardLayout } from '../../utils/dashboard-heading'

import type { FormSubmitEvent } from '@nuxt/ui'
import { createUserSchema, type CreateUserInput } from '#bakusoku/user-schemas'

type Role = 'admin' | 'approver' | 'user'

const roles = [
  { value: 'admin' as const, label: '管理者' },
  { value: 'approver' as const, label: '承認者' },
  { value: 'user' as const, label: '一般' },
]

const roleItems = roles.map(role => ({ label: role.label, value: role.value }))
const userColumns = [
  { accessorKey: 'displayName', header: '表示名' },
  { accessorKey: 'email', header: 'メールアドレス' },
  { accessorKey: 'role', header: 'ロール' },
  { accessorKey: 'disabled', header: '状態' },
  { id: 'actions', header: '' },
]
const editUserSchema = createUserSchema.pick({
  displayName: true,
  email: true,
  role: true,
})

const userStore = useBakusokuUserStore()
const authStore = useBakusokuAuthStore()
const toast = useToast()
const inDashboard = useInDashboardLayout()

const query = ref('')
const isLoading = ref(true)
const isSaving = ref(false)
const createOpen = ref(false)
const editOpen = ref(false)
const confirmOpen = ref(false)
const editingUid = ref('')
const pendingUser = ref<BakusokuAuthProfile | null>(null)
const pendingDisabled = ref(false)

const createState = reactive({
  email: '',
  displayName: '',
  password: '',
  role: 'user' as Role,
})

const editState = reactive({
  email: '',
  displayName: '',
  role: 'user' as Role,
})

const filteredUsers = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return userStore.users
  return userStore.users.filter(user => {
    const role = `${user.role ?? ''} ${roleLabel(user.role)}`.toLowerCase()
    return [user.displayName, user.email, user.uid, role].some(value =>
      String(value ?? '').toLowerCase().includes(keyword),
    )
  })
})

const confirmTitle = computed(() => {
  if (pendingUser.value?.deletionPending) return 'ユーザーの削除を再試行'
  return pendingDisabled.value ? 'ユーザーを無効化' : 'ユーザーを有効化'
})
const confirmDescription = computed(() => {
  const name = pendingUser.value?.displayName || pendingUser.value?.email || 'このユーザー'
  if (pendingUser.value?.deletionPending) return `${name} の削除を完了します。`
  if (!pendingDisabled.value) return `${name} を再びログインできる状態にします。`
  const self = pendingUser.value?.uid === authStore.user?.uid
  const suffix = self ? ' 自分のアカウントです。無効化すると次回からログインできません。' : ''
  return `${name} はログインできなくなります。一覧には残ります。${suffix}`
})

/** ユーザーの権限を表示用のラベルに変換する。 */
function roleLabel(role?: string) {
  return roles.find(item => item.value === role)?.label ?? (role || '未設定')
}

/** ユーザーの権限をフォームで扱う値に変換する。 */
function asRole(role?: string): Role {
  return roles.some(item => item.value === role) ? role as Role : 'user'
}

/** 作成フォームを初期化してユーザー作成ダイアログを開く。 */
function openCreate() {
  createState.email = ''
  createState.displayName = ''
  createState.password = ''
  createState.role = 'user'
  createOpen.value = true
}

/** 選択したユーザーの値で編集フォームを初期化し、ダイアログを開く。 */
function openEdit(user: BakusokuAuthProfile) {
  editingUid.value = user.uid
  editState.email = user.email ?? ''
  editState.displayName = user.displayName ?? ''
  editState.role = asRole(user.role)
  editOpen.value = true
}

/** 状態変更または削除再試行の確認ダイアログを開く。 */
function askUserAction(user: BakusokuAuthProfile) {
  pendingUser.value = user
  pendingDisabled.value = user.disabled !== true
  confirmOpen.value = true
}

/** 作成フォームの入力を送信し、ユーザーを登録する。 */
async function handleCreate(event: FormSubmitEvent<CreateUserInput>) {
  isSaving.value = true
  try {
    await userStore.createUser({
      email: event.data.email,
      displayName: event.data.displayName,
      password: event.data.password,
      role: event.data.role,
    })
    createOpen.value = false
    toast.add({ title: 'ユーザーを作成しました', color: 'success' })
  } catch (error) {
    toast.add({
      title: 'ユーザー作成に失敗しました',
      description: userStore.error ?? (error as Error).message,
      color: 'error',
    })
  } finally {
    isSaving.value = false
  }
}

/** 編集フォームの入力を送信し、ユーザーの情報を更新する。 */
async function handleEdit(event: FormSubmitEvent<Pick<CreateUserInput, 'displayName' | 'email' | 'role'>>) {
  isSaving.value = true
  try {
    await userStore.updateUser(editingUid.value, {
      email: event.data.email,
      displayName: event.data.displayName,
      role: event.data.role,
    })
    editOpen.value = false
    toast.add({ title: 'ユーザーを更新しました', color: 'success' })
  } catch (error) {
    toast.add({
      title: 'ユーザー更新に失敗しました',
      description: userStore.error ?? (error as Error).message,
      color: 'error',
    })
  } finally {
    isSaving.value = false
  }
}

/** 確認した状態変更または削除の再試行を送信する。 */
async function confirmUserAction() {
  const user = pendingUser.value
  if (!user) return
  isSaving.value = true
  try {
    if (user.deletionPending) await userStore.deleteUserById(user.uid)
    else await userStore.updateUser(user.uid, { disabled: pendingDisabled.value })
    confirmOpen.value = false
    toast.add({
      title: user.deletionPending ? 'ユーザーを削除しました' : pendingDisabled.value ? 'ユーザーを無効化しました' : 'ユーザーを有効化しました',
      color: 'success',
    })
  } catch (error) {
    toast.add({
      title: user.deletionPending ? '削除を完了できませんでした' : '状態の更新に失敗しました',
      description: userStore.error ?? (error as Error).message,
      color: 'error',
    })
  } finally {
    isSaving.value = false
  }
}

onMounted(async () => {
  await userStore.fetchUsers()
  isLoading.value = false
})
</script>
