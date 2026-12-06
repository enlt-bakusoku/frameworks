<template>
  <BkskDemoPassword />
</template>

<script setup lang="ts">
import BkskDemoPassword from '@enlt-bakusoku/nuxt4/components/demo/DemoPassword.vue'

definePageMeta({
  middleware: 'authenticated',
})
</script>
