<template>
  <UserManagementPage />
</template>

<script setup lang="ts">
import UserManagementPage from '../../components/admin/UserManagementPage.vue'
import { useDashboardHeading } from '../../utils/dashboard-heading'

definePageMeta({
  layout: 'dashboard',
  middleware: ['authenticated', 'admin'],
})

useDashboardHeading({
  title: 'ユーザー管理',
})
</script>
