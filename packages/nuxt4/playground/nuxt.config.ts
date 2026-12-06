export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  ssr: true,
  devtools: {
    enabled: true,

    timeline: {
      enabled: true,
    },
  },
  typescript: {
    typeCheck: false,
  },
  // Layer: UI / VueFire / stores / plugins / middleware / server
  // Module: #bakusoku/user-schemas
  extends: ['@enlt-bakusoku/nuxt4/layer'],
  modules: ['@enlt-bakusoku/nuxt4'],
  bakusoku: {
    userSchemas: './shared/schemas/user',
  },
  css: ['~/assets/css/main.css'],
  // Layer の vuefire デフォルトを上書きする場合のみ記載
  // vuefire: { ... },
  runtimeConfig: {
    public: {
      appEnv: process.env.APP_ENV || 'development',
      enableDebug: process.env.NUXT_PUBLIC_ENABLE_DEBUG !== 'false',
    },
  },
})
