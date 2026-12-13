<template>
  <div class="flex flex-col gap-6">
    <UAlert v-if="error" color="error" variant="soft" :title="error" />
    <UAlert v-if="notice" color="success" variant="soft" :title="notice" />
    <UAlert
      v-if="migrationPlan?.recovery"
      color="warning"
      variant="soft"
      title="マイグレーション計画が停止しました"
      :description="`${migrationPlan.recovery.migrationId}（${migrationPlan.recovery.direction === 'down' ? 'ロールバック' : '実行'}）`"
    >
      <template v-if="canRunMigrations" #actions>
        <UButton color="warning" variant="outline" :disabled="!catalogReady || !!acting" @click="recoveryOpen = true">
          復旧する
        </UButton>
      </template>
    </UAlert>

    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <template #header>
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-base font-semibold">マイグレーション一覧</h2>
          <div class="flex shrink-0 items-center gap-2">
            <UBadge color="neutral" variant="subtle">
              {{ migrations.length }}
            </UBadge>
            <UButton icon="i-lucide-refresh-cw" size="sm" variant="outline" class="whitespace-nowrap" :loading="loading" @click="load">
              再読み込み
            </UButton>
          </div>
        </div>
        <p v-if="moveHint" class="mt-2 text-sm text-gray-500">
          {{ moveHint }}
        </p>
          </template>
          <UTable
            :data="migrations"
            :columns="migrationColumns"
            :loading="loading && !catalogReady"
            empty="登録されたマイグレーションはありません。"
          >
            <template #id-header>
              <span class="pl-12">ID</span>
            </template>
            <template #id-cell="{ row }">
              <div class="flex items-center gap-2">
                <span class="inline-flex w-10 shrink-0 items-center">
                  <UBadge v-if="row.original.id === headId" color="primary" variant="subtle" size="sm">
                    現在
                  </UBadge>
                </span>
                <p class="font-mono text-xs text-gray-500">{{ row.original.id }}</p>
              </div>
            </template>
            <template #name-cell="{ row }">
              <p class="font-medium">{{ row.original.name }}</p>
              <p v-if="row.original.description" class="mt-1 max-w-md text-xs text-gray-500">
                {{ row.original.description }}
              </p>
            </template>
            <template #state-cell="{ row }">
              <UBadge :color="stateColor(row.original.state)" variant="subtle">
                {{ stateLabel(row.original.state) }}
              </UBadge>
            </template>
            <template #actions-cell="{ row }">
              <UButton
                v-if="canRunMigrations && row.index > applied.head"
                size="xs"
                :disabled="!canMove"
                @click="askMove('up', row.index)"
              >
                実行
              </UButton>
              <UButton
                v-else-if="canRunMigrations && row.index > applied.lastIrreversibleIndex"
                size="xs"
                color="neutral"
                variant="outline"
                :disabled="!canMove"
                @click="askMove('down', row.index)"
              >
                ロールバック
              </UButton>
            </template>
          </UTable>
        </UCard>

        <AdminExecutionHistory
          :rows="executions"
          :loading="loading && !historyReady"
          subject-label="マイグレーション名"
          :acting="acting"
          :can-cancel="canRunMigrations"
          @cancel="cancelExecution"
        />

    <UModal v-model:open="moveOpen" :title="moveTitle" :description="moveDescription">
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="pendingMove = null">
            キャンセル
          </UButton>
          <UButton :color="pendingMove?.direction === 'down' ? 'error' : 'primary'" :loading="acting === 'up' || acting === 'down'" :disabled="!canConfirmMove" @click="confirmMove">
            {{ pendingMove?.direction === 'down' ? '戻す' : '実行する' }}
          </UButton>
        </div>
      </template>
    </UModal>
    <UModal v-if="canRunMigrations && migrationPlan?.recovery" v-model:open="recoveryOpen" title="停止したマイグレーション計画の復旧">
      <template #description>
        <p class="break-all">{{ migrationPlan.recovery.migrationId }}（実行ID {{ migrationPlan.executionId }}）</p>
        <p v-if="migrationPlan.recovery.requiresOutcome" class="mt-2">
          実データを確認し、このバージョンが現在適用されているか選んでください。途中まで変更されている場合は、先にデータを整合した状態にしてください。
        </p>
        <p v-else class="mt-2">停止した計画を終了します。残りのバージョンは一覧から改めて実行できます。</p>
      </template>
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <UButton color="neutral" variant="ghost" :disabled="!!acting" @click="recoveryOpen = false">
            キャンセル
          </UButton>
          <template v-if="migrationPlan.recovery.requiresOutcome">
            <UButton variant="outline" :disabled="!!acting" @click="confirmRecovery(false)">未適用として確定</UButton>
            <UButton :disabled="!!acting" @click="confirmRecovery(true)">適用済みとして確定</UButton>
          </template>
          <UButton v-else :disabled="!!acting" @click="confirmRecovery()">計画を終了</UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import AdminExecutionHistory from '../../components/admin/AdminExecutionHistory.vue'
import type { MigrationPlanStatus } from '@enlt-bakusoku/functions/enqueue-task'
import { isExecutionActive, useExecutionRefresh } from '../../utils/execution-refresh'
import { useDashboardHeading } from '../../utils/dashboard-heading'
import { computed, navigateTo, ref, useRuntimeConfig, useState } from '#imports'

definePageMeta({
  layout: 'dashboard',
  middleware: ['authenticated', 'admin'],
})

useDashboardHeading({
  title: 'マイグレーション管理',
})

const runtimeConfig = useRuntimeConfig()
type MigrationItem = {
  id: string
  name: string
  description: string
  reversible: boolean
  state: 'running' | 'succeeded' | 'absent'
}
type ExecutionRow = {
  id: string
  name: string
  status: string
  source: string
  actorUid: string
  startedAt: string
  endedAt: string
  attempts: number
  error: string
  message: string
}

const loading = ref(true)
const acting = ref('')
const error = ref('')
const notice = ref('')
const catalogReady = ref(false)
const canRunMigrations = ref(false)
const historyReady = ref(false)
const migrations = ref<MigrationItem[]>([])
const executions = ref<ExecutionRow[]>([])
const migrationPlan = ref<MigrationPlanStatus | null>(null)
const recoveryOpen = ref(false)
const trackedPlans = useState<{ executionIds: string[], migrationIds: string[], direction: 'up' | 'down' }[]>(
  'bakusoku-admin-migration-refresh',
  () => [],
)
const pendingMove = ref<{
  direction: 'up' | 'down'
  targetId: string
  steps: MigrationItem[]
} | null>(null)
const lastRequest = ref<{ direction: 'up' | 'down', targetId: string, executionId: string }>()
const moveOpen = computed({
  get: () => pendingMove.value !== null,
  set: (open: boolean) => {
    if (!open) pendingMove.value = null
  },
})

const migrationColumns = [
  { accessorKey: 'id', header: 'ID' },
  { accessorKey: 'name', header: '名前' },
  { id: 'state', header: '状態' },
  { id: 'actions', header: 'アクション' },
]

const applied = computed(() => {
  let head = -1
  let lastIrreversibleIndex = -1
  let broken = false
  let running = false
  migrations.value.forEach((item, index) => {
    if (item.state === 'running') running = true
    if (item.state !== 'succeeded') return
    if (head !== index - 1) broken = true
    head = index
    // ここより前の行を選ぶと、戻せない版がロールバック範囲に含まれる。
    if (!item.reversible) lastIrreversibleIndex = index
  })
  return { head, lastIrreversibleIndex, broken, running }
})

const headId = computed(() => migrations.value[applied.value.head]?.id ?? '')
const canMove = computed(() => (
  canRunMigrations.value && catalogReady.value && !loading.value && !acting.value && !migrationPlan.value && !applied.value.broken && !applied.value.running
))

const canConfirmMove = computed(() => {
  if (!canRunMigrations.value) return false
  if (canMove.value) return true
  const plan = migrationPlan.value
  const request = lastRequest.value
  return catalogReady.value && !loading.value && !acting.value && !!plan && !plan.recovery
    && plan.ownerId === request?.executionId && pendingMove.value?.direction === request.direction
    && pendingMove.value.targetId === request.targetId
})

const moveHint = computed(() => {
  if (catalogReady.value && !canRunMigrations.value) return '操作するにはマイグレーション実行権限が必要です。'
  if (migrationPlan.value?.recovery) return ''
  if (applied.value.broken) return '適用順が崩れています。先頭から連続した状態だけ移動できます。'
  if (applied.value.running) return '実行中のマイグレーションがあるため、移動できません。'
  return ''
})

const moveTitle = computed(() => pendingMove.value?.direction === 'down' ? 'マイグレーションをロールバック' : 'マイグレーションを実行')
const moveDescription = computed(() => {
  const move = pendingMove.value
  if (!move) return ''
  const names = move.steps.map(item => item.name || item.id).join('、')
  if (move.direction === 'down') {
    const target = migrations.value.find(item => item.id === move.targetId)
    const rest = target ? `${target.name || target.id} は適用したままにします。` : 'すべて未適用に戻します。'
    return `${names} をこの順で戻します。${rest}`
  }
  return `${names} をこの順で実行します。`
})

/** マイグレーションの適用状態を表示用のラベルに変換する。 */
function stateLabel(state: MigrationItem['state']) {
  if (state === 'succeeded') return '適用済み'
  if (state === 'running') return '実行中'
  return '未適用'
}

/** マイグレーションの適用状態に応じた表示色を返す。 */
function stateColor(state: MigrationItem['state']) {
  if (state === 'succeeded') return 'success'
  if (state === 'running') return 'primary'
  return 'neutral'
}

/** 指定された接頭辞を付けて実行 ID を生成する。 */
function newExecutionId(prefix: string) {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8)
  return `${prefix}_${stamp}_${rand}`
}

/** API エラーから画面表示用のメッセージを取り出す。 */
function messageOf(err: unknown) {
  if (typeof err === 'object' && err && 'data' in err) {
    const data = (err as { data?: { message?: string, statusMessage?: string } }).data
    if (data?.message) return data.message
    if (data?.statusMessage) return data.statusMessage
  }
  if (err instanceof Error) return err.message
  return '操作に失敗しました。'
}

/** API エラーから HTTP ステータスコードを取り出す。 */
function statusCodeOf(err: unknown) {
  if (typeof err === 'object' && err && 'statusCode' in err) {
    return Number((err as { statusCode?: number }).statusCode)
  }
  if (typeof err === 'object' && err && 'status' in err) {
    return Number((err as { status?: number }).status)
  }
  return 0
}

const tasksEnabled = runtimeConfig.public.tasksEnabled === true
const load = useExecutionRefresh(
  tasksEnabled,
  () => !migrationPlan.value?.recovery && (
    !!migrationPlan.value || trackedPlans.value.length > 0 || applied.value.running
    || executions.value.some(row => isExecutionActive(row.status))
  ),
  readMigrations,
)

if (!tasksEnabled) await navigateTo('/')

/** マイグレーションの適用状態と実行履歴を取得する。 */
async function readMigrations(background: boolean, isCurrent: () => boolean) {
  if (!background) {
    loading.value = true
    error.value = ''
  }
  const [catalogResult, historyResult] = await Promise.allSettled([
    $fetch<{ data?: { canRunMigrations?: boolean, migrations?: MigrationItem[], migrationStatesAvailable?: boolean, migrationPlan?: MigrationPlanStatus | null } }>('/api/tasks'),
    $fetch<{ data?: ExecutionRow[] }>('/api/tasks/executions', { query: { kind: 'migration' } }),
  ])
  if (!isCurrent()) return

  const catalog = catalogResult.status === 'fulfilled' ? catalogResult.value.data : undefined
  canRunMigrations.value = catalog?.canRunMigrations === true
  const statesAvailable = catalog !== undefined && catalog.migrationStatesAvailable !== false
  catalogReady.value = statesAvailable
  if (statesAvailable) {
    const plan = catalog.migrationPlan ?? null
    if (plan?.executionId !== migrationPlan.value?.executionId) recoveryOpen.value = false
    migrationPlan.value = plan
    migrations.value = catalog.migrations ?? []
    if (plan?.recovery) {
      trackedPlans.value = trackedPlans.value.filter(tracked => tracked.executionIds[0] !== plan.ownerId)
    }
  }
  if (historyResult.status === 'fulfilled') {
    historyReady.value = true
    executions.value = historyResult.value.data ?? []
    const statuses = new Map(executions.value.map(row => [row.id, row.status]))
    const states = new Map(migrations.value.map(row => [row.id, row.state]))
    trackedPlans.value = trackedPlans.value.filter(({ executionIds, migrationIds, direction }) => {
      const stopped = executionIds.some(id => {
        const status = statuses.get(id)
        return status === 'failed' || status === 'cancelled' || status === 'unknown'
      })
      if (stopped) return false
      // 次の版がまだキューに現れない間も、最後の版と適用状態を確認するまで更新を続ける。
      const lastId = executionIds.at(-1)
      const expectedState = direction === 'down' ? 'absent' : 'succeeded'
      return !statesAvailable || !lastId || statuses.get(lastId) !== 'succeeded'
        || migrationIds.some(id => states.get(id) !== expectedState)
    })
  } else if (!background) {
    historyReady.value = false
  }
  if (!background) {
    const failed = [catalogResult, historyResult].find(result => result.status === 'rejected')
    if (failed?.status === 'rejected') error.value = messageOf(failed.reason)
    else if (!statesAvailable) error.value = 'マイグレーションの適用状態を読み込めませんでした。'
    loading.value = false
  }
}

/** 適用またはロールバックの確認ダイアログを開く。 */
function askMove(direction: 'up' | 'down', index: number) {
  const item = migrations.value[index]
  if (!canMove.value || !item) return

  const { head, lastIrreversibleIndex } = applied.value
  if (direction === 'up' && index > head) {
    pendingMove.value = { direction, targetId: item.id, steps: migrations.value.slice(head + 1, index + 1) }
  } else if (direction === 'down' && index <= head && index > lastIrreversibleIndex) {
    // API の到達点は適用済みとして残るため、選んだ版の直前を指定する。
    pendingMove.value = {
      direction,
      targetId: migrations.value[index - 1]?.id ?? '',
      steps: migrations.value.slice(index, head + 1).reverse(),
    }
  }
}

/** 確認した方向と対象版を送信し、マイグレーションの受付結果を表示する。 */
async function confirmMove() {
  const move = pendingMove.value
  if (!move || !canConfirmMove.value) return
  acting.value = move.direction
  error.value = ''
  notice.value = ''
  const previous = lastRequest.value
  const executionId = previous?.direction === move.direction && previous.targetId === move.targetId
    ? previous.executionId
    : newExecutionId(move.direction === 'down' ? 'migrate-down' : 'migrate-up')
  lastRequest.value = { direction: move.direction, targetId: move.targetId, executionId }
  try {
    const result = await $fetch<{ data?: { executionId?: string, steps?: string[] } }>('/api/tasks/migrations', {
      method: 'POST',
      body: {
        executionId,
        targetId: move.targetId,
        direction: move.direction,
      },
    })
    const accepted = result.data?.executionId ?? executionId
    const steps = result.data?.steps ?? move.steps.map(step => step.id)
    if (!trackedPlans.value.some(plan => plan.executionIds[0] === accepted)) {
      trackedPlans.value.push({
        executionIds: steps.map((id, index) => index === 0 ? accepted : `${executionId}_${id}`),
        migrationIds: steps,
        direction: move.direction,
      })
    }
    notice.value = steps.length === 1
      ? `${migrations.value.find(item => item.id === steps[0])?.name ?? 'マイグレーション'}を受け付けました。実行IDは ${accepted} です。`
      : `${steps.length}件を順に実行します。先頭の実行IDは ${accepted} です。`
    lastRequest.value = undefined
    pendingMove.value = null
    await load()
  } catch (err) {
    error.value = messageOf(err)
    if (statusCodeOf(err) === 409) lastRequest.value = undefined
  } finally {
    acting.value = ''
  }
}

/** 確認した適用状態を API に送り、停止した計画を終了する。 */
async function confirmRecovery(applied?: boolean) {
  const plan = migrationPlan.value
  if (!canRunMigrations.value || !catalogReady.value || !plan?.recovery || acting.value) return
  acting.value = 'recovery'
  error.value = ''
  notice.value = ''
  try {
    await $fetch('/api/tasks/migrations/recovery', {
      method: 'POST',
      body: { executionId: plan.executionId, applied },
    })
    lastRequest.value = undefined
    recoveryOpen.value = false
    await load()
    notice.value = '停止した計画を終了しました。'
  } catch (err) {
    if (statusCodeOf(err) === 409) {
      recoveryOpen.value = false
      await load()
    }
    error.value = messageOf(err)
  } finally {
    acting.value = ''
  }
}

/** 指定した実行の取り消しを API に依頼し、画面を更新する。 */
async function cancelExecution(id: string) {
  if (!canRunMigrations.value) return
  acting.value = id
  error.value = ''
  try {
    await $fetch('/api/tasks/executions/cancel', { method: 'POST', body: { executionId: id } })
    await load()
  } catch (err) {
    error.value = messageOf(err)
  } finally {
    acting.value = ''
  }
}
</script>
