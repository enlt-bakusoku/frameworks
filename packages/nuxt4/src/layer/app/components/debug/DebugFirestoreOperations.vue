<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-database" />
          <span class="font-semibold">Firestore 操作</span>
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
      フレームワーク経由の getDoc / setDoc / getDocs がここに表示されます。
    </div>
    <ul v-else class="max-h-64 space-y-2 overflow-y-auto text-xs">
      <li
        v-for="entry in entries"
        :key="entry.id"
        class="rounded border border-gray-200 p-2 dark:border-gray-800"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-semibold">{{ entry.operation }}</span>
          <span class="truncate">{{ entry.path }}</span>
          <span v-if="entry.durationMs != null" class="text-gray-500">
            {{ entry.durationMs }}ms
          </span>
          <span class="ml-auto text-[10px] text-gray-400">{{ formatDebugTime(entry.at) }}</span>
        </div>
        <p v-if="entry.detail" class="text-gray-500">{{ entry.detail }}</p>
        <p v-if="entry.error" class="text-red-600 dark:text-red-400">{{ entry.error }}</p>
      </li>
    </ul>
  </UCard>
</template>

<script setup lang="ts">
import type { DebugFirestoreEntry } from '../../stores/debug'
import { formatDebugTime } from '../../utils/debug-format'
defineProps<{ entries: readonly DebugFirestoreEntry[] }>()
const emit = defineEmits<{ clear: [] }>()
</script>
