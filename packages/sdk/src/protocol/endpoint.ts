/**
 * Endpoint normalization and UGREENlink resolution.
 * Adapted from BuvkB/dsh-ugreen-nas (MIT). See packages/sdk/NOTICE-dsh-ugreen-nas.txt.
 */

import { lookup as dnsLookup } from 'node:dns/promises'
import { OpenCLIError } from '../errors.js'
import { SDK_USER_AGENT } from '../version.js'

export const UGREENLINK_LOOKUP_URL = 'https://api.ugnas.com/api/p2p/v2/ta/nodeInfo/byAlias'
export const UGREENLINK_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,62})$/i
/** Official relay names are subdomains of ug.link (for example cn79.ug.link). */
export const UGREENLINK_RELAY_SUFFIX = '.ug.link'

export function isTrustedUgreenlinkHost(host: string): boolean {
  const value = host.toLowerCase().replace(/\.$/, '')
  if (!value.endsWith(UGREENLINK_RELAY_SUFFIX) || value.includes('..')) return false
  const labels = value.split('.')
  return labels.length >= 3 && labels.every((label) => /^[a-z0-9-]+$/.test(label) && !label.startsWith('-') && !label.endsWith('-'))
}

/** Reject loopback, link-local, and private addresses returned for a public relay. */
export function isUnsafeRelayAddress(address: string): boolean {
  const ip = address.toLowerCase().replace(/^\[|\]$/g, '')
  if (ip === '::1' || ip === '::' || ip === '0.0.0.0') return true
  if (ip.startsWith('127.') || ip.startsWith('0.')) return true
  if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) return true
  const rfc1918 = /^172\.(\d+)\./.exec(ip)
  if (rfc1918) {
    const second = Number(rfc1918[1])
    if (second >= 16 && second <= 31) return true
  }
  if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true
  if (ip === '255.255.255.255' || ip.startsWith('224.') || ip.startsWith('ff')) return true
  return false
}

type LookupResult = { address?: string } | Array<{ address?: string }>

export async function assertUgreenlinkResolution(
  host: string,
  lookupImpl: typeof dnsLookup = dnsLookup,
): Promise<void> {
  let result: LookupResult
  try {
    result = (await lookupImpl(host)) as LookupResult
  } catch (error) {
    throw new OpenCLIError(`UGREENlink host did not resolve: ${host}`, {
      code: 'ugreenlink_untrusted',
      cause: error,
    })
  }
  const list = Array.isArray(result) ? result : [result]
  const addresses = list.map((item) => item?.address).filter((item): item is string => Boolean(item))
  if (addresses.length === 0) {
    throw new OpenCLIError(`UGREENlink host did not resolve: ${host}`, { code: 'ugreenlink_untrusted' })
  }
  for (const address of addresses) {
    if (isUnsafeRelayAddress(address)) {
      throw new OpenCLIError(`UGREENlink host ${host} resolved to a non-public address`, {
        code: 'ugreenlink_untrusted',
      })
    }
  }
}

const isIPv4 = (host: string) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
const isIPv6 = (host: string) => /^\[[0-9a-f:.]+\]$/i.test(host)
const isIpHost = (host: string) => isIPv4(host) || isIPv6(host)
const badEndpoint = () =>
  new OpenCLIError(
    'Invalid NAS endpoint. Supported: IP, UGREENlink ID / short link, DDNS, or full URL',
    { code: 'bad_endpoint' },
  )

export type UgreenlinkInfo = { alias: string; kind: 'bare' | 'short' }

export function normalizeEndpoint(input: string): string {
  let value = String(input || '').trim()
  if (!value) return ''
  const hadScheme = /^https?:\/\//i.test(value)
  if (value.startsWith('//')) value = 'https:' + value
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) throw badEndpoint()
  if (!/^https?:\/\//i.test(value)) {
    if (!/^(?:[a-z0-9._~%!$&'()*+,;=\-]+|\[[0-9a-f:.]+\])(?::\d+)?(?:\/[^\s]*)?$/i.test(value)) {
      throw badEndpoint()
    }
    value = 'https://' + value
  }
  const authority = value.replace(/^https?:\/\//i, '').split('/')[0]!
  const hadExplicitPort = /:\d+$/.test(authority)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw badEndpoint()
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw badEndpoint()
  if (!url.hostname || url.username || url.password) throw badEndpoint()
  if (isIpHost(url.hostname) && !url.port && !hadExplicitPort && (!hadScheme || url.protocol === 'https:')) {
    url.port = '9443'
  }
  if (/^\/desktop\/?$/i.test(url.pathname)) {
    url.pathname = '/'
    url.search = ''
    url.hash = ''
  }
  return url.toString().replace(/\/+$/, '')
}

export function detectUgreenlinkId(input: string): UgreenlinkInfo | null {
  let normalized: string
  try {
    normalized = normalizeEndpoint(input)
  } catch {
    return null
  }
  if (!normalized) return null
  const url = new URL(normalized)
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  const path = url.pathname.replace(/\/+$/, '')
  if ((host === 'ug.link' || host === 'www.ug.link') && path) {
    let parts = path.split('/').filter(Boolean)
    if (parts.length === 2 && /^desktop$/i.test(parts[1]!)) parts = [parts[0]!]
    if (parts.length !== 1) return null
    let alias: string
    try {
      alias = decodeURIComponent(parts[0]!)
    } catch {
      return null
    }
    if (!UGREENLINK_ID_RE.test(alias)) return null
    return { alias, kind: 'short' }
  }
  if (host.includes('.') || host === 'localhost' || isIpHost(host) || url.port || path) return null
  if (!UGREENLINK_ID_RE.test(host)) return null
  return { alias: host, kind: 'bare' }
}

export type ResolveOptions = {
  timeoutMs?: number
  fetchImpl?: typeof fetch
  lookupImpl?: typeof dnsLookup
  userAgent?: string
  /** When false, skip DNS checks (tests only). Production resolutions are checked. */
  verifyResolution?: boolean
}

export async function resolveUgreenlinkId(alias: string, options: ResolveOptions = {}): Promise<string> {
  const value = String(alias || '').trim()
  if (!UGREENLINK_ID_RE.test(value)) {
    throw new OpenCLIError('Invalid UGREENlink ID: ' + (value || '(empty)'), { code: 'ugreenlink_bad_id' })
  }
  const doFetch = options.fetchImpl || globalThis.fetch
  if (typeof doFetch !== 'function') {
    throw new OpenCLIError('Fetch is unavailable for UGREENlink resolution', { code: 'ugreenlink_unavailable' })
  }
  const controller = new AbortController()
  const waitMs = Math.max(Number(options.timeoutMs) || 6000, 1000)
  const timer = setTimeout(() => controller.abort(), waitMs)
  try {
    const response = await doFetch(UGREENLINK_LOOKUP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Accept-Language': 'en',
        'User-Agent': options.userAgent || SDK_USER_AGENT,
      },
      body: JSON.stringify({ alias: value }),
      signal: controller.signal,
    })
    type LookupPayload = { code?: number; msg?: string; data?: { relayDomain?: string; alias?: string } }
    let payload: LookupPayload = {}
    try {
      payload = (await response.json()) as LookupPayload
    } catch {
      /* non-JSON */
    }
    if (!response.ok) {
      throw new OpenCLIError('UGREENlink lookup HTTP ' + response.status, {
        code: 'ugreenlink_http',
        status: response.status,
      })
    }
    if (Number(payload.code) === 7022) {
      throw new OpenCLIError('UGREENlink ID not found: ' + value, {
        code: 'ugreenlink_not_found',
        status: response.status,
      })
    }
    if (Number(payload.code) !== 200 || !payload.data?.relayDomain) {
      throw new OpenCLIError(payload.msg || 'UGREENlink ID resolution failed', {
        code: 'ugreenlink_unresolved',
        status: response.status,
      })
    }
    const relay = String(payload.data.relayDomain).trim().toLowerCase().replace(/\.$/, '')
    if (!relay.endsWith(UGREENLINK_RELAY_SUFFIX) && relay !== 'ug.link') {
      throw new OpenCLIError('UGREENlink relay is outside the trusted ug.link domain', {
        code: 'ugreenlink_untrusted',
      })
    }
    const resolvedAlias = String(payload.data.alias || value).trim().toLowerCase()
    if (resolvedAlias !== value.toLowerCase() || !UGREENLINK_ID_RE.test(resolvedAlias)) {
      throw new OpenCLIError('UGREENlink alias does not match the requested id', { code: 'ugreenlink_untrusted' })
    }
    const host = `${resolvedAlias}.${relay}`
    if (!isTrustedUgreenlinkHost(host)) {
      throw new OpenCLIError('UGREENlink host is not a trusted ug.link name', { code: 'ugreenlink_untrusted' })
    }
    if (options.verifyResolution !== false) {
      await assertUgreenlinkResolution(host, options.lookupImpl || dnsLookup)
    }
    return 'https://' + host
  } catch (error) {
    if (error instanceof OpenCLIError) throw error
    if ((error as { name?: string })?.name === 'AbortError') {
      throw new OpenCLIError(`UGREENlink ID resolution timed out (${waitMs}ms)`, { code: 'ugreenlink_timeout' })
    }
    throw new OpenCLIError(
      'UGREENlink ID resolution failed: ' + ((error as Error)?.message ?? String(error)),
      { code: 'ugreenlink_unresolved', cause: error },
    )
  } finally {
    clearTimeout(timer)
  }
}

export async function resolveEndpoint(input: string, options: ResolveOptions = {}): Promise<string> {
  const normalized = normalizeEndpoint(input)
  if (!normalized) return ''
  const info = detectUgreenlinkId(normalized)
  if (!info) return normalized
  if (info.kind === 'bare') {
    const lookup = options.lookupImpl || dnsLookup
    try {
      const result = await lookup(info.alias)
      const found = Array.isArray(result) ? result.length > 0 : Boolean(result && (result as { address?: string }).address)
      if (found) return normalized
    } catch {
      /* try UGREENlink */
    }
    try {
      return await resolveUgreenlinkId(info.alias, options)
    } catch (error) {
      if ((error as OpenCLIError)?.code === 'ugreenlink_not_found') {
        throw new OpenCLIError(
          `"${info.alias}" is neither a resolvable LAN hostname nor a valid UGREENlink ID; use an IP or host:port for LAN`,
          { code: 'ugreenlink_unresolved', cause: error },
        )
      }
      throw error
    }
  }
  return resolveUgreenlinkId(info.alias, options)
}
