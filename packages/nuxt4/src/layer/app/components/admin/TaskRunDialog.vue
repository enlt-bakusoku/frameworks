<template>
  <UModal
    v-model:open="open"
    :title="task?.name || 'タスクを実行'"
    :description="task?.description"
  >
    <template #body>
      <form v-if="task" class="space-y-4" @submit.prevent="runTask">
        <UAlert v-if="taskError" color="error" variant="soft" :title="taskError" />
        <UFormField
          label="実行時刻"
          name="scheduleTime"
          description="空欄はすぐに実行します。時刻はブラウザのタイムゾーンで解釈します。"
        >
          <UInput v-model="scheduleLocal" type="datetime-local" class="w-full" />
        </UFormField>
        <UFormField
          v-for="field in task.fields"
          :key="field.key"
          :label="field.label"
          :name="field.key"
          :required="field.required"
        >
          <USelect
            v-if="field.type === 'select'"
            v-model="draft[field.key]"
            :items="field.options"
            class="w-full"
          />
          <USelect
            v-else-if="field.type === 'user'"
            v-model="draft[field.key]"
            :items="userItems"
            placeholder="ユーザーを選択"
            class="w-full"
          />
          <UInput
            v-else
            v-model="draft[field.key]"
            :placeholder="field.placeholder || undefined"
            class="w-full"
          />
        </UFormField>
        <div class="flex justify-end gap-2">
          <UButton type="button" color="neutral" variant="ghost" @click="open = false">
            キャンセル
          </UButton>
          <UButton type="submit" :loading="running">
            実行
          </UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { useBakusokuUserStore } from '../../stores/user'
import type { TaskRunTarget } from '../../utils/task-run'
import { computed, ref, watch } from '#imports'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ task: TaskRunTarget | null }>()
const emit = defineEmits<{ done: [message: string] }>()

const userStore = useBakusokuUserStore()
const running = ref(false)
const taskError = ref('')
const executionId = ref('')
const scheduleLocal = ref('')
const draft = ref<Record<string, string>>({})
const userItems = computed(() => userStore.users.map(user => ({
  label: user.displayName || user.email || user.uid,
  value: user.uid,
})))

watch(() => [open.value, props.task?.id] as const, async ([isOpen]) => {
  if (!isOpen || !props.task) return
  taskError.value = ''
  executionId.value = newExecutionId(props.task.id)
  scheduleLocal.value = ''
  draft.value = {}
  for (const field of props.task.fields) {
    draft.value[field.key] = field.type === 'select' ? (field.options[0]?.value ?? '') : ''
  }
  if (props.task.fields.some(field => field.type === 'user')) {
    await userStore.fetchUsers()
  }
})

/** 指定された接頭辞を付けて実行 ID を生成する。 */
function newExecutionId(prefix: string) {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8)
  return `${prefix}_${stamp}_${rand}`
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

/** API エラーから HTTP ステータスコードを取り出す。 */
function statusCodeOf(err: unknown) {
  if (typeof err === 'object' && err && 'statusCode' in err) {
    return Number((err as { statusCode?: number }).statusCode)
  }
  if (typeof err === 'object' && err && 'status' in err) {
    return Number((err as { status?: number }).status)
  }
  return 0
}

/** 入力値と予約設定を送信し、タスク実行の受付結果を反映する。 */
async function runTask() {
  const item = props.task
  if (!item || !executionId.value) return
  running.value = true
  taskError.value = ''
  const data: Record<string, string> = {}
  for (const field of item.fields) {
    data[field.key] = draft.value[field.key] ?? ''
  }
  let scheduleTime = ''
  if (scheduleLocal.value) {
    const date = new Date(scheduleLocal.value)
    if (Number.isNaN(date.getTime())) {
      taskError.value = '実行時刻の形式が正しくありません。'
      running.value = false
      return
    }
    scheduleTime = date.toISOString()
  }
  try {
    const result = await $fetch<{ data?: { executionId?: string } }>('/api/tasks/executions', {
      method: 'POST',
      body: {
        executionId: executionId.value,
        taskType: item.id,
        data,
        ...(scheduleTime ? { scheduleTime } : {}),
      },
    })
    const acceptedId = result.data?.executionId ?? executionId.value
    open.value = false
    emit('done', `${item.name}を受け付けました。実行IDは ${acceptedId} です。`)
  } catch (err) {
    taskError.value = messageOf(err)
    if (statusCodeOf(err) === 409) {
      executionId.value = newExecutionId(item.id)
    }
  } finally {
    running.value = false
  }
}
</script>
