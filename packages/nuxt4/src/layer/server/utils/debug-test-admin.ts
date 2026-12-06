import { FieldValue, type Firestore } from 'firebase-admin/firestore'

/** 確認済みの本人のプロフィールだけを指定したロールに変更する。 */
export async function setDebugUserRole(db: Firestore, uid: string, role: 'admin' | 'user'): Promise<boolean> {
  const profile = db.collection('users').doc(uid)
  return db.runTransaction(async (transaction) => {
    const existing = await transaction.get(profile)
    if (!existing.exists) return false
    if (existing.get('role') !== role) {
      transaction.update(profile, {
        role,
        updatedAt: FieldValue.serverTimestamp(),
      })
    }
    return true
  })
}
