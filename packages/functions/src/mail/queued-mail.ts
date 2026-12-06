/** Firestore のメールキュー。既定のコレクション名。 */
export const MAILS_COLLECTION = 'mails';

export const MAIL_DELIVERY_STATES = ['PROCESSING', 'SUCCESS', 'ERROR', 'STUB', 'UNKNOWN'] as const;

export type MailDeliveryState = (typeof MAIL_DELIVERY_STATES)[number];

/**
 * `mails` に書く文書を検証したあとの中身。
 * `id` はドキュメント ID で、フレームワークが付ける。
 */
export interface QueuedMail {
  id: string;
  from: string;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  /** true のとき、stub モードでも送信関数を呼ぶ。 */
  connectivityCheck: boolean;
  /** この配信試行の ID。送信側の重複防止キーに使う。 */
  attemptId?: string;
}

/** 送信関数が返す受理結果。`messageId` は `delivery.messageId` に残す。 */
export interface MailDeliveryResult {
  messageId?: string | null;
}

/**
 * 送信を再実行してよいかを示す失敗。
 * `rejected: true` は送信サービスが受け付けていないときだけ指定する。そのときだけ再送する。
 * 応答が失われた場合は `rejected` を付けない。結果不明として記録し、再送しない。
 */
export class RetryableMailDeliveryError extends Error {
  cause?: unknown;
  /** true のとき、送信サービスは受け付けていない。 */
  readonly rejected: boolean;

  constructor(message: string, options?: { cause?: unknown; rejected?: boolean }) {
    super(message);
    this.name = 'RetryableMailDeliveryError';
    this.cause = options?.cause;
    this.rejected = options?.rejected === true;
  }
}

/**
 * `MAIL_DELIVERY_MODE` を読む。
 * `live` は送信する。`stub` は送信しない。
 * 未設定はエミュレーターだけ stub にする。それ以外の未設定と、どちらでもない値は missing。
 */
export function resolveMailDeliveryMode(value: string | undefined): 'live' | 'stub' | 'missing' {
  const mode = value?.trim();
  if (mode === 'live' || mode === 'stub') return mode;
  if (!mode && process.env.FUNCTIONS_EMULATOR === 'true') return 'stub';
  return 'missing';
}

/** 文書が送信キューとして足りているかを見る。足りなければ undefined。 */
export function parseQueuedMail(data: object | undefined): Omit<QueuedMail, 'id'> | undefined {
  if (!data || Array.isArray(data)) {
    return undefined;
  }
  const record = data as Record<string, unknown>;
  if (typeof record.from !== 'string' || !record.from.trim()) {
    return undefined;
  }
  if (typeof record.to !== 'string' || !record.to.trim()) {
    return undefined;
  }
  if (!record.message || typeof record.message !== 'object' || Array.isArray(record.message)) {
    return undefined;
  }

  const message = record.message as Record<string, unknown>;
  const { subject, text, html } = message;
  if (typeof subject !== 'string' || !subject.trim()) {
    return undefined;
  }
  if (text !== undefined && typeof text !== 'string') {
    return undefined;
  }
  if (html !== undefined && typeof html !== 'string') {
    return undefined;
  }
  if (!text && !html) {
    return undefined;
  }

  return {
    from: record.from.trim(),
    to: record.to.trim(),
    subject,
    text: typeof text === 'string' ? text : undefined,
    html: typeof html === 'string' ? html : undefined,
    connectivityCheck: record.connectivityCheck === true,
  };
}
