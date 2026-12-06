export interface MigrationPlanEntry {
  id: string;
  reversible?: boolean;
}

export type MigrationApplyStatus = 'absent' | 'succeeded' | 'running';

/**
 * カタログの並びがバージョンの順。
 * up は適用済みの次から targetId まで。down は targetId を残し、それより後を新しい順に戻す。
 * targetId が空の down は、適用済みをすべて戻す。
 */
export function planMigrationMove(input: {
  catalog: readonly MigrationPlanEntry[];
  states: ReadonlyMap<string, MigrationApplyStatus>;
  direction: 'up' | 'down';
  targetId: string;
}): { steps: string[] } {
  const catalog = input.catalog;
  /** 指定した版の適用状態を取得し、履歴がなければ未適用として扱う。 */
  const statusOf = (id: string): MigrationApplyStatus => input.states.get(id) ?? 'absent';
  if (catalog.some((entry) => statusOf(entry.id) === 'running')) {
    throw new TypeError('マイグレーションが実行中です。');
  }
  let head = -1;
  let broken = false;
  catalog.forEach((entry, index) => {
    if (statusOf(entry.id) !== 'succeeded') {
      return;
    }
    if (head !== index - 1) {
      broken = true;
    }
    head = index;
  });
  if (broken) {
    throw new TypeError('適用順が崩れています。カタログの先頭から連続して適用された状態だけ移動できます。');
  }
  if (input.direction === 'down') {
    const target = input.targetId === '' ? -1 : catalog.findIndex((entry) => entry.id === input.targetId);
    if (input.targetId !== '' && target < 0) {
      throw new TypeError('指定したマイグレーションがありません。');
    }
    if (head < 0) {
      throw new TypeError('適用されていないためロールバックできません。');
    }
    if (target > head) {
      throw new TypeError('まだそのバージョンまで適用されていません。');
    }
    if (target === head) {
      throw new TypeError('すでにそのバージョンです。');
    }
    const steps = catalog.slice(target + 1, head + 1).map((entry) => entry.id).reverse();
    const blocked = steps.find((id) => catalog.find((entry) => entry.id === id)?.reversible !== true);
    if (blocked) {
      throw new TypeError(`${blocked} は戻せないため、そこまでロールバックできません。`);
    }
    return { steps };
  }
  const target = catalog.findIndex((entry) => entry.id === input.targetId);
  if (target < 0) {
    throw new TypeError('指定したマイグレーションがありません。');
  }
  if (target < head) {
    throw new TypeError('指定より先まで適用済みです。戻す場合はロールバックしてください。');
  }
  if (target === head) {
    throw new TypeError('すでにそのバージョンまで適用されています。');
  }
  return { steps: catalog.slice(head + 1, target + 1).map((entry) => entry.id) };
}

/** この版の成功後に積む次の ID。範囲外と、targetId を持たない単発は null。 */
export function nextMigrationStep(
  catalogIds: readonly string[],
  currentId: string,
  direction: 'up' | 'down',
  targetId: string,
): string | null {
  const current = catalogIds.indexOf(currentId);
  if (current < 0) {
    return null;
  }
  if (direction === 'down') {
    const target = targetId === '' ? -1 : catalogIds.indexOf(targetId);
    if (targetId !== '' && target < 0) {
      return null;
    }
    const next = current - 1;
    if (next <= target) {
      return null;
    }
    return catalogIds[next] ?? null;
  }
  const target = catalogIds.indexOf(targetId);
  if (target < 0 || current >= target) {
    return null;
  }
  return catalogIds[current + 1] ?? null;
}
