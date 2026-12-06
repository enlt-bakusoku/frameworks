<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-globe" />
          <span class="font-semibold">HTTP リクエスト</span>
          <span class="text-[10px] text-gray-500">{{ entries.length }} 件</span>
        </div>
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          @click="emit('clear')"
        >
          クリア
        </UButton>
      </div>
    </template>
    <div v-if="!entries.length" class="text-xs text-gray-500">
      まだ記録がありません。`$fetch` による API 呼び出しがここに表示されます。
    </div>
    <div v-else class="max-h-[32rem] space-y-3 overflow-y-auto">
      <div
        v-for="entry in entries"
        :key="entry.id"
        class="rounded border border-gray-200 p-2 text-xs dark:border-gray-800"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-semibold">{{ entry.method }}</span>
          <span
            class="rounded px-1.5 py-0.5 text-[10px] font-medium"
            :class="statusClass(entry.status)"
          >
            {{ entry.status ?? 'ERR' }}
          </span>
          <span class="text-gray-500">{{ entry.durationMs }}ms</span>
          <span class="ml-auto text-[10px] text-gray-400">
            {{ formatDebugTime(entry.at) }}
          </span>
        </div>
        <p class="mt-1 break-all font-mono text-[11px]">{{ entry.url }}</p>
        <p v-if="entry.error" class="mt-1 text-red-600 dark:text-red-400">
          {{ entry.error }}
        </p>
        <details class="mt-2">
          <summary class="cursor-pointer text-gray-500">詳細</summary>
          <div class="mt-2 space-y-2">
            <div v-if="entry.requestHeaders">
              <p class="text-gray-500">Request headers</p>
              <pre class="overflow-x-auto rounded bg-gray-50 p-2 dark:bg-gray-950">{{ stringifyDebugValue(entry.requestHeaders) }}</pre>
            </div>
            <div v-if="entry.requestBody !== undefined">
              <p class="text-gray-500">Request body</p>
              <pre class="overflow-x-auto rounded bg-gray-50 p-2 dark:bg-gray-950">{{ stringifyDebugValue(entry.requestBody) }}</pre>
            </div>
            <div v-if="entry.responseBody !== undefined">
              <p class="text-gray-500">Response body</p>
              <pre class="overflow-x-auto rounded bg-gray-50 p-2 dark:bg-gray-950">{{ stringifyDebugValue(entry.responseBody) }}</pre>
            </div>
          </div>
        </details>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import type { DebugHttpEntry } from '../../stores/debug'
import { formatDebugTime, stringifyDebugValue } from '../../utils/debug-format'
defineProps<{ entries: readonly DebugHttpEntry[] }>()
const emit = defineEmits<{ clear: [] }>()
/** HTTP ステータスに応じた表示クラスを返す。 */
function statusClass(status: number | null): string {
  if (status == null) {
    return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  }
  if (status >= 200 && status < 300) {
    return 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
  }
  if (status >= 400) {
    return 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
  }
  return 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
}
</script>
