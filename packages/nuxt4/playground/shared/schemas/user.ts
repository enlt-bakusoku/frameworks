/**
 * ユーザー関連のバリデーションスキーマ（Standard Schema 準拠）
 */
import { createUserSchema as bakusokuCreateUserSchema } from '#bakusoku/user-schemas-base'
import { z } from 'zod'

export const createUserSchema = bakusokuCreateUserSchema.extend({
  role: z
    .enum(['admin', 'approver', 'user'], {
      error: 'role は admin / approver / user のいずれかを指定してください。',
    })
    .default('user'),
  test: z
    .string()
    .max(100, 'test は100文字以内で入力してください。')
    .optional(),
})

export const updateUserSchema = createUserSchema.partial().extend({
  /** Firebase Auth の disabled と Firestore users.disabled を同時に更新する */
  disabled: z.boolean().optional(),
})

export type CreateUserInput = z.infer<typeof createUserSchema>
export type UpdateUserInput = z.infer<typeof updateUserSchema>
