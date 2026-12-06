import { collection, getDocs } from 'firebase/firestore'
import type { BakusokuAuthProfile } from './auth'
import { withFirestoreDebug } from '../utils/debug-firestore'
import { resolveFirestore } from '../utils/resolve-firestore'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useFirebaseAuth } from 'vuefire'

/**
 * フレームワーク提供のユーザー管理 Pinia ストア
 */
export const useBakusokuUserStore = defineStore('bakusoku-user', () => {
  // ユーザー一覧
  const users = ref<BakusokuAuthProfile[]>([])
  // エラー情報
  const error = ref<string | null>(null)
  const logger = useBakusokuLogger('user')
  const db = resolveFirestore()
  const auth = import.meta.client ? useFirebaseAuth() : null

  /** 特権操作を送る際に、現在の Firebase ユーザーの認証情報を添える。 */
  async function getAdminHeaders() {
    const user = auth?.currentUser
    if (!user) throw new Error('ログインが必要です。')
    return { Authorization: `Bearer ${await user.getIdToken()}` }
  }

  /**
   * ユーザー一覧を取得
   */
  const fetchUsers = async () => {
    logger.debug('fetchUsers start', { side: import.meta.client ? 'client' : 'server' })
    // firestoreが初期化されていない場合は処理を中断
    if (!db) return

    error.value = null

    try {
      const usersSnapshot = await withFirestoreDebug(
        'getDocs',
        'users',
        () => getDocs(collection(db, 'users')),
        snap => `docs=${snap.size}`,
      )
      users.value = usersSnapshot.docs.map(docSnap => ({
        uid: docSnap.id,
        ...docSnap.data(),
      })) as BakusokuAuthProfile[]
    } catch (err) {
      logger.error('ユーザー一覧の取得に失敗しました', err)
      error.value = 'ユーザー一覧の取得に失敗しました。'
    }
  }

  /**
   * ユーザーIDからユーザー情報を取得
   */
  const getUserById = (uid: string) => {
    return users.value.find(u => u.uid === uid) || null
  }

  /**
   * ユーザー情報を更新（server API 経由で Firebase Admin が実行）
   */
  const updateUser = async (
    uid: string,
    data: Partial<Omit<BakusokuAuthProfile, 'uid'>>
  ) => {
    error.value = null

    try {
      await $fetch(`/api/users/${uid}`, {
        method: 'PUT',
        headers: await getAdminHeaders(),
        body: data,
      })

      const userIndex = users.value.findIndex(u => u.uid === uid)
      if (userIndex !== -1) {
        users.value[userIndex] = {
          ...users.value[userIndex],
          ...data,
        } as BakusokuAuthProfile
      }
    } catch (err: unknown) {
      logger.error('ユーザー情報の更新に失敗しました', err)
      const errorMessage =
        (err as { data?: { message?: string }; message?: string })?.data?.message ??
        (err as Error)?.message ??
        'ユーザー情報の更新に失敗しました。'
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * ユーザーを作成（server API 経由で Firebase Admin が実行）
   */
  const createUser = async (data: Record<string, unknown> & { password: string; displayName: string; email: string }) => {
    error.value = null

    try {
      const currentUser = auth?.currentUser
      const { uid } = await $fetch<{ uid: string }>('/api/users', {
        method: 'POST',
        headers: currentUser ? await getAdminHeaders() : undefined,
        body: data,
      })

      const newUser = {
        uid,
        displayName: data.displayName,
        email: data.email,
        role: (data.role as string | undefined) ?? 'user',
        createdAt: new Date(),
        updatedAt: new Date(),
      } as BakusokuAuthProfile
      users.value.push(newUser)

      return uid
    } catch (err: unknown) {
      logger.error('ユーザーの作成に失敗しました', err)
      const errorMessage =
        (err as { data?: { message?: string }; message?: string })?.data?.message ??
        (err as Error)?.message ??
        'ユーザーの作成に失敗しました。'
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * ユーザーを削除（server API 経由で Firebase Admin が実行）
   */
  const deleteUserById = async (uid: string) => {
    error.value = null

    try {
      await $fetch(`/api/users/${uid}`, {
        method: 'DELETE',
        headers: await getAdminHeaders(),
      })

      const userIndex = users.value.findIndex(u => u.uid === uid)
      if (userIndex !== -1) {
        users.value.splice(userIndex, 1)
      }
    } catch (err: unknown) {
      logger.error('ユーザーの削除に失敗しました', err)
      const errorMessage =
        (err as { data?: { message?: string }; message?: string })?.data?.message ??
        (err as Error)?.message ??
        'ユーザーの削除に失敗しました。'
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  return {
    // 外部からの直接代入を防ぐ（action 経由のみ書き込み）
    // readonly() は SSR hydrate で警告になるため computed にする
    users: computed(() => users.value),
    error: computed(() => error.value),
    fetchUsers,
    getUserById,
    updateUser,
    createUser,
    deleteUserById,
  }
})
