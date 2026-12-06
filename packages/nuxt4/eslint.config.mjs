import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

export default createConfigForNuxt({
  dirs: {
    pages: ['src/layer/app/pages', 'playground/app/pages'],
    layouts: ['src/layer/app/layouts'],
  },
}, {
  // 既定レイアウトはページをそのまま描画するためのスロットだけを持つ。
  files: ['src/layer/app/layouts/default.vue'],
  rules: { 'vue/no-multiple-template-root': 'off' },
}, {
  // ユーザー向けの例外には SDK や API のエラー本文を含めず、表示用の文言に置き換える。
  files: [
    'src/layer/app/components/demo/DemoPassword.vue',
    'src/layer/app/stores/{auth,user}.ts',
  ],
  rules: { 'preserve-caught-error': 'off' },
}, {
  // レイヤー設定は利用側の Nuxt プロジェクトで読み込まれる。
  files: ['src/layer/nuxt.config.ts'],
  rules: { '@typescript-eslint/ban-ts-comment': 'off' },
})
