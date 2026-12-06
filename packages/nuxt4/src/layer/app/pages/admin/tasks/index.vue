<template>
  <div class="flex flex-col gap-6">
    <UAlert v-if="error" color="error" variant="soft" :title="error" />
    <UAlert v-if="!latestAvailable && catalogReady" color="warning" variant="soft" title="最新の実行状態を読み込めませんでした。" />
    <UAlert v-if="notice" color="success" variant="soft" :title="notice" />

    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <template #header>
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-base font-semibold">タスク一覧</h2>
          <div class="flex shrink-0 items-center gap-2">
            <UBadge color="neutral" variant="subtle">
              {{ tasks.length }}
            </UBadge>
            <UButton icon="i-lucide-refresh-cw" size="sm" variant="outline" class="whitespace-nowrap" :loading="loading" @click="load">
              再読み込み
            </UButton>
          </div>
        </div>
      </template>
          <UTable
            :data="tasks"
            :columns="taskColumns"
            :loading="loading && !catalogReady"
            :on-select="openTask"
            empty="登録されたタスクはありません。"
          >
            <template #id-cell="{ row }">
              <p class="font-mono text-xs text-gray-500">{{ row.original.id }}</p>
            </template>
            <template #name-cell="{ row }">
              <NuxtLink :to="`/admin/tasks/${row.original.id}`" class="font-medium hover:underline">
                {{ row.original.name }}
              </NuxtLink>
            </template>
            <template #schedules-cell="{ row }">
              <div v-if="row.original.schedules.length > 0" class="flex flex-col gap-2">
                <div v-for="item in row.original.schedules" :key="`${item.id}-${item.registrationId}`">
                  <p class="font-mono text-xs">{{ item.schedule }}</p>
                  <p class="text-xs text-gray-500">{{ item.timeZone }} · {{ item.id }}</p>
                </div>
              </div>
              <span v-else class="text-sm text-gray-500">なし</span>
            </template>
            <template #latest-cell="{ row }">
              <div v-if="row.original.latest" class="flex flex-col items-start gap-1">
                <UBadge :color="statusColor(row.original.latest.status)" variant="subtle">
                  {{ statusLabel(row.original.latest.status) }}
                </UBadge>
                <p class="text-xs text-gray-500">
                  {{ formatTime(row.original.latest.endedAt || row.original.latest.startedAt || row.original.latest.scheduleTime) }}
                </p>
              </div>
              <span v-else class="text-sm text-gray-500">未実行</span>
            </template>
            <template #actions-cell="{ row }">
              <div class="flex justify-end gap-2">
                <UButton size="xs" @click="startRun(row.original)">
                  実行
                </UButton>
                <UButton
                  v-if="canStop(row.original.latest?.status)"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  :loading="acting === row.original.latest?.id"
                  @click="stopLatest(row.original)"
                >
                  停止
                </UButton>
              </div>
            </template>
          </UTable>
    </UCard>

    <TaskRunDialog v-model:open="runOpen" :task="runTarget" @done="onRan" />
  </div>
</template>

<script setup lang="ts">
import TaskRunDialog from '../../../components/admin/TaskRunDialog.vue'
import { formatTime, statusColor, statusLabel } from '../../../utils/admin-execution'
import { isExecutionActive, useExecutionRefresh } from '../../../utils/execution-refresh'
import { useDashboardHeading } from '../../../utils/dashboard-heading'
import type { TaskRunTarget } from '../../../utils/task-run'
import { navigateTo, ref, useRuntimeConfig } from '#imports'

definePageMeta({
  layout: 'dashboard',
  middleware: ['authenticated', 'admin'],
})

useDashboardHeading({
  title: 'タスク管理',
})

type TaskSchedule = {
  id: string
  schedule: string
  timeZone: string
  registrationId: string
}
type LatestExecution = {
  id: string
  status: string
  scheduleTime: string
  startedAt: string
  endedAt: string
}
type TaskRow = TaskRunTarget & {
  schedules: TaskSchedule[]
  latest: LatestExecution | null
}

const runtimeConfig = useRuntimeConfig()
const loading = ref(true)
const acting = ref('')
const error = ref('')
const notice = ref('')
const catalogReady = ref(false)
const latestAvailable = ref(true)
const tasks = ref<TaskRow[]>([])
const runOpen = ref(false)
const runTarget = ref<TaskRunTarget | null>(null)

const taskColumns = [
  { accessorKey: 'id', header: 'ID' },
  { accessorKey: 'name', header: 'タスク名' },
  { id: 'schedules', header: 'スケジュール' },
  { id: 'latest', header: '最新の状態' },
  { id: 'actions', header: '' },
]

/** 実行の状態から取り消し操作を表示できるか判定する。 */
function canStop(status?: string) {
  return status === 'pending' || status === 'accepted'
}

/** 選択したタスクの詳細画面を開く。 */
function openTask(_event: Event, row: { original: TaskRow }) {
  navigateTo(`/admin/tasks/${row.original.id}`)
}

/** 選択したタスクの実行ダイアログを開く。 */
function startRun(item: TaskRow) {
  runTarget.value = item
  runOpen.value = true
}

/** API エラーから画面表示用のメッセージを取り出す。 */
function messageOf(err: unknown) {
  if (typeof err === 'object' && err && 'data' in err) {
    const data = (err as { data?: { message?: string, statusMessage?: string } }).data
    if (data?.message) return data.message
    if (data?.statusMessage) return data.statusMessage
  }
  if (err instanceof Error) return err.message
  return '操作に失敗しました。'
}

const awaitingStatus = ref(false)
const tasksEnabled = runtimeConfig.public.tasksEnabled === true
const load = useExecutionRefresh(
  tasksEnabled,
  () => awaitingStatus.value || tasks.value.some(item => isExecutionActive(item.latest?.status)),
  readTasks,
)

if (!tasksEnabled) await navigateTo('/')

/** タスク一覧と直近の実行状態を取得する。 */
async function readTasks(background: boolean, isCurrent: () => boolean) {
  if (!background) {
    loading.value = true
    error.value = ''
  }
  try {
    const result = await $fetch<{
      data?: { latestAvailable?: boolean, tasks?: TaskRow[] }
    }>('/api/tasks')
    if (!isCurrent()) return
    latestAvailable.value = result.data?.latestAvailable !== false
    const previous = new Map(tasks.value.map(item => [item.id, item.latest]))
    tasks.value = (result.data?.tasks ?? []).map(item => latestAvailable.value
      ? item
      : { ...item, latest: previous.get(item.id) ?? null })
    if (latestAvailable.value) awaitingStatus.value = false
    catalogReady.value = true
  } catch (err) {
    if (!background && isCurrent()) error.value = messageOf(err)
  } finally {
    if (!background && isCurrent()) loading.value = false
  }
}

/** タスク実行の受付結果を表示し、画面を再読み込みする。 */
async function onRan(message: string) {
  awaitingStatus.value = true
  notice.value = message
  await load()
}

/** 直近のタスク実行の取り消しを依頼する。 */
async function stopLatest(item: TaskRow) {
  const executionId = item.latest?.id
  if (!executionId) return
  acting.value = executionId
  error.value = ''
  notice.value = ''
  try {
    await $fetch('/api/tasks/executions/cancel', { method: 'POST', body: { executionId } })
    notice.value = `${item.name}の実行を停止しました。`
    await load()
  } catch (err) {
    error.value = messageOf(err)
  } finally {
    acting.value = ''
  }
}
</script>
