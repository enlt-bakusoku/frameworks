/** タスク ID。英小文字で始まり、英小文字・数字・ハイフン。末尾のハイフンは不可。 */
const TASK_ID = /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** マイグレーション ID。先頭の数字を許す。Firestore の文書 ID に使う。 */
const MIGRATION_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** Cloud Scheduler の関数名は `schedule-<id>`。関数 ID は 63 文字まで。 */
const SCHEDULE_FUNCTION_PREFIX = 'schedule-';
const MAX_FUNCTION_ID_LENGTH = 63;
const MAX_SCHEDULE_ID_LENGTH = MAX_FUNCTION_ID_LENGTH - SCHEDULE_FUNCTION_PREFIX.length;
const SCHEDULE_ID = new RegExp(
  `^[a-z](?:[a-z0-9-]{0,${MAX_SCHEDULE_ID_LENGTH - 2}}[a-z0-9])?$`,
);

const FIELD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const MAX_TEXT_LENGTH = 500;

/** Cloud Tasks が受け付ける予約の上限。 */
export const MAX_SCHEDULE_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;

/** Cloud Tasks のタスク ID。台帳の文書 ID にも使う。 */
const CLOUD_TASK_ID = /^[A-Za-z0-9_-]{1,500}$/;

export type TaskFieldType = 'text' | 'select' | 'user';

export interface TaskFieldOption {
  value: string;
  label: string;
}

/**
 * 管理画面の入力欄。
 * `select` は `options` から選ぶ。`user` はユーザー一覧から選ぶ。`text` は自由入力。
 * `required` を省くと必須。
 */
export interface TaskField {
  key: string;
  label: string;
  type: TaskFieldType;
  required?: boolean;
  placeholder?: string;
  options?: readonly TaskFieldOption[];
}

/** カタログのタスク。id、name、description、fields、schema を持つ。 */
export interface TaskCatalogEntry<T = unknown> {
  id: string;
  name: string;
  description: string;
  fields?: readonly TaskField[];
  schema?: { parse(input: unknown): T };
}

export interface MigrationCatalogEntry {
  id: string;
  name: string;
  description: string;
  /** true のときハンドラに rollback が必要。範囲を戻すときは対象のすべてが true。 */
  reversible?: boolean;
}

export interface TaskFieldSummary {
  key: string;
  label: string;
  type: TaskFieldType;
  required: boolean;
  placeholder: string;
  options: { value: string; label: string }[];
}

export interface TaskSummary {
  id: string;
  name: string;
  description: string;
  fields: TaskFieldSummary[];
}

export interface MigrationSummary {
  id: string;
  name: string;
  description: string;
  reversible: boolean;
}

export interface ScheduleRegistrationSummary {
  id: string;
  taskId: string;
}

/** 管理画面に出す周期。id、schedule、timeZone、registrations を持つ。 */
export interface ScheduleSummary {
  id: string;
  schedule: string;
  timeZone: string;
  registrations: ScheduleRegistrationSummary[];
}

export class TaskRunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaskRunError';
  }
}

/** Cloud Tasks で使用できる ID の長さと文字種を検証する。 */
export function assertCloudTaskId(id: string): void {
  if (!CLOUD_TASK_ID.test(id)) {
    throw new Error(
      `Task id ${id} must be 1 to 500 characters of letters, digits, underscores, and hyphens`,
    );
  }
}

/** タスク定義の ID が所定の書式に従っているか検証する。 */
export function assertTaskId(taskId: string): void {
  if (!TASK_ID.test(taskId)) {
    throw new Error(
      `Task id ${taskId} must be lowercase letters, digits, and hyphens, start with a letter, and not end with a hyphen`,
    );
  }
}

/** マイグレーション定義の ID が所定の書式に従っているか検証する。 */
export function assertMigrationId(migrationId: string): void {
  if (!MIGRATION_ID.test(migrationId)) {
    throw new Error(
      `Migration id ${migrationId} must be lowercase letters, digits, and hyphens, and not end with a hyphen`,
    );
  }
}

/** スケジュール定義の ID が所定の書式に従っているか検証する。 */
export function assertScheduleId(scheduleId: string): void {
  if (!SCHEDULE_ID.test(scheduleId)) {
    throw new Error(
      `Schedule id ${scheduleId} must be lowercase letters, digits, and hyphens, start with a letter, and fit in ${SCHEDULE_FUNCTION_PREFIX}<id>`,
    );
  }
}

/** タスクの入力項目名の重複と項目ごとの設定を検証する。 */
export function assertTaskFields(task: Pick<TaskCatalogEntry, 'id' | 'fields'>): void {
  const seen = new Set<string>();
  for (const field of task.fields ?? []) {
    if (!FIELD_KEY.test(field.key)) {
      throw new Error(`Task ${task.id} field ${field.key} has an invalid key`);
    }
    if (seen.has(field.key)) {
      throw new Error(`Task ${task.id} has a duplicate field: ${field.key}`);
    }
    seen.add(field.key);
    if (!field.label.trim()) {
      throw new Error(`Task ${task.id} field ${field.key} needs a label`);
    }
    if (field.type !== 'text' && field.type !== 'select' && field.type !== 'user') {
      throw new Error(`Task ${task.id} field ${field.key} has an unknown type`);
    }
    if (field.type === 'select') {
      assertSelectOptions(task.id, field);
    }
  }
}

/** タスクの定義を管理画面に返す一覧情報に変換する。 */
export function summarizeTasks(tasks: readonly TaskCatalogEntry[]): TaskSummary[] {
  return tasks.map((task) => ({
    id: task.id,
    name: task.name,
    description: task.description,
    fields: (task.fields ?? []).map(summarizeField),
  }));
}

/** マイグレーションの定義を管理画面に返す一覧情報に変換する。 */
export function summarizeMigrations(migrations: readonly MigrationCatalogEntry[]): MigrationSummary[] {
  return migrations.map((migration) => ({
    id: migration.id,
    name: migration.name,
    description: migration.description,
    reversible: migration.reversible === true,
  }));
}

/** スケジュールの定義から対象タスクに関連する一覧情報を作る。 */
export function summarizeSchedules(
  definitions: readonly {
    id: string;
    schedule: string;
    timeZone: string;
    tasks?: readonly { id: string; taskId: string }[];
  }[],
): ScheduleSummary[] {
  return definitions.map((definition) => ({
    id: definition.id,
    schedule: definition.schedule,
    timeZone: definition.timeZone,
    registrations: (definition.tasks ?? []).map((task) => ({
      id: task.id,
      taskId: task.taskId,
    })),
  }));
}

export interface PreparedTaskRun<T = unknown> {
  executionId: string;
  taskType: string;
  data: T;
  /** 省略は即時実行。 */
  scheduleTime?: Date;
}

/**
 * 管理画面の本文を、カタログの入力欄とスキーマで検証する。
 * 実行 ID は呼び出し側が操作ごとに発行する。
 */
export function prepareTaskRun(
  tasks: readonly TaskCatalogEntry[],
  body: unknown,
  now = new Date(),
): PreparedTaskRun {
  if (typeof body !== 'object' || body === null) {
    throw new TaskRunError('本文が必要です。');
  }
  const record = body as {
    executionId?: unknown;
    taskType?: unknown;
    data?: unknown;
    scheduleTime?: unknown;
  };
  const executionId = typeof record.executionId === 'string' ? record.executionId.trim() : '';
  if (!executionId) {
    throw new TaskRunError('実行IDが必要です。');
  }
  try {
    assertCloudTaskId(executionId);
  } catch {
    throw new TaskRunError('実行IDの形式が正しくありません。');
  }
  const taskType = typeof record.taskType === 'string' ? record.taskType.trim() : '';
  if (!taskType) {
    throw new TaskRunError('タスクの種別が必要です。');
  }
  let task: TaskCatalogEntry | undefined;
  try {
    assertTaskId(taskType);
    task = tasks.find((item) => item.id === taskType);
  } catch {
    throw new TaskRunError('タスクの種別の形式が正しくありません。');
  }
  if (!task) {
    throw new TaskRunError(`タスク ${taskType} は登録されていません。`);
  }
  return {
    executionId,
    taskType: task.id,
    data: parseTaskData(task, record.data),
    scheduleTime: readScheduleTime(record.scheduleTime, now),
  };
}

/** カタログのスキーマで引数を検証する。投入時と実行直前の両方で使う。 */
export function parseTaskData<T>(task: TaskCatalogEntry<T>, raw: unknown): T {
  const value = task.fields?.length ? readFields(task, raw) : raw === undefined ? {} : raw;
  if (!task.schema) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new TaskRunError('引数の形式が正しくありません。');
    }
    return value as T;
  }
  try {
    return task.schema.parse(value);
  } catch (error) {
    if (error instanceof TaskRunError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : '引数の形式が正しくありません。';
    throw new TaskRunError(message || '引数の形式が正しくありません。');
  }
}

/** 指定された実行時刻が現在から 30 日を超えて先でないか検証する。 */
export function assertScheduleWindow(scheduleTime: Date | undefined, now = Date.now()): void {
  if (!scheduleTime) {
    return;
  }
  if (scheduleTime.getTime() - now > MAX_SCHEDULE_AHEAD_MS) {
    throw new RangeError('Tasks can be scheduled up to 30 days in advance');
  }
}

/** 入力フォームに必要な項目情報を定義から取り出す。 */
function summarizeField(field: TaskField): TaskFieldSummary {
  return {
    key: field.key,
    label: field.label,
    type: field.type,
    required: field.required !== false,
    placeholder: field.placeholder ?? '',
    options: field.type === 'select'
      ? (field.options ?? []).map((option) => ({ value: option.value, label: option.label }))
      : [],
  };
}

/** 選択式の入力項目に設定された選択肢を検証する。 */
function assertSelectOptions(taskId: string, field: TaskField): void {
  const options = field.options ?? [];
  if (options.length === 0) {
    throw new Error(`Task ${taskId} field ${field.key} needs options`);
  }
  const seen = new Set<string>();
  for (const option of options) {
    if (!option.value.trim() || !option.label.trim()) {
      throw new Error(`Task ${taskId} field ${field.key} has an empty option`);
    }
    if (seen.has(option.value)) {
      throw new Error(`Task ${taskId} field ${field.key} has a duplicate option: ${option.value}`);
    }
    seen.add(option.value);
  }
}

/** 定義済みの入力項目を読み取り、検証済みの値を返す。 */
function readFields(task: TaskCatalogEntry, raw: unknown): Record<string, string> {
  const source = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
  const data: Record<string, string> = {};
  for (const field of task.fields ?? []) {
    const value = readFieldValue(field, source[field.key]);
    if (value === '') {
      continue;
    }
    data[field.key] = value;
  }
  return data;
}

/** 入力値を文字列として読み取り、必須条件と選択肢を検証する。 */
function readFieldValue(field: TaskField, raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const required = field.required !== false;
  if (!text) {
    if (required) {
      throw new TaskRunError(`${field.label}が必要です。`);
    }
    return '';
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new TaskRunError(`${field.label}が長すぎます。`);
  }
  if (field.type === 'select' && !(field.options ?? []).some((option) => option.value === text)) {
    throw new TaskRunError(`${field.label}は候補から選んでください。`);
  }
  return text;
}

/** リクエストの実行時刻を解釈して予約可能な範囲を検証する。 */
function readScheduleTime(raw: unknown, now: Date): Date | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new TaskRunError('実行時刻の形式が正しくありません。');
  }
  const scheduleTime = new Date(raw);
  if (Number.isNaN(scheduleTime.getTime())) {
    throw new TaskRunError('実行時刻の形式が正しくありません。');
  }
  if (scheduleTime.getTime() - now.getTime() > MAX_SCHEDULE_AHEAD_MS) {
    throw new TaskRunError('実行時刻は30日以内にしてください。');
  }
  return scheduleTime;
}
