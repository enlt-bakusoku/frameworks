<template>
  <UCard :ui="{ body: 'p-0 sm:p-0' }">
    <template #header>
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-base font-semibold">実行履歴</h2>
        <UBadge color="neutral" variant="subtle">
          {{ rows.length }}
        </UBadge>
      </div>
    </template>

    <UTable
      :data="rows"
      :columns="columns"
      :loading="loading"
      empty="記録はありません。"
    >
      <template #name-cell="{ row }">
        <p class="font-medium">{{ row.original.name || '—' }}</p>
      </template>
      <template #id-cell="{ row }">
        <p class="max-w-56 truncate font-mono text-xs text-gray-500" :title="row.original.id">
          {{ row.original.id }}
        </p>
      </template>
      <template #direction-cell="{ row }">
        <UBadge v-if="row.original.direction === 'down'" color="warning" variant="subtle" size="sm">
          ロールバック
        </UBadge>
        <UBadge v-else color="neutral" variant="subtle" size="sm">
          実行
        </UBadge>
      </template>
      <template #status-cell="{ row }">
        <UBadge :color="statusColor(row.original.status)" variant="subtle">
          {{ statusLabel(row.original.status) }}
        </UBadge>
      </template>
      <template #source-cell="{ row }">
        <span class="text-sm">{{ sourceLabel(row.original.source) }}</span>
      </template>
      <template #actorUid-cell="{ row }">
        <p class="max-w-28 truncate font-mono text-xs text-gray-500" :title="row.original.actorUid || undefined">
          {{ row.original.actorUid || '—' }}
        </p>
      </template>
      <template #times-cell="{ row }">
        <dl class="space-y-0.5 text-xs text-gray-500">
          <div v-if="showSchedule" class="flex gap-2">
            <dt class="w-8 shrink-0">予定</dt>
            <dd>{{ formatTime(row.original.scheduleTime) }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="w-8 shrink-0">開始</dt>
            <dd>{{ formatTime(row.original.startedAt) }}</dd>
          </div>
          <div class="flex gap-2">
            <dt class="w-8 shrink-0">終了</dt>
            <dd>{{ formatTime(row.original.endedAt) }}</dd>
          </div>
        </dl>
      </template>
      <template #attempts-cell="{ row }">
        <span class="tabular-nums">{{ row.original.attempts }}</span>
      </template>
      <template #error-cell="{ row }">
        <p
          class="max-w-64 text-xs whitespace-pre-wrap"
          :class="row.original.error ? 'text-red-600 dark:text-red-400' : 'text-gray-500'"
        >
          {{ row.original.error || row.original.message || '—' }}
        </p>
      </template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end">
          <UButton
            v-if="canCancel && (row.original.status === 'pending' || row.original.status === 'accepted')"
            size="xs"
            color="neutral"
            variant="outline"
            :loading="acting === row.original.id"
            @click="emit('cancel', row.original.id)"
          >
            取消
          </UButton>
        </div>
      </template>
    </UTable>
  </UCard>
</template>

<script setup lang="ts">
import { formatTime, statusColor, statusLabel, type AdminExecutionRow } from '../../utils/admin-execution'
import { computed } from '#imports'

const props = withDefaults(defineProps<{
  rows: AdminExecutionRow[]
  loading: boolean
  subjectLabel: string
  showSubject?: boolean
  showSchedule?: boolean
  canCancel?: boolean
  acting: string
}>(), {
  showSubject: true,
  showSchedule: false,
  canCancel: true,
})

const emit = defineEmits<{
  cancel: [id: string]
}>()

const columns = computed(() => [
  { accessorKey: 'id', header: props.showSubject ? 'ID' : '実行ID' },
  ...(props.showSubject ? [
    { accessorKey: 'name', header: props.subjectLabel },
    { id: 'direction', header: '種別' },
  ] : []),
  { accessorKey: 'status', header: '状態' },
  { accessorKey: 'source', header: '起動元' },
  { accessorKey: 'actorUid', header: '操作者' },
  { id: 'times', header: '時刻' },
  { accessorKey: 'attempts', header: '試行' },
  { id: 'error', header: 'メッセージ' },
  { id: 'actions', header: '' },
])

const sourceLabels: Record<string, string> = {
  manual: '管理画面',
  schedule: '周期',
  app: 'アプリ',
}

/** 実行元を画面表示用のラベルに変換する。 */
function sourceLabel(source: string) {
  return sourceLabels[source] || source || '—'
}
</script>
