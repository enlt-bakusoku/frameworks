<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <UIcon name="i-lucide-clock" />
          現在時刻
        </div>
        <UBadge :color="overridden ? 'warning' : 'success'" variant="subtle" size="sm">
          {{ overridden ? 'オーバーライド' : '実時刻' }}
        </UBadge>
      </div>
    </template>

    <div class="space-y-4 text-xs">
      <div>
        <p class="text-sm text-muted">{{ dateLabel }}</p>
        <p class="font-mono text-2xl tracking-tight">{{ timeLabel }}</p>
        <p class="mt-1 text-muted">{{ offsetLabel }}</p>
      </div>

      <form class="flex flex-col gap-2 sm:flex-row" @submit.prevent="applyDraft">
        <UInput
          v-model="draft"
          type="datetime-local"
          size="sm"
          class="min-w-0 flex-1"
          aria-label="設定する日時"
        />
        <UButton type="submit" size="sm" icon="i-lucide-check">
          この日時にする
        </UButton>
      </form>

      <div class="space-y-2">
        <p class="text-muted">ずらす</p>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="step in shifts"
            :key="step.label"
            size="xs"
            variant="soft"
            color="neutral"
            @click="emit('shift', step.ms)"
          >
            {{ step.label }}
          </UButton>
        </div>
      </div>

      <div class="space-y-2">
        <p class="text-muted">日付へ移動</p>
        <div class="flex flex-wrap gap-2">
          <UButton size="xs" variant="soft" color="neutral" @click="jumpTo(startOfDay(display))">
            今日の0時
          </UButton>
          <UButton size="xs" variant="soft" color="neutral" @click="jumpTo(startOfDay(addDays(display, -1)))">
            昨日の0時
          </UButton>
          <UButton size="xs" variant="soft" color="neutral" @click="jumpTo(startOfDay(addDays(display, 1)))">
            明日の0時
          </UButton>
          <UButton size="xs" variant="soft" color="neutral" @click="jumpTo(startOfMonth(display))">
            月初
          </UButton>
          <UButton size="xs" variant="soft" color="neutral" @click="jumpTo(endOfMonth(display))">
            月末
          </UButton>
          <UButton
            size="xs"
            variant="outline"
            color="neutral"
            icon="i-lucide-rotate-ccw"
            :disabled="!overridden"
            @click="emit('reset')"
          >
            実時刻に戻す
          </UButton>
        </div>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from '#imports'

const props = defineProps<{
  now: string
  overridden: boolean
}>()

const emit = defineEmits<{
  shift: [ms: number]
  set: [iso: string]
  reset: []
}>()

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const shifts = [
  { label: '-1日', ms: -DAY },
  { label: '-1時間', ms: -HOUR },
  { label: '-10分', ms: -10 * MINUTE },
  { label: '+10分', ms: 10 * MINUTE },
  { label: '+1時間', ms: HOUR },
  { label: '+1日', ms: DAY },
]

const tick = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  if (!draft.value) {
    draft.value = toLocalInput(new Date().toISOString())
  }
  timer = setInterval(() => {
    tick.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (timer) {
    clearInterval(timer)
  }
})

const display = computed(() => {
  if (props.overridden) {
    const date = new Date(props.now)
    return Number.isNaN(date.getTime()) ? new Date(tick.value) : date
  }
  return new Date(tick.value)
})

const draft = ref('')

watch(
  () => (props.overridden ? props.now : null),
  (iso) => {
    if (iso) {
      draft.value = toLocalInput(iso)
    }
  },
  { immediate: true },
)

const dateLabel = computed(() =>
  display.value.toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }),
)

const timeLabel = computed(() =>
  display.value.toLocaleTimeString('ja-JP', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }),
)

const offsetLabel = computed(() => formatOffset(display.value.getTime() - tick.value))

/** 入力欄の日時を取り込み、デバッグ時刻に反映する。 */
function applyDraft(): void {
  if (!draft.value) {
    return
  }
  const next = new Date(draft.value)
  if (Number.isNaN(next.getTime())) {
    return
  }
  emit('set', next.toISOString())
}

/** 指定された日時をデバッグ時刻として設定する。 */
function jumpTo(date: Date): void {
  emit('set', date.toISOString())
}

/** 指定した日数だけずらした日付を作る。 */
function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/** 対象日のローカル時刻での開始時刻を作る。 */
function startOfDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

/** 対象月の初日を作る。 */
function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0)
}

/** 対象月の末日を作る。 */
function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 0, 0)
}

/** 日時をローカルの日時入力欄で使える形式に変換する。 */
function toLocalInput(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  /** 日時の各数値を二桁にそろえる。 */
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 実時刻との差を画面表示用に整形する。 */
function formatOffset(diffMs: number): string {
  if (Math.abs(diffMs) < 30_000) {
    return '実時刻と同じ'
  }
  const sign = diffMs > 0 ? '+' : '-'
  const abs = Math.abs(diffMs)
  const days = Math.floor(abs / DAY)
  const hours = Math.floor((abs % DAY) / HOUR)
  const minutes = Math.floor((abs % HOUR) / MINUTE)
  const parts: string[] = []
  if (days) {
    parts.push(`${days}日`)
  }
  if (hours) {
    parts.push(`${hours}時間`)
  }
  if (minutes || parts.length === 0) {
    parts.push(`${minutes}分`)
  }
  return `実時刻より ${sign}${parts.join('')}`
}
</script>
