/** Functions の生成済みカタログがないときに使う。 */
export function tasksCatalog() {
  return {
    tasks: [] as const,
    migrations: [] as const,
    schedules: [] as const,
  }
}
