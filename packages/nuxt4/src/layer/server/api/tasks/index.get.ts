import { tasksCatalog } from '#bakusoku/tasks-catalog'
import { getMigrationPlanStatus, latestExecutions, listMigrationStates, subjectName, summarizeMigrations, summarizeSchedules, summarizeTasks, type MigrationCatalogEntry, type TaskCatalogEntry } from '@enlt-bakusoku/functions/enqueue-task'
import { assertTasksAdmin } from '../../utils/tasks-gateway'

/** 管理画面で利用するタスクやマイグレーションの情報を返す。 */
export default defineEventHandler(async (event) => {
  const admin = await assertTasksAdmin(event)
  const catalog = tasksCatalog() as {
    tasks?: readonly TaskCatalogEntry[]
    migrations?: readonly MigrationCatalogEntry[]
    schedules?: Parameters<typeof summarizeSchedules>[0]
  }
  const tasks = summarizeTasks(catalog.tasks ?? [])
  const migrations = summarizeMigrations(catalog.migrations ?? [])
  const migrationState = new Map<string, 'running' | 'succeeded' | 'absent'>()
  let migrationStatesAvailable = true
  let migrationPlan: Awaited<ReturnType<typeof getMigrationPlanStatus>> = null
  try {
    const [states, plan] = await Promise.all([
      listMigrationStates(migrations.map(migration => migration.id)),
      getMigrationPlanStatus(),
    ])
    migrationPlan = plan
    for (const state of states) {
      migrationState.set(state.id, state.status)
    }
  } catch {
    migrationStatesAvailable = false
  }
  const schedules = summarizeSchedules(catalog.schedules ?? [])
  let latestAvailable = true
  const latestByTask = new Map<string, Awaited<ReturnType<typeof latestExecutions>>[number]>()
  try {
    const latest = await latestExecutions('task', tasks.map(task => task.id))
    for (const row of latest) {
      latestByTask.set(row.subjectId, row)
    }
  } catch {
    latestAvailable = false
  }
  return {
    success: true,
    data: {
      canRunMigrations: admin.canRunMigrations,
      latestAvailable,
      migrationStatesAvailable,
      migrationPlan,
      tasks: tasks.map(task => {
        const latest = latestByTask.get(task.id)
        return {
          ...task,
          schedules: schedules.flatMap(schedule => schedule.registrations
            .filter(registration => registration.taskId === task.id)
            .map(registration => ({
              id: schedule.id,
              schedule: schedule.schedule,
              timeZone: schedule.timeZone,
              registrationId: registration.id,
            }))),
          latest: latest
            ? { ...latest, name: subjectName(latest, tasks, migrations) }
            : null,
        }
      }),
      migrations: migrations.map(migration => ({
        ...migration,
        state: migrationState.get(migration.id) ?? 'absent',
      })),
    },
  }
})
