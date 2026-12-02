import { spawnSync } from 'node:child_process'
import { normalizeEndpoint } from '@inupedia/ugreen-nas-sdk'

const SERVICE = 'ugreen-nas'

/** Bind a stored secret to one device id and one endpoint, so a reused id cannot keep an old token. */
export function credentialAccount(deviceId: string, endpoint: string): string {
  const raw = endpoint.trim()
  const url = new URL(normalizeEndpoint(raw))
  // Preserve existing accounts for endpoints without case-sensitive path or query data.
  return `${deviceId} ${url.pathname === '/' && !url.search && !url.hash ? raw.toLowerCase() : normalizeEndpoint(raw)}`
}

export function credentialStoreWarning(): string {
  if (process.platform === 'win32') {
    return 'Windows has no native credential store in this CLI. The token will be written to the config file (mode 0600). This is not a cross-platform secret store.'
  }
  return 'OS credential store is unavailable. Token written to the config file (mode 0600).'
}

/** Read a token from the OS credential store. Returns undefined when unavailable. */
export function keychainGet(account: string): string | undefined {
  try {
    if (process.platform === 'darwin') {
      const result = spawnSync('security', ['find-generic-password', '-s', SERVICE, '-a', account, '-w'], {
        encoding: 'utf8',
      })
      if (result.status === 0 && result.stdout.trim()) return result.stdout.trim()
    } else if (process.platform === 'linux') {
      const result = spawnSync('secret-tool', ['lookup', 'service', SERVICE, 'account', account], { encoding: 'utf8' })
      if (result.status === 0 && result.stdout.trim()) return result.stdout.trim()
    }
  } catch {
    return undefined
  }
  return undefined
}

export function keychainDelete(account: string): void {
  try {
    if (process.platform === 'darwin') {
      spawnSync('security', ['delete-generic-password', '-s', SERVICE, '-a', account], { encoding: 'utf8' })
    } else if (process.platform === 'linux') {
      spawnSync('secret-tool', ['clear', 'service', SERVICE, 'account', account], { encoding: 'utf8' })
    }
  } catch {
    /* best effort */
  }
}

/** Store a token. Returns false on Windows and when the helper is missing. */
export function keychainSet(account: string, token: string): boolean {
  try {
    if (process.platform === 'darwin') {
      const result = spawnSync(
        'security',
        ['add-generic-password', '-U', '-s', SERVICE, '-a', account, '-w', token],
        { encoding: 'utf8' },
      )
      return result.status === 0
    }
    if (process.platform === 'linux') {
      const result = spawnSync(
        'secret-tool',
        ['store', '--label', `ugreen-nas ${account}`, 'service', SERVICE, 'account', account],
        { input: token, encoding: 'utf8' },
      )
      return result.status === 0
    }
  } catch {
    return false
  }
  return false
}

/** Read one token from stdin. Does not echo because stdin is not a TTY prompt. */
export async function readTokenStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  const token = Buffer.concat(chunks).toString('utf8').trim()
  if (!token) throw new Error('Empty token on stdin')
  return token
}

/** Prompt on a TTY without echoing the token. */
export async function promptHidden(prompt: string): Promise<string> {
  const stdin = process.stdin
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('No TTY for hidden token input. Use --token-stdin, UGREEN_NAS_TOKEN, or the OS credential store.')
  }
  process.stderr.write(prompt)
  stdin.setRawMode(true)
  stdin.resume()
  stdin.setEncoding('utf8')
  return new Promise((resolve, reject) => {
    let value = ''
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\n' || ch === '\r') {
          cleanup()
          process.stderr.write('\n')
          resolve(value.trim())
          return
        }
        if (ch === '\u0003') {
          cleanup()
          reject(new Error('Token prompt aborted'))
          return
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1)
          continue
        }
        value += ch
      }
    }
    const cleanup = () => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.removeListener('data', onData)
    }
    stdin.on('data', onData)
  })
}
