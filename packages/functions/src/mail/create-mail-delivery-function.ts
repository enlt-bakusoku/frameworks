import { randomUUID } from 'node:crypto';
import {
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions/v2';
import { onDocumentWritten, type DocumentOptions } from 'firebase-functions/v2/firestore';
import type { MemoryOption } from 'firebase-functions/v2/options';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  MAILS_COLLECTION,
  parseQueuedMail,
  resolveMailDeliveryMode,
  RetryableMailDeliveryError,
  type MailDeliveryResult,
  type QueuedMail,
} from './queued-mail';

const DEFAULT_REGION = 'asia-northeast1';
const DEFAULT_TIMEOUT_SECONDS = 60;
const DEFAULT_MEMORY: MemoryOption = '256MiB';
const DELIVERY_GRACE_MS = 60_000;
const RECOVERY_PAGE_SIZE = 100;

export interface MailDeliveryOptions {
  /** 監視するコレクション。既定は `mails`。 */
  collection?: string;
  /** 既定以外の Firestore データベース。 */
  database?: string;
  region?: string;
  timeoutSeconds?: number;
  memory?: MemoryOption;
  /**
   * 失敗した実行を再度渡す。既定は true。
   * 再実行されるのは、未受理が分かっている `RetryableMailDeliveryError` のときだけ。
   */
  retry?: boolean;
  secrets?: DocumentOptions['secrets'];
  /**
   * `live` は送信関数を呼ぶ。`stub` は `delivery.state=STUB` を書いて終了する。
   * 省略時は環境変数 `MAIL_DELIVERY_MODE`。
   * 未設定はエミュレーターだけ stub にし、それ以外は送らず ERROR にする。
   * `connectivityCheck: true` の文書は stub でも送信関数を呼ぶ。
   */
  mode?: 'live' | 'stub' | (() => 'live' | 'stub');
}

/** 利用側が実装する送信。受理結果の `messageId` を返す。 */
export type MailSender = (mail: QueuedMail) => Promise<MailDeliveryResult | void>;

interface MailClaim {
  mail: QueuedMail;
  attemptId: string;
  previousDelivery: unknown;
}

export interface MailDeliveryRecoveryOptions extends Pick<MailDeliveryOptions, 'collection' | 'database' | 'region'> {
  /** 期限切れを確認する周期。既定は 5 分ごと。 */
  schedule?: string;
  /** 開始時刻しか持たない旧版の文書に適用する、配信関数のタイムアウト。 */
  timeoutSeconds?: number;
}

/**
 * `mails/{mailId}` の作成を監視し、`delivery` を進める。
 * 送信そのものは `send` が行う。export 名は `mails` にする。
 *
 * 送信は文書を作成したときだけ行う。
 * 例外は、`delivery.state` が `STUB` の文書に `connectivityCheck: true` を足したとき。
 *
 * `send` が `rejected: true` の `RetryableMailDeliveryError` を投げたときだけ関数を失敗させ、再実行する。
 * 応答が失われた失敗は `delivery.state=UNKNOWN` にして再送しない。
 * それ以外の失敗は `delivery.state=ERROR` とエラー名を書いて終了する。
 */
export function createMailDeliveryFunction(send: MailSender, options: MailDeliveryOptions = {}) {
  if (typeof send !== 'function') {
    throw new Error('Mail sender is required');
  }
  const collection = normalizeCollection(options.collection ?? MAILS_COLLECTION);

  const documentOptions: DocumentOptions<`${string}/{mailId}`> = {
    document: `${collection}/{mailId}`,
    region: options.region ?? DEFAULT_REGION,
    timeoutSeconds: options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS,
    memory: options.memory ?? DEFAULT_MEMORY,
    retry: options.retry ?? true,
  };
  if (options.database) {
    documentOptions.database = options.database;
  }
  if (options.secrets) {
    documentOptions.secrets = options.secrets;
  }

  const timeoutMs = (options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1000;
  return onDocumentWritten(documentOptions, async (event) => {
    const change = event.data;
    if (!change?.after?.exists) {
      return;
    }
    const { before, after } = change;
    const mailId = event.params.mailId || after.ref.id;
    const added = connectivityCheckAdded(before, after);
    if (before?.exists && !added) {
      return;
    }

    const mode = currentMode(options);
    const claim = await after.ref.firestore.runTransaction(async (tx) => {
      const current = await tx.get(after.ref);
      return claimMail(tx, current, { mailId, added, mode, timeoutMs });
    });
    if (claim === 'expired') {
      logger.warn('Mail delivery outcome is unknown', { mailId, collection });
      return;
    }
    if (!claim) {
      return;
    }
    await deliverClaim(after.ref, claim, send);
  });
}

/** 処理期限を過ぎたメールを定期的に検出し、送信結果の確認を要する状態にする。 */
export function createMailDeliveryRecoverySchedule(options: MailDeliveryRecoveryOptions = {}) {
  const collection = normalizeCollection(options.collection ?? MAILS_COLLECTION);
  const timeoutMs = (options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1000;
  return onSchedule({
    schedule: options.schedule ?? 'every 5 minutes',
    region: options.region ?? DEFAULT_REGION,
  }, async () => {
    const db = options.database ? getFirestore(options.database) : getFirestore();
    const cutoff = Date.now();
    const processing = db.collection(collection).where('delivery.state', '==', 'PROCESSING').limit(RECOVERY_PAGE_SIZE);
    let page = await processing.get();
    while (!page.empty) {
      for (const doc of page.docs) {
        if (!isDeliveryExpired(doc, cutoff, timeoutMs)) continue;
        const expired = await db.runTransaction(async (tx) => {
          const current = await tx.get(doc.ref);
          return markExpiredDelivery(tx, current, cutoff, timeoutMs);
        });
        if (expired) logger.warn('Mail delivery outcome is unknown', { mailId: doc.id, collection });
      }
      if (page.size < RECOVERY_PAGE_SIZE) return;
      page = await processing.startAfter(page.docs[page.size - 1]).get();
    }
  });
}

/** メールキューのコレクション名を整えて検証する。 */
function normalizeCollection(value: string): string {
  const collection = value.trim().replace(/^\/+|\/+$/g, '');
  if (!collection || collection.includes('/') || collection.includes('{')) {
    throw new Error(`Mail collection must be a single collection id: ${value}`);
  }
  return collection;
}

/** 現在のメール配信モードを設定から解決する。 */
function currentMode(options: MailDeliveryOptions): 'live' | 'stub' | 'missing' {
  if (typeof options.mode === 'function') {
    return options.mode() === 'live' ? 'live' : 'stub';
  }
  if (options.mode === 'live' || options.mode === 'stub') {
    return options.mode;
  }
  return resolveMailDeliveryMode(process.env.MAIL_DELIVERY_MODE);
}

/** 拡張機能の接続確認通知が今回の書き込みで追加されたか判定する。 */
function connectivityCheckAdded(
  before: DocumentSnapshot | undefined,
  after: DocumentSnapshot
): boolean {
  if (after.get('delivery.state') !== 'STUB' || after.get('connectivityCheck') !== true) {
    return false;
  }
  if (!before?.exists) {
    return true;
  }
  return before.get('connectivityCheck') !== true;
}

/** トランザクションでメールの現在の状態を確認し、配信処理を引き受ける。 */
function claimMail(
  tx: Transaction,
  current: DocumentSnapshot,
  input: { mailId: string; added: boolean; mode: 'live' | 'stub' | 'missing'; timeoutMs: number }
): MailClaim | 'expired' | undefined {
  if (!current.exists) {
    return undefined;
  }
  const ref = current.ref;
  const previousDelivery = current.get('delivery');
  if (previousDelivery?.state === 'PROCESSING') {
    return markExpiredDelivery(tx, current, Date.now(), input.timeoutMs) ? 'expired' : undefined;
  }
  // 接続確認を後から追加した場合に限り、スタブ配信済みのメールを引き受ける。
  if (input.added) {
    if (previousDelivery?.state !== 'STUB' || current.get('connectivityCheck') !== true) {
      return undefined;
    }
  } else if (previousDelivery) {
    return undefined;
  }

  const parsed = parseQueuedMail(current.data());
  const startTime = FieldValue.serverTimestamp();
  const skipSend = !parsed || input.mode === 'missing' || (!parsed.connectivityCheck && input.mode === 'stub');
  if (skipSend) {
    tx.update(ref, {
      delivery: {
        state: parsed && input.mode === 'stub' ? 'STUB' : 'ERROR',
        startTime,
        endTime: FieldValue.serverTimestamp(),
        ...(parsed && input.mode === 'stub' ? {} : {
          error: parsed ? 'MailDeliveryModeMissing' : 'InvalidQueuedMail',
        }),
      },
    });
    return undefined;
  }

  const attemptId = randomUUID();
  const expiresAt = Timestamp.fromMillis(Date.now() + input.timeoutMs + DELIVERY_GRACE_MS);
  tx.update(ref, { delivery: { state: 'PROCESSING', startTime, attemptId, expiresAt } });
  return {
    mail: { ...parsed, id: input.mailId },
    attemptId,
    previousDelivery,
  };
}

/** 旧版の文書は開始時刻に送信関数のタイムアウトを足して期限を求める。 */
function isDeliveryExpired(current: DocumentSnapshot, cutoff: number, timeoutMs: number): boolean {
  if (!current.exists || current.get('delivery.state') !== 'PROCESSING') return false;
  const deadline = current.get('delivery.expiresAt');
  if (deadline instanceof Timestamp) return deadline.toMillis() <= cutoff;
  const startTime = current.get('delivery.startTime') ?? current.updateTime;
  return startTime instanceof Timestamp && startTime.toMillis() + timeoutMs + DELIVERY_GRACE_MS <= cutoff;
}

/** 現在も処理中で期限を過ぎている場合だけ、結果不明として確定する。 */
function markExpiredDelivery(tx: Transaction, current: DocumentSnapshot, cutoff: number, timeoutMs: number): boolean {
  if (!isDeliveryExpired(current, cutoff, timeoutMs)) return false;
  tx.update(current.ref, {
    'delivery.state': 'UNKNOWN',
    'delivery.error': 'MailDeliveryOutcomeUnknown',
    'delivery.endTime': FieldValue.serverTimestamp(),
  });
  return true;
}

/** 同じ試行の所有者だけが完了や再試行を確定できるようにする。 */
async function writeDeliveryResult(ref: DocumentReference, attemptId: string, patch: Record<string, unknown>) {
  return ref.firestore.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (!current.exists || current.get('delivery.state') !== 'PROCESSING'
      || current.get('delivery.attemptId') !== attemptId) return false;
    tx.update(ref, patch);
    return true;
  });
}

/** 引き受けたメールを配信し、結果に応じてキューの状態を更新する。 */
async function deliverClaim(ref: DocumentReference, claim: MailClaim, send: MailSender): Promise<void> {
  const { mail, previousDelivery, attemptId } = claim;
  let messageId: string | null;
  try {
    messageId = messageIdFrom(await send({ ...mail, attemptId }));
  } catch (error) {
    if (isRetryableMailDeliveryError(error) && error.rejected === true) {
      // 未受理が分かっているときだけ、処理中にする前の状態へ戻して再送する。
      if (await writeDeliveryResult(ref, attemptId, { delivery: previousDelivery ?? FieldValue.delete() })) {
        logger.warn('Mail delivery will retry', { mailId: mail.id, errorName: errorNameOf(error) });
        throw error;
      }
      return;
    }
    if (isRetryableMailDeliveryError(error)) {
      logger.warn('Mail delivery outcome is unknown', { mailId: mail.id, errorName: errorNameOf(error) });
      await writeDeliveryResult(ref, attemptId, {
        'delivery.state': 'UNKNOWN',
        'delivery.error': 'MailDeliveryOutcomeUnknown',
        'delivery.endTime': FieldValue.serverTimestamp(),
      });
      return;
    }
    const errorName = errorNameOf(error);
    logger.error('Mail delivery failed', { mailId: mail.id, errorName });
    await writeDeliveryResult(ref, attemptId, {
      'delivery.state': 'ERROR',
      'delivery.error': errorName,
      'delivery.endTime': FieldValue.serverTimestamp(),
    });
    return;
  }

  await writeDeliveryResult(ref, attemptId, {
    'delivery.state': 'SUCCESS',
    'delivery.messageId': messageId,
    'delivery.endTime': FieldValue.serverTimestamp(),
  });
}

/** 配信結果からメッセージ ID を取り出し、省略時は null を返す。 */
function messageIdFrom(result: MailDeliveryResult | void): string | null {
  if (!result || typeof result !== 'object') {
    return null;
  }
  return typeof result.messageId === 'string' && result.messageId.length > 0 ? result.messageId : null;
}

/** 再試行できるメール配信エラーか判定する。 */
function isRetryableMailDeliveryError(error: unknown): error is RetryableMailDeliveryError {
  return error instanceof RetryableMailDeliveryError
    || (error instanceof Error && error.name === 'RetryableMailDeliveryError');
}

/** キューの状態に記録するエラー名を取り出す。 */
function errorNameOf(error: unknown): string {
  if (error instanceof Error && error.name) {
    return error.name;
  }
  return 'UnknownError';
}
