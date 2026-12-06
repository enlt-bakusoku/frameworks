/** 利用者 ID と通知の種別からサンプル通知の本文を作る。 */
export function formatNotice(userId: string, kind: string): string {
  return `${userId} の ${kind} を処理した`;
}
