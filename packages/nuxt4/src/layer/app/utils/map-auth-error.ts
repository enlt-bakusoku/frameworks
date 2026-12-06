/**
 * Firebase Auth エラーコードをユーザー向けメッセージに変換
 */
export function mapAuthError(
  err: { code?: string; message?: string },
  defaultMessage: string,
  map: Record<string, string>
): string {
  const code = err?.code
  return (code && map[code]) || err?.message || defaultMessage
}
