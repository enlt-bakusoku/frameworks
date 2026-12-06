<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-file-text" />
          <span class="font-semibold">アプリログ</span>
          <span class="text-xs text-gray-500">({{ filteredLogs.length }})</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap gap-1">
            <UButton
              v-for="lvl in logFilterOptions"
              :key="lvl.value"
              size="xs"
              :variant="selectedLogLevel === lvl.value ? 'solid' : 'ghost'"
              :color="selectedLogLevel === lvl.value ? 'primary' : 'neutral'"
              @click="selectedLogLevel = lvl.value"
            >
              {{ lvl.label }}
            </UButton>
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
      </div>
    </template>
    <div v-if="!filteredLogs.length" class="text-xs text-gray-500">
      出力されたログはまだありません。useBakusokuLogger による出力がここに表示されます。
    </div>
    <ul v-else class="max-h-72 space-y-2 overflow-y-auto text-xs">
      <li
        v-for="entry in filteredLogs"
        :key="entry.id"
        class="rounded border border-gray-200 p-2 dark:border-gray-800"
      >
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :color="entry.level === 'error' ? 'error' : entry.level === 'warn' ? 'warning' : entry.level === 'info' ? 'info' : 'neutral'"
            variant="subtle"
            size="sm"
            class="font-mono uppercase"
          >
            {{ entry.level }}
          </UBadge>
          <span v-if="entry.tag" class="font-mono text-gray-500 dark:text-gray-400">[{{ entry.tag }}]</span>
          <span class="break-all">{{ entry.message }}</span>
          <span class="ml-auto text-[10px] text-gray-400">{{ formatDebugTime(entry.at) }}</span>
        </div>
        <p v-if="entry.error" class="mt-1 text-red-600 dark:text-red-400">{{ entry.error }}</p>
        <details v-if="entry.data !== undefined" class="mt-1">
          <summary class="cursor-pointer text-gray-500">data</summary>
          <pre class="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-gray-50 p-2 text-[10px] dark:bg-gray-950">{{ stringifyDebugValue(entry.data) }}</pre>
        </details>
      </li>
    </ul>
  </UCard>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DebugLogEntry } from '../../stores/debug'
import { formatDebugTime, stringifyDebugValue } from '../../utils/debug-format'
const props = defineProps<{ entries: readonly DebugLogEntry[] }>()
const emit = defineEmits<{ clear: [] }>()
const selectedLogLevel = ref<string>('all')
const logFilterOptions = [
  { label: 'すべて', value: 'all' },
  { label: 'debug', value: 'debug' },
  { label: 'info', value: 'info' },
  { label: 'warn', value: 'warn' },
  { label: 'error', value: 'error' },
]

const filteredLogs = computed(() => {
  if (selectedLogLevel.value === 'all') {
    return props.entries
  }
  return props.entries.filter(entry => entry.level === selectedLogLevel.value)
})
</script>
