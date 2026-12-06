import type { QueuedMail } from '@enlt-bakusoku/functions';

/**
 * メールの送信。SES や SMTP などの実装をここに書く。
 * プロバイダが未受理と返した失敗だけ `new RetryableMailDeliveryError(message, { rejected: true })` を投げる。
 * 応答が失われた場合は `rejected` を付けない。結果不明として記録し、再送しない。
 */
export async function sendMail(_mail: QueuedMail): Promise<{ messageId: string | null }> {
  const error = new Error('Replace sendMail with the project mail sender');
  error.name = 'MailSenderNotConfigured';
  throw error;
}
