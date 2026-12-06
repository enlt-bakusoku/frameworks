import { defineBuildConfig } from 'unbuild'

// 💡 型ビルド時に外部依存（Firebase等）の型を参照（外部化）する
export default defineBuildConfig({
  externals: [
    'firebase-admin',
    'firebase-admin/app',
    'firebase-admin/auth',
    'firebase-admin/firestore',
    'firebase-admin/functions',
    '@google-cloud/firestore',
    'firebase',
    'firebase/app',
    'firebase/auth',
    'firebase/firestore',
    '@firebase/app-types',
    '@firebase/firestore-types',
    'nitropack',
    'nitropack/types',
  ],
  rollup: {
    dts: {
      respectExternal: true,
    },
  },
})
