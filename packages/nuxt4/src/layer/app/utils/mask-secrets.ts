/**
 * デバッグ表示用に機密っぽいキーの値をマスクする。
 * Authorization / password / token などを対象にする。
 */

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|authorization|api[_-]?key|credential|private[_-]?key|cookie|session|refresh/i

const MAX_DEPTH = 8
const MAX_STRING_LENGTH = 4000

/**
 * キー名が機密情報を示すかどうか
 */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key)
}

/**
 * オブジェクト / 配列内の機密値を `***` に置換する。
 * 文字列はそのまま（長さ上限あり）。パース可能な JSON 文字列はオブジェクトとして扱う。
 */
export function maskSecrets(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) {
    return '[MaxDepth]'
  }

  if (value == null) {
    return value
  }

  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      return `${value.slice(0, MAX_STRING_LENGTH)}…`
    }
    const trimmed = value.trim()
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}'))
      || (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        return maskSecrets(JSON.parse(trimmed), depth + 1)
      }
      catch {
        return value
      }
    }
    return value
  }

  if (typeof value !== 'object') {
    return value
  }

  if (Array.isArray(value)) {
    return value.map(item => maskSecrets(item, depth + 1))
  }

  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (isSensitiveKey(key)) {
      out[key] = child == null || child === '' ? child : '***'
    }
    else {
      out[key] = maskSecrets(child, depth + 1)
    }
  }
  return out
}

/**
 * ofetch / $fetch の body をデバッグ表示用に正規化してマスクする。
 */
export function serializeDebugBody(body: unknown): unknown {
  if (body == null || body === false) {
    return undefined
  }

  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const obj: Record<string, unknown> = {}
    body.forEach((entry, key) => {
      obj[key] = typeof entry === 'string' ? entry : `[Blob:${entry.name || 'file'}]`
    })
    return maskSecrets(obj)
  }

  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    const obj: Record<string, unknown> = {}
    body.forEach((entry, key) => {
      obj[key] = entry
    })
    return maskSecrets(obj)
  }

  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    return `[Blob:${body.type || 'unknown'};${body.size}b]`
  }

  return maskSecrets(body)
}
