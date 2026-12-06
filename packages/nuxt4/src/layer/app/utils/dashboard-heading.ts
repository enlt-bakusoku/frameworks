import { computed, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useRoute, useState } from '#imports'

export type DashboardHeading = {
  title: string
  description?: string
}

const titleKey = 'bksk-dashboard-title'
const descriptionKey = 'bksk-dashboard-description'

/** ページの見出しをダッシュボードレイアウトに同期する。 */
export function useDashboardHeading(source: MaybeRefOrGetter<DashboardHeading>) {
  const title = useState(titleKey, () => '')
  const description = useState(descriptionKey, () => '')

  watch(() => toValue(source), (value) => {
    title.value = value.title
    description.value = value.description ?? ''
  }, { immediate: true })

  return { title, description }
}

/** ダッシュボードの見出しの共有状態を取得する。 */
export function useDashboardHeadingState() {
  const title = useState(titleKey, () => '')
  const description = useState(descriptionKey, () => '')
  return { title, description }
}

/** ダッシュボードレイアウト内かどうかを取得する。 */
export function useInDashboardLayout() {
  const route = useRoute()
  return computed(() => route.meta.layout === 'dashboard')
}
