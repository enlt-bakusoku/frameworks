import type { User } from 'firebase/auth'
import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore'

export async function createOwnProfile(firestore: Firestore, user: User) {
  const email = user.email
  if (!email) throw new Error('メールアドレスのないアカウントではプロフィールを作成できません。')
  const profile = doc(firestore, 'users', user.uid)
  // A parallel sign-in may already have created the profile. The client may only create it.
  await runTransaction(firestore, async transaction => {
    if ((await transaction.get(profile)).exists()) return
    transaction.set(profile, {
      uid: user.uid,
      displayName: (user.displayName?.trim() || email).slice(0, 100),
      email,
      role: 'user',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
}
