/** Business-shape checks for live compatibility probes. An empty object is not support. */

export type ProbeVerdict =
  | { state: 'supported'; checked?: 'empty' }
  | { state: 'unknown'; code: string }

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function numberLike(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0
  if (typeof value === 'string' && /^\d+$/.test(value)) return true
  return false
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value)
    return Number.isSafeInteger(parsed) ? parsed : undefined
  }
  return undefined
}

function percent(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100
}

function unknown(code = 'unexpected_response'): ProbeVerdict {
  return { state: 'unknown', code }
}

function capacity(total: unknown, used: unknown): boolean {
  if (!numberLike(total) || !numberLike(used)) return false
  const totalNumber = asNumber(total)
  const usedNumber = asNumber(used)
  if (totalNumber === undefined || usedNumber === undefined) return true
  return usedNumber <= totalNumber
}

function volumes(result: Record<string, unknown>): ProbeVerdict {
  const list = result.volumes
  if (!Array.isArray(list) || list.length === 0) return unknown('empty_volumes')
  const ok = list.every((entry) => {
    if (!record(entry) || !record(entry.info)) return false
    return typeof entry.info.name === 'string' && capacity(entry.info.total, entry.info.used)
  })
  return ok ? { state: 'supported' } : unknown()
}

function fileList(result: Record<string, unknown>): ProbeVerdict {
  if (!record(result.data) || !record(result.data.file_list) || !Array.isArray(result.data.file_list.files)) return unknown()
  const files = result.data.file_list.files
  if (typeof result.data.file_list.total !== 'number' && files.length === 0) return unknown()
  if (files.length === 0) return { state: 'supported', checked: 'empty' }
  const ok = files.every((file) =>
    record(file)
    && typeof file.path === 'string'
    && file.path.length > 0
    && (typeof file.file_type === 'number' || typeof file.name === 'string'),
  )
  return ok ? { state: 'supported' } : unknown()
}

function containers(result: Record<string, unknown>): ProbeVerdict {
  if (!Array.isArray(result.result)) return unknown()
  if (result.result.length === 0) return { state: 'supported', checked: 'empty' }
  const ok = result.result.every((item) =>
    record(item)
    && typeof item.container_id === 'string'
    && item.container_id.length > 0
    && typeof item.name === 'string'
    && (typeof item.status === 'string' || typeof item.status === 'number'),
  )
  return ok ? { state: 'supported' } : unknown()
}

function cpu(result: Record<string, unknown>): ProbeVerdict {
  return percent(result.used_percent) ? { state: 'supported' } : unknown()
}

function memory(result: Record<string, unknown>): ProbeVerdict {
  if (!percent(result.used_percent) || !capacity(result.total, result.available)) return unknown()
  return { state: 'supported' }
}

function hasAddress(item: Record<string, unknown>): boolean {
  const ipv4 = record(item.ipv4) && typeof item.ipv4.ip_addr === 'string' && item.ipv4.ip_addr.length > 0
  const ipv6 = record(item.ipv6) && Array.isArray(item.ipv6.ipv6_addrs) && item.ipv6.ipv6_addrs.length > 0
  return ipv4 || ipv6
}

function interfaces(result: Record<string, unknown>): ProbeVerdict {
  if (!Array.isArray(result.ifaces) || result.ifaces.length === 0) return unknown()
  const shaped = result.ifaces.every((item) =>
    record(item)
    && typeof item.interface === 'string'
    && item.interface.length > 0
    && (item.status !== undefined || item.connection !== undefined),
  )
  if (!shaped || !result.ifaces.some((item) => record(item) && hasAddress(item))) return unknown()
  return { state: 'supported' }
}

const CHECKS: Record<string, (result: Record<string, unknown>) => ProbeVerdict> = {
  'storage.volumes': volumes,
  'file.list': fileList,
  'docker.containers': containers,
  'task.cpu': cpu,
  'task.memory': memory,
  'ctl.interfaces': interfaces,
}

export function assessProbe(name: string, result: unknown): ProbeVerdict {
  if (!record(result) || Object.keys(result).length === 0) return unknown()
  const check = CHECKS[name]
  return check ? check(result) : { state: 'supported' }
}
