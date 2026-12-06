/**
 * パスワード変更フォーム用スキーマ
 *
 * フレームワークの changePasswordSchema と同等。
 * パッケージ更新後は #bakusoku/user-schemas-base から再 export してもよい。
 */
import { z } from 'zod'

const passwordField = z
  .string()
  .min(6, 'パスワードは6文字以上で入力してください。')
  .max(128, 'パスワードは128文字以内で入力してください。')

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, '現在のパスワードを入力してください。'),
    newPassword: passwordField,
    confirmPassword: z.string().min(1, '確認用のパスワードを入力してください。'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: '新しいパスワードが一致しません。',
    path: ['confirmPassword'],
  })

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>
