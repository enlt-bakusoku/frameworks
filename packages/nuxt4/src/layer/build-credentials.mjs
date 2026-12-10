import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { useNuxt } from '@nuxt/kit'

/** Include VueFire's Admin plugins in SSR builds; runtime uses Cloud Run ADC. */
// `modules:before` is invoked with no arguments. Take the instance from context.
export function prepareBuildCredentials(nuxt = useNuxt()) {
  if (nuxt.options.dev || !nuxt.options.ssr || nuxt.options._generate
    || process.env.GOOGLE_APPLICATION_CREDENTIALS !== undefined) {
    return
  }

  const tempDir = tmpdir()
  const credentials = join(tempDir, 'dummy.json')
  mkdirSync(tempDir, { recursive: true })
  try {
    writeFileSync(credentials, '{}\n', { flag: 'wx' })
  }
  catch (error) {
    if (error.code !== 'EEXIST') throw error
  }

  process.env.GOOGLE_APPLICATION_CREDENTIALS = credentials
  console.info(`[@enlt-bakusoku/nuxt4] GOOGLE_APPLICATION_CREDENTIALS が未設定のため、ビルドに ${credentials} を使用します。`)

  /** ビルド用の仮の認証情報を指している環境変数を解除する。 */
  const restore = () => {
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS === credentials) {
      delete process.env.GOOGLE_APPLICATION_CREDENTIALS
    }
  }
  // VueFire only needs the variable while registering its plugins. Clear it
  // before Nitro builds/prerenders, and also when Nuxt closes after an error.
  nuxt.hook('modules:done', restore)
  nuxt.hook('close', restore)
}
