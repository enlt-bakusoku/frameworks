<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-bug" />
          <span class="font-semibold">エラーログ</span>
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
      捕捉されたエラーはまだありません。
    </div>
    <ul v-else class="max-h-72 space-y-2 overflow-y-auto text-xs">
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="rounded border border-red-200 p-2 dark:border-red-900"
      >
        <div class="flex justify-between gap-2">
          <span class="font-medium text-red-700 dark:text-red-300">{{ entry.message }}</span>
          <span class="shrink-0 text-[10px] text-gray-400">{{ formatDebugTime(entry.at) }}</span>
        </div>
        <p v-if="entry.source" class="text-gray-500">{{ entry.source }}</p>
        <details v-if="entry.stack" class="mt-1">
          <summary class="cursor-pointer text-gray-500">stack</summary>
          <pre class="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-gray-50 p-2 dark:bg-gray-950">{{ entry.stack }}</pre>
        </details>
      </li>
    </ul>
  </UCard>
</template>

<script setup lang="ts">
import type { DebugErrorEntry } from '../../stores/debug'
import { formatDebugTime } from '../../utils/debug-format'
defineProps<{ entries: readonly DebugErrorEntry[] }>()
const emit = defineEmits<{ clear: [] }>()
</script>
