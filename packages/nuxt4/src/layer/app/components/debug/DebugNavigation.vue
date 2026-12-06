<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-route" />
          <span class="font-semibold">ページ遷移履歴</span>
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
    <div v-if="route" class="mb-3 space-y-2 text-xs">
      <div class="flex justify-between gap-4">
        <span class="text-gray-500">current fullPath</span>
        <span class="truncate">{{ route.fullPath }}</span>
      </div>
      <div class="flex justify-between gap-4">
        <span class="text-gray-500">current name</span>
        <span>{{ route.name }}</span>
      </div>
    </div>
    <div v-if="!entries.length" class="text-xs text-gray-500">
      遷移履歴はまだありません。
    </div>
    <ul v-else class="max-h-64 space-y-2 overflow-y-auto text-xs">
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="rounded border border-gray-200 p-2 dark:border-gray-800"
      >
        <div class="flex justify-between gap-2">
          <span class="font-mono">{{ entry.fullPath }}</span>
          <span class="shrink-0 text-[10px] text-gray-400">{{ formatDebugTime(entry.at) }}</span>
        </div>
        <p class="text-gray-500">
          name={{ entry.name || '-' }}
          · params={{ stringifyDebugValue(entry.params) }}
          · query={{ stringifyDebugValue(entry.query) }}
        </p>
      </li>
    </ul>
  </UCard>
</template>

<script setup lang="ts">
import type { DebugNavEntry } from '../../stores/debug'
import { formatDebugTime, stringifyDebugValue } from '../../utils/debug-format'
defineProps<{
  entries: readonly DebugNavEntry[]
  route?: { fullPath: string, name: string | null }
}>()
const emit = defineEmits<{ clear: [] }>()
</script>
