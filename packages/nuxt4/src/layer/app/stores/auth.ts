import {
  EmailAuthProvider,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signInWithPopup,
  GoogleAuthProvider,
} from 'firebase/auth'
import type { User, UserCredential } from 'firebase/auth'
import type { ActionCodeSettings } from 'firebase/auth'
import type { FirebaseApp } from 'firebase/app'
import { doc, getDoc } from 'firebase/firestore'
import { useFirebaseAuth } from 'vuefire'
import { mapAuthError } from '../utils/map-auth-error'
import { withFirestoreDebug } from '../utils/debug-firestore'
import { resolveFirestore } from '../utils/resolve-firestore'
import { createOwnProfile } from '../utils/create-own-profile'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { useNuxtApp } from 'nuxt/app'

/** 認証ストアが要求するプロフィールの最小形 */
export interface BakusokuAuthProfile {
  uid: string
  role?: string
  email?: string
  displayName?: string
  /** Firestore の表示用。ログイン拒否そのものは Firebase Auth の disabled が行う */
  disabled?: boolean
  /** 管理者による削除が始まり、Auth またはプロフィールの削除が残っている状態 */
  deletionPending?: boolean
}

/**
 * フレームワーク提供の認証 Pinia ストア
 */
export const useBakusokuAuthStore = defineStore('bakusoku-auth', () => {
  // ユーザー情報
  const user = ref<BakusokuAuthProfile | null>(null)
  // エラー情報
  const error = ref<string | null>(null)
  let activeSignIns = 0
  const nuxtApp = useNuxtApp()

  // VueFireのuseFirebaseAuth()取得（server は $firebaseAuth を fetchUserData で参照）
  const firebaseAuth = import.meta.client ? useFirebaseAuth() : null
  const firestore = resolveFirestore()
  const logger = useBakusokuLogger('auth')

  logger.debug('firestore ready', {
    side: import.meta.client ? 'client' : 'server',
    appName: (nuxtApp.$firebaseApp as FirebaseApp | undefined)?.name ?? null,
    hasFirestore: !!firestore,
  })

  /**
   * Firebase Auth ユーザーと Firestore プロフィールを同期する。
   * auth-init プラグインから呼ばれる。middleware からは呼ばない。
   */
  const setupAuthentication = async (firebaseUser: { uid: string } | null) => {
    if (!import.meta.client && firebaseUser && user.value && user.value.uid !== firebaseUser.uid) {
      throw new Error('ログイン中のユーザーと表示中のユーザーが一致しません。')
    }

    logger.debug('setupAuthentication start', {
      hasFirebaseUser: !!firebaseUser,
      hasUser: !!user.value,
    })

    if (!firebaseUser) {
      user.value = null
      error.value = null
      return null
    }
    if (activeSignIns > 0) return user.value

    // ユーザー情報がStoreされていない場合は取得
    const needsFetch = !user.value || user.value.uid !== firebaseUser.uid
    if (needsFetch) {
      error.value = null
      await fetchUserData(firebaseUser.uid)
    }

    // ユーザー情報を返す
    return user.value
  }

  /**
   * ユーザーIDを指定してFirestoreに定義しているユーザー情報を取得
   * @param uid ユーザーID
   * @returns 
   */
  const fetchUserData = async (uid: string, strict = false) => {
    const side = import.meta.client ? 'client' : 'server'
    const authFromNuxt = nuxtApp.$firebaseAuth as
      | { currentUser?: { uid?: string; getIdToken?: () => Promise<string> } | null }
      | undefined
    const authUid = authFromNuxt?.currentUser?.uid ?? firebaseAuth?.currentUser?.uid ?? null

    logger.debug('fetchUserData start', {
      side,
      uid,
      authUid,
      sameUid: authUid === uid,
      hasFirestore: !!firestore,
    })

    // firestoreが初期化されていない場合は処理を中断
    if (!firestore) {
      logger.warn('firestore missing, abort fetchUserData', { side, uid })
      if (strict) throw new Error('Firestoreが初期化されていません。')
      return null
    }

    // ID トークン取得可否（Firestore に request.auth が載るかの目安）
    const currentUser = authFromNuxt?.currentUser ?? firebaseAuth?.currentUser ?? null
    if (currentUser?.getIdToken) {
      try {
        const tokenStartedAt = Date.now()
        await currentUser.getIdToken()
        logger.debug('getIdToken ok', { side, ms: Date.now() - tokenStartedAt })
      } catch (tokenErr) {
        logger.warn('getIdToken failed', { side, tokenErr })
        if (strict) throw tokenErr
      }
    } else {
      logger.warn('no Auth currentUser before getDoc', {
        side,
        uid,
        authUid,
      })
    }

    try {
      const startedAt = Date.now()
      const userDoc = await withFirestoreDebug(
        'getDoc',
        `users/${uid}`,
        () => getDoc(doc(firestore, 'users', uid)),
        snap => `exists=${snap.exists()}`,
      )
      logger.debug('fetchUserData getDoc done', {
        side,
        uid,
        ms: Date.now() - startedAt,
        exists: userDoc.exists(),
      })
      if (firebaseAuth && firebaseAuth.currentUser?.uid !== uid) {
        if (strict) throw new Error('ログイン中のユーザーが変わりました。')
        return null
      }
      if (userDoc.exists()) {
        user.value = { ...userDoc.data(), uid } as BakusokuAuthProfile
        error.value = null
        return user.value
      } else {
        if (!strict && activeSignIns === 0) {
          user.value = null
          error.value = 'ユーザー情報が見つかりません。管理者に連絡してください。'
        }
      }
    } catch (err) {
      const e = err as { code?: string; message?: string }
      logger.error('fetchUserData getDoc failed', err, {
        side,
        uid,
        authUid,
        code: e?.code,
        message: e?.message,
      })
      if (strict) throw err
      if (activeSignIns === 0 && (!firebaseAuth || firebaseAuth.currentUser?.uid === uid)) {
        error.value = 'ユーザー情報の取得に失敗しました。'
      }
    }

    return null
  }

  const signInAndEstablish = async (signIn: () => Promise<UserCredential>) => {
    activeSignIns++
    try {
      const credential = await signIn()
      await establishSession(credential.user)
      return credential.user
    } finally {
      activeSignIns--
    }
  }

  /**
   * ログイン
   * @param email メールアドレス
   * @param password パスワード
   * @returns ユーザー
   */
  const login = async (email: string, password: string) => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    error.value = null

    try {
      return await signInAndEstablish(() => signInWithEmailAndPassword(firebaseAuth, email, password))
    } catch (err: unknown) {
      const errorMessage = mapAuthError(err as { code?: string }, 'ログインに失敗しました。', {
        'auth/user-not-found': 'ユーザーが見つかりません。',
        'auth/wrong-password': 'パスワードが正しくありません。',
        'auth/invalid-email': 'メールアドレスの形式が正しくありません。',
        'auth/user-disabled': 'このアカウントは無効化されています。',
        'auth/too-many-requests':
          'ログイン試行回数が多すぎます。しばらくしてから再度お試しください。',
      })
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * Google OAuthでログイン
   * 初回ログイン時はFirestoreにユーザードキュメントを自動作成する
   * @returns Firebase User
   */
  const loginWithGoogle = async () => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    if (!firestore) throw new Error('Firestoreが初期化されていません。')
    error.value = null

    try {
      const provider = new GoogleAuthProvider()
      return await signInAndEstablish(() => signInWithPopup(firebaseAuth, provider))
    } catch (err: unknown) {
      const errorMessage = mapAuthError(err as { code?: string }, 'Googleログインに失敗しました。', {
        'auth/popup-closed-by-user': 'ログインがキャンセルされました。',
        'auth/popup-blocked': 'ポップアップがブロックされています。ブラウザ設定を確認してください。',
        'auth/cancelled-popup-request': 'ログインがキャンセルされました。',
        'auth/account-exists-with-different-credential':
          'このメールアドレスは別の方法で登録されています。',
      })
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * ログアウト
   * @returns 
   */
  const logout = async () => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    error.value = null

    try {
      await signOut(firebaseAuth)
      user.value = null
    } catch (err: unknown) {
      const e = err as { message?: string }
      error.value = e.message || 'ログアウトに失敗しました。'
      throw new Error(error.value)
    }
  }

  /**
   * パスワード変更
   * @param newPassword 新しいパスワード
   */
  const changePassword = async (newPassword: string) => {
    const firebaseUser = firebaseAuth?.currentUser
    if (!firebaseUser) throw new Error('ログインしていません。')
    error.value = null

    try {
      await updatePassword(firebaseUser, newPassword)
    } catch (err: unknown) {
      const errorMessage = mapAuthError(err as { code?: string }, 'パスワード変更に失敗しました。', {
        'auth/weak-password': 'パスワードが弱すぎます。',
        'auth/requires-recent-login': 'セキュリティのため、再度ログインしてください。',
      })
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * 現在のパスワードで再認証したうえで、ログイン中ユーザーのパスワードを変更する
   * @param currentPassword 現在のパスワード
   * @param newPassword 新しいパスワード
   */
  const changePasswordWithCurrentPassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    error.value = null

    const firebaseUser = firebaseAuth.currentUser
    if (!firebaseUser) throw new Error('ログインしていません。')
    if (!firebaseUser.email) {
      throw new Error('メール/パスワードでログインしているアカウントのみパスワードを変更できます。')
    }

    try {
      const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword)
      await reauthenticateWithCredential(firebaseUser, credential)
      await updatePassword(firebaseUser, newPassword)
    } catch (err: unknown) {
      const errorMessage = mapAuthError(err as { code?: string }, 'パスワード変更に失敗しました。', {
        'auth/wrong-password': '現在のパスワードが正しくありません。',
        'auth/invalid-credential': '現在のパスワードが正しくありません。',
        'auth/invalid-login-credentials': '現在のパスワードが正しくありません。',
        'auth/weak-password': 'パスワードが弱すぎます。',
        'auth/requires-recent-login': 'セキュリティのため、再度ログインしてください。',
        'auth/too-many-requests':
          '試行回数が多すぎます。しばらくしてから再度お試しください。',
      })
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * メールリンク送信
   * @param email メールアドレス
   * @param actionCodeSettings アクションコード設定
   */
   const sendEmailLink = async (email: string, actionCodeSettings?: ActionCodeSettings) => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    error.value = null

    try {
      const origin =
        typeof window !== 'undefined'
          ? window.location.origin
          : (process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000')

      const defaultSettings: ActionCodeSettings = {
        url: actionCodeSettings?.url || `${origin}/login`,
        handleCodeInApp: actionCodeSettings?.handleCodeInApp ?? true,
      }

      await sendSignInLinkToEmail(firebaseAuth, email, defaultSettings)

      if (typeof window !== 'undefined') {
        window.localStorage.setItem('emailForSignIn', email)
      }
    } catch (err: unknown) {
      const errorMessage = mapAuthError(err as { code?: string }, 'メールリンクの送信に失敗しました。', {
        'auth/invalid-email': 'メールアドレスの形式が正しくありません。',
        'auth/user-disabled': 'このアカウントは無効化されています。',
        'auth/user-not-found': 'このメールアドレスで登録されているユーザーが見つかりません。',
        'auth/too-many-requests': 'リクエストが多すぎます。しばらくしてから再度お試しください。',
      })
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * メールリンクでログイン
   * @param email メールアドレス
   * @param emailLink メールリンク
   * @returns 
   */
  const signInWithEmailLinkAuth = async (email?: string, emailLink?: string) => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    error.value = null

    try {
      let emailToUse = email
      if (!emailToUse && typeof window !== 'undefined') {
        emailToUse = window.localStorage.getItem('emailForSignIn') || undefined
      }
      if (!emailToUse) throw new Error('メールアドレスが指定されていません。')

      const linkToUse = emailLink || (typeof window !== 'undefined' ? window.location.href : '')

      if (!isSignInWithEmailLink(firebaseAuth, linkToUse)) {
        throw new Error('無効なメールリンクです。')
      }

      const firebaseUser = await signInAndEstablish(() => signInWithEmailLink(firebaseAuth, emailToUse, linkToUse))

      if (typeof window !== 'undefined') {
        window.localStorage.removeItem('emailForSignIn')
      }

      return firebaseUser
    } catch (err: unknown) {
      const errorMessage = mapAuthError(
        err as { code?: string },
        'メールリンクでのログインに失敗しました。',
        {
          'auth/invalid-email': 'メールアドレスの形式が正しくありません。',
          'auth/invalid-action-code': '無効または期限切れのリンクです。',
          'auth/expired-action-code': 'リンクの有効期限が切れています。',
          'auth/user-disabled': 'このアカウントは無効化されています。',
        }
      )
      error.value = errorMessage
      throw new Error(errorMessage)
    }
  }

  /**
   * メール確認が済んだログインだけを残す。
   * 未確認なら確認メールを送ってサインアウトする。確認済みでプロフィールが無いときは本人の文書を作る。
   */
  const establishSession = async (firebaseUser: User) => {
    if (!firebaseAuth) throw new Error('Firebaseが初期化されていません。')
    if (!firebaseUser.emailVerified) {
      let deliveryFailed: unknown
      try {
        await sendEmailVerification(firebaseUser)
      } catch (deliveryError) {
        deliveryFailed = deliveryError
      }
      await signOut(firebaseAuth)
      user.value = null
      if (deliveryFailed) throw deliveryFailed
      throw new Error('確認メールを送信しました。メールのリンクを開いてからログインしてください。')
    }

    let profile = await fetchUserData(firebaseUser.uid, true)
    if (!profile) {
      if (!firestore) throw new Error('Firestoreが初期化されていません。')
      await withFirestoreDebug('createProfile', `users/${firebaseUser.uid}`, () => createOwnProfile(firestore, firebaseUser))
      profile = await fetchUserData(firebaseUser.uid, true)
    }
    if (!profile) {
      await signOut(firebaseAuth)
      throw new Error('ユーザー情報が見つかりません。管理者に連絡してください。')
    }
    if (profile.disabled === true || profile.deletionPending === true) {
      const message = profile.deletionPending === true
        ? 'このユーザーは削除待ちです。'
        : 'このアカウントは無効化されています。'
      await signOut(firebaseAuth)
      user.value = null
      throw new Error(message)
    }
  }

  /**
   * 認証状態
   * @returns 認証状態
   */
  const isAuthenticated = computed(() => user.value !== null)

  return {
    // 外部からの直接代入を防ぐ（内部 ref へは action 経由のみ書き込み）
    // readonly() は SSR hydrate で警告になるため computed にする
    user: computed(() => user.value),
    error: computed(() => error.value),
    isAuthenticated,
    setupAuthentication,
    fetchUserData,
    login,
    loginWithGoogle,
    logout,
    changePassword,
    changePasswordWithCurrentPassword,
    sendEmailLink,
    signInWithEmailLink: signInWithEmailLinkAuth,
  }
})
