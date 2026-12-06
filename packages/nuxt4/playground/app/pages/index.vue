<template>
  <BkskDemoHome />
</template>

<script setup lang="ts">
import BkskDemoHome from '@enlt-bakusoku/nuxt4/components/demo/DemoHome.vue'

definePageMeta({
  layout: 'dashboard',
  middleware: 'authenticated',
})
</script>
