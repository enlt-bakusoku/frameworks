import type { Timestamp } from 'firebase/firestore'
import type { CreateUserInput, UpdateUserInput } from '../schemas/user.js'

export type User = {
  uid: string
  displayName: string
  email: string
  role: 'admin' | 'approver' | 'user'
  disabled?: boolean
  test?: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export type { CreateUserInput, UpdateUserInput }
