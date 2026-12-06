<template>
  <div class="flex flex-col gap-6">
    <UBreadcrumb
      aria-label="パンくずリスト"
      separator-icon="i-lucide-chevron-right"
      :items="[
        { label: 'タスク管理', to: '/admin/tasks' },
        { label: task?.name || taskId },
      ]"
    />

    <div v-if="!task" class="flex justify-end">
      <UButton icon="i-lucide-refresh-cw" variant="outline" :loading="loading" @click="load">
        再読み込み
      </UButton>
    </div>

    <UAlert v-if="error" color="error" variant="soft" :title="error" />
    <UAlert v-if="notice" color="success" variant="soft" :title="notice" />

        <UCard v-if="missing">
          <p class="text-sm text-gray-500">登録されたタスクではありません。</p>
        </UCard>

        <UCard v-else-if="task">
          <template #header>
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="text-base font-semibold">概要</h2>
              <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
                <UButton icon="i-lucide-play" @click="runOpen = true">
                  実行
                </UButton>
                <UButton
                  v-if="canStop(task.latest?.status)"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-square"
                  :loading="acting === task.latest?.id"
                  @click="stopLatest"
                >
                  停止
                </UButton>
                <UButton icon="i-lucide-refresh-cw" variant="outline" :loading="loading" @click="load">
                  再読み込み
                </UButton>
              </div>
            </div>
          </template>
          <p v-if="task.description" class="mb-4 text-sm text-gray-500 dark:text-gray-400">
            {{ task.description }}
          </p>
          <dl class="grid gap-4 sm:grid-cols-2">
            <div>
              <dt class="text-sm text-gray-500">ID</dt>
              <dd class="mt-1 font-mono text-sm">{{ task.id }}</dd>
            </div>
            <div>
              <dt class="text-sm text-gray-500">最新の状態</dt>
              <dd class="mt-1">
                <UBadge v-if="task.latest" :color="statusColor(task.latest.status)" variant="subtle">
                  {{ statusLabel(task.latest.status) }}
                </UBadge>
                <span v-else class="text-sm text-gray-500">未実行</span>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-gray-500">引数</dt>
              <dd class="mt-1">
                <div v-if="task.fields.length > 0" class="flex flex-wrap gap-1">
                  <UBadge
                    v-for="field in task.fields"
                    :key="field.key"
                    color="neutral"
                    variant="subtle"
                    size="sm"
                  >
                    {{ field.label }}
                  </UBadge>
                </div>
                <span v-else class="text-sm text-gray-500">なし</span>
              </dd>
            </div>
            <div>
              <dt class="text-sm text-gray-500">スケジュール</dt>
              <dd class="mt-1">
                <div v-if="task.schedules.length > 0" class="flex flex-col gap-2">
                  <div v-for="item in task.schedules" :key="`${item.id}-${item.registrationId}`">
                    <p class="font-mono text-sm">{{ item.schedule }}</p>
                    <p class="text-xs text-gray-500">{{ item.timeZone }} · 周期 {{ item.id }}</p>
                  </div>
                </div>
                <span v-else class="text-sm text-gray-500">なし</span>
              </dd>
            </div>
          </dl>
        </UCard>

        <AdminExecutionHistory
          v-if="task"
          :rows="executions"
          :loading="loading && !historyReady"
          subject-label="タスク"
          :show-subject="false"
          show-schedule
          :acting="acting"
          @cancel="cancelExecution"
        />

    <TaskRunDialog v-model:open="runOpen" :task="task" @done="onRan" />
  </div>
</template>

<script setup lang="ts">
import AdminExecutionHistory from '../../../components/admin/AdminExecutionHistory.vue'
import TaskRunDialog from '../../../components/admin/TaskRunDialog.vue'
import { statusColor, statusLabel } from '../../../utils/admin-execution'
import { isExecutionActive, useExecutionRefresh } from '../../../utils/execution-refresh'
import { useDashboardHeading } from '../../../utils/dashboard-heading'
import type { TaskRunTarget } from '../../../utils/task-run'
import { computed, navigateTo, ref, useRoute, useRuntimeConfig, watch } from '#imports'

definePageMeta({
  layout: 'dashboard',
  middleware: ['authenticated', 'admin'],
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
type ExecutionRow = {
  id: string
  name: string
  status: string
  source: string
  actorUid: string
  scheduleTime: string
  startedAt: string
  endedAt: string
  attempts: number
  error: string
  message: string
}

const runtimeConfig = useRuntimeConfig()
const route = useRoute()
const taskId = computed(() => String(route.params.id || ''))

const loading = ref(true)
const acting = ref('')
const error = ref('')
const notice = ref('')
const historyReady = ref(false)
const task = ref<TaskRow | null>(null)
const missing = ref(false)
const executions = ref<ExecutionRow[]>([])
const runOpen = ref(false)

useDashboardHeading(computed(() => ({
  title: task.value?.name || 'タスク',
})))

/** 実行の状態から取り消し操作を表示できるか判定する。 */
function canStop(status?: string) {
  return status === 'pending' || status === 'accepted'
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
  () => awaitingStatus.value || isExecutionActive(task.value?.latest?.status)
    || executions.value.some(row => isExecutionActive(row.status)),
  readTasks,
)

if (!tasksEnabled) await navigateTo('/')

watch(taskId, () => {
  awaitingStatus.value = false
  task.value = null
  executions.value = []
  missing.value = false
  historyReady.value = false
  void load()
})

/** タスクの定義と実行履歴を取得する。 */
async function readTasks(background: boolean, isCurrent: () => boolean) {
  const id = taskId.value
  if (!id) return
  if (!background) {
    loading.value = true
    error.value = ''
  }
  try {
    const [catalogResult, historyResult] = await Promise.allSettled([
      $fetch<{ data?: { tasks?: TaskRow[], latestAvailable?: boolean } }>('/api/tasks'),
      $fetch<{ data?: ExecutionRow[] }>('/api/tasks/executions', { query: { kind: 'task', subjectId: id } }),
    ])
    if (!isCurrent() || taskId.value !== id) return
    if (!background || historyResult.status === 'fulfilled') historyReady.value = historyResult.status === 'fulfilled'
    if (catalogResult.status === 'fulfilled') {
      const item = catalogResult.value.data?.tasks?.find(item => item.id === id)
      task.value = item && catalogResult.value.data?.latestAvailable === false
        ? { ...item, latest: task.value?.latest ?? null }
        : item ?? null
      missing.value = task.value === null
    }
    if (historyResult.status === 'fulfilled') {
      executions.value = historyResult.value.data ?? []
      awaitingStatus.value = false
    }
    const failed = [catalogResult, historyResult].find(result => result.status === 'rejected')
    if (!background && failed?.status === 'rejected') {
      error.value = messageOf(failed.reason)
    }
  } finally {
    if (!background && isCurrent() && taskId.value === id) loading.value = false
  }
}

/** タスク実行の受付結果を表示し、画面を再読み込みする。 */
async function onRan(message: string) {
  awaitingStatus.value = true
  notice.value = message
  await load()
}

/** 直近のタスク実行の取り消しを依頼する。 */
async function stopLatest() {
  const executionId = task.value?.latest?.id
  if (!executionId) return
  await cancelExecution(executionId)
}

/** 指定した実行の取り消しを API に依頼し、画面を更新する。 */
async function cancelExecution(id: string) {
  acting.value = id
  error.value = ''
  notice.value = ''
  try {
    await $fetch('/api/tasks/executions/cancel', { method: 'POST', body: { executionId: id } })
    notice.value = '実行を停止しました。'
    await load()
  } catch (err) {
    error.value = messageOf(err)
  } finally {
    acting.value = ''
  }
}
</script>
