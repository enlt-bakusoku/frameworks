/**
 * フレームワーク標準のユーザースキーマ（スタブ）
 * 利用側は bakusoku.userSchemas で差し替え、shared/schemas/user から #bakusoku/user-schemas-base を extend する。
 */
import { z } from 'zod'

/** 認証・Firestore 連携に必要な最小フィールド */
export const bakusokuUserCoreSchema = z.object({
  displayName: z
    .string()
    .min(1, '表示名を入力してください。')
    .trim()
    .max(100, '表示名は100文字以内で入力してください。'),
  email: z
    .string()
    .min(1, 'メールアドレスを入力してください。')
    .trim()
    .toLowerCase()
    .email('メールアドレスの形式が正しくありません。'),
  password: z
    .string()
    .min(6, 'パスワードは6文字以上で入力してください。')
    .max(128, 'パスワードは128文字以内で入力してください。'),
})

export const createUserSchema = bakusokuUserCoreSchema.extend({
  role: z.string().default('user'),
})

export const updateUserSchema = createUserSchema.partial().extend({
  /** Firebase Auth の disabled と Firestore users.disabled を同時に更新する */
  disabled: z.boolean().optional(),
})

/** パスワード変更フォーム（現在・新規・確認） */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, '現在のパスワードを入力してください。'),
    newPassword: bakusokuUserCoreSchema.shape.password,
    confirmPassword: z.string().min(1, '確認用のパスワードを入力してください。'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: '新しいパスワードが一致しません。',
    path: ['confirmPassword'],
  })

/** フレームワークが想定するユーザーの最小形（利用側で拡張可能） */
export type BakusokuUserBase = {
  uid: string
  displayName: string
  email: string
  role?: string
}

export type CreateUserInput = z.infer<typeof createUserSchema>
export type UpdateUserInput = z.infer<typeof updateUserSchema>
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>
