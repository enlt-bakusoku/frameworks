import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { prepareBuildCredentials } from '../src/layer/build-credentials.mjs'

const key = 'GOOGLE_APPLICATION_CREDENTIALS'

test('SSR build credentials are temporary and preserve existing configuration', () => {
  const original = process.env[key]
  const originalTemp = process.env.TMP
  const originalTempDir = process.env.TMPDIR
  const tempRoot = mkdtempSync(join(tmpdir(), 'bakusoku-build-credentials-'))
  const tempDir = join(tempRoot, 'nested', 'temp')
  const credentials = join(tempDir, 'dummy.json')
  const setup = (options = {}) => {
    const hooks = new Map()
    prepareBuildCredentials({ options: { dev: false, ssr: true, ...options }, hook: (name, fn) => hooks.set(name, fn) })
    return hooks
  }
  try {
    process.env.TMP = tempDir
    process.env.TMPDIR = tempDir
    for (const value of ['real.json', '']) {
      process.env[key] = value
      assert.equal(setup().size, 0)
      assert.equal(process.env[key], value)
    }
    delete process.env[key]
    for (const options of [{ dev: true }, { ssr: false }, { _generate: true }]) {
      assert.equal(setup(options).size, 0)
      assert.equal(process.env[key], undefined)
    }
    assert.equal(existsSync(tempDir), false)

    const hooks = setup()
    assert.equal(process.env[key], credentials)
    assert.equal(readFileSync(credentials, 'utf8'), '{}\n')
    hooks.get('modules:done')()
    assert.equal(process.env[key], undefined)
    hooks.get('close')()
    assert.equal(process.env[key], undefined)

    writeFileSync(credentials, '{ }\n')
    const failureHooks = setup()
    assert.equal(process.env[key], credentials)
    assert.equal(readFileSync(credentials, 'utf8'), '{ }\n')
    failureHooks.get('close')()
    assert.equal(process.env[key], undefined)

    const changedHooks = setup()
    process.env[key] = 'changed.json'
    changedHooks.get('modules:done')()
    assert.equal(process.env[key], 'changed.json')
  }
  finally {
    if (original === undefined) delete process.env[key]
    else process.env[key] = original
    if (originalTemp === undefined) delete process.env.TMP
    else process.env.TMP = originalTemp
    if (originalTempDir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = originalTempDir
    rmSync(tempRoot, { recursive: true, force: true })
  }
})
