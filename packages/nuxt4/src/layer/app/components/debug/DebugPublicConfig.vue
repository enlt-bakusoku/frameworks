<template>
  <UCard>
    <template #header>
      <div class="flex items-center gap-2">
        <UIcon name="i-lucide-sliders-horizontal" />
        <span class="font-semibold">設定値 / Feature Flags</span>
      </div>
    </template>
    <div class="max-h-72 space-y-2 overflow-y-auto text-xs">
      <div
        v-for="item in entries"
        :key="item.key"
        class="flex justify-between gap-4 border-b border-gray-100 py-1 dark:border-gray-800"
      >
        <span class="text-gray-500">{{ item.key }}</span>
        <span class="min-w-0 break-all text-right font-mono">{{ item.value }}</span>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
defineProps<{ entries: readonly { key: string, value: string }[] }>()
</script>
