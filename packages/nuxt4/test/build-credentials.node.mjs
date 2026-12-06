import assert from 'node:assert/strict'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { test } from 'node:test'
import { prepareBuildCredentials } from '../src/layer/build-credentials.mjs'

const key = 'GOOGLE_APPLICATION_CREDENTIALS'

test('SSR build credentials are temporary and preserve existing configuration', () => {
  const original = process.env[key]
  const existed = existsSync('/tmp/dummy.json')
  const originalFile = existed ? readFileSync('/tmp/dummy.json') : undefined
  const setup = (options = {}) => {
    const hooks = new Map()
    prepareBuildCredentials({ options: { dev: false, ssr: true, ...options }, hook: (name, fn) => hooks.set(name, fn) })
    return hooks
  }
  try {
    delete process.env[key]
    const hooks = setup()
    assert.equal(process.env[key], '/tmp/dummy.json')
    assert.deepEqual(readFileSync('/tmp/dummy.json'), originalFile ?? Buffer.from('{}\n'))
    hooks.get('modules:done')()
    assert.equal(process.env[key], undefined)
    hooks.get('close')()
    assert.equal(process.env[key], undefined)

    const failureHooks = setup()
    failureHooks.get('close')()
    assert.equal(process.env[key], undefined)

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
    const changedHooks = setup()
    process.env[key] = 'changed.json'
    changedHooks.get('modules:done')()
    assert.equal(process.env[key], 'changed.json')
  }
  finally {
    if (original === undefined) delete process.env[key]
    else process.env[key] = original
    if (!existed && existsSync('/tmp/dummy.json')) unlinkSync('/tmp/dummy.json')
  }
})
