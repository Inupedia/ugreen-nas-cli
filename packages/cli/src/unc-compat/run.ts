import { rmSync } from 'node:fs'
import { redactValue, UgreenNasClient } from '@inupedia/ugreen-nas-sdk'
import { configPath, loadConfig, resolveCredentials, saveConfig } from '../lib/config.js'
import { CLI_USER_AGENT, CLI_VERSION } from '../lib/version.js'
import { flag, numberFlag, parseUncArgv, type ParsedArgv } from './args.js'
import { printError } from '../lib/output.js'

type Client = UgreenNasClient

function emit(data: unknown): void {
  process.stdout.write(JSON.stringify(redactValue(data)) + '\n')
}

function actionOf(parsed: ParsedArgv): string {
  return parsed.positionals.join(' ')
}

function envelope(action: string, data: unknown) {
  return { success: true, action, data }
}

function items(action: string, path: string, body: Record<string, unknown>) {
  return { success: true, action, items: [{ success: true, path, ...body }] }
}

function mutation(parsed: ParsedArgv) {
  return { confirm: parsed.yes, dryRun: parsed.dryRun }
}

function openClient(endpoint: string, token: string, timeoutSec: number): Client {
  return new UgreenNasClient({
    endpoint,
    token,
    tls: { mode: 'strict' },
    userAgent: CLI_USER_AGENT,
    timeoutMs: Math.round(timeoutSec * 1000),
  })
}

function clientFromConfig(parsed: ParsedArgv): Client {
  const creds = resolveCredentials()
  const stream = numberFlag(parsed, 'stream-timeout')
  const timeout = Math.max(parsed.timeoutSec, stream ?? 0)
  return openClient(creds.endpoint, creds.token, timeout)
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

function defined(entries: Array<[string, unknown]>): Record<string, unknown> {
  return Object.fromEntries(entries.filter(([, value]) => value !== undefined))
}

function directoryEntries(result: unknown): unknown {
  if (!result || typeof result !== 'object') return result
  const record = result as { data?: { file_list?: unknown }; file_list?: unknown; entries?: unknown }
  return record.data?.file_list ?? record.file_list ?? record.entries ?? record.data ?? result
}

function tagEntries(result: unknown): Array<{ value: string }> {
  const entries: Array<{ value: string }> = []
  const push = (value: unknown) => {
    if (typeof value === 'string' && value) entries.push({ value })
  }
  if (Array.isArray(result)) {
    for (const item of result) {
      if (typeof item === 'string') push(item)
      else if (item && typeof item === 'object') {
        const record = item as { value?: unknown; path?: unknown; file_path?: unknown }
        push(record.value ?? record.path ?? record.file_path)
      }
    }
    return entries
  }
  if (!result || typeof result !== 'object') return entries
  const record = result as { entries?: unknown; values?: unknown; paths?: unknown; value?: unknown }
  if (Array.isArray(record.entries)) {
    return record.entries.flatMap((entry) => {
      if (typeof entry === 'string') return entry ? [{ value: entry }] : []
      if (entry && typeof entry === 'object' && typeof (entry as { value?: unknown }).value === 'string') {
        return [{ value: (entry as { value: string }).value }]
      }
      return []
    })
  }
  if (Array.isArray(record.values)) record.values.forEach(push)
  else if (Array.isArray(record.paths)) record.paths.forEach(push)
  else push(record.value)
  return entries
}

async function searchTitle(client: Client, parsed: ParsedArgv) {
  const query = parsed.positionals[2] ?? ''
  const path = flag(parsed, 'path')
  if (!path) throw new Error('search title requires --path')
  const limit = numberFlag(parsed, 'limit') ?? 100
  const timeoutMs = Math.max(parsed.timeoutSec, numberFlag(parsed, 'stream-timeout') ?? 0) * 1000
  const frames = await client.search.titleStream(
    {
      query,
      search_paths: path.split(',').map((item) => item.trim()).filter(Boolean),
      include_subdirectories: parsed.flags.get('R') === true,
      max_result_count: limit,
    },
    timeoutMs,
  )
  const list = Array.isArray(frames) ? frames : []
  const taskId = list.map((frame) => frame?.task_id).find((id) => typeof id === 'string' && id)
  let ordered = list.flatMap((frame) => (Array.isArray(frame?.unordered_items) ? frame.unordered_items : []))
  let nextOffset: number | undefined
  let removed = !taskId
  if (typeof taskId === 'string') {
    try {
      const page = await client.call(
        'ugreen.search.grpc',
        'search.Search',
        'GetTitleTaskResults',
        { task_id: taskId, offset: 0, limit },
        { idempotent: true },
      )
      if (Array.isArray(page?.ordered_items)) ordered = page.ordered_items
      const total = Number(page?.total_count)
      if (Number.isSafeInteger(total) && total > ordered.length) nextOffset = ordered.length
    } catch (error) {
      if (!ordered.length) throw error
    }
    if (parsed.flags.get('keep') !== true) {
      try {
        await client.call(
          'ugreen.search.grpc',
          'search.Search',
          'RemoveTitleTask',
          { task_id: taskId },
          { retry: 0, idempotent: false },
        )
        removed = true
      } catch {
        removed = false
      }
    }
  }
  if (nextOffset === undefined && ordered.length >= limit) nextOffset = ordered.length
  emit(envelope('search title', {
    task_id: taskId,
    task_removed: removed,
    next_offset: nextOffset,
    results: { ordered_items: ordered },
  }))
}

function doctorReport(authOk: boolean, nas?: { ok: boolean; firmware: boolean }) {
  const checks = [
    { name: 'cli', status: 'ok', message: `ugreen-nas ${CLI_VERSION}` },
    { name: 'auth', status: authOk ? 'ok' : 'fail', message: authOk ? '本地凭据可用' : '未登录' },
    { name: 'nas', status: nas ? (nas.ok ? 'ok' : 'fail') : 'skipped', message: nas ? (nas.ok ? '已连通' : '无法连通') : '未检查' },
    { name: 'firmware', status: nas ? (nas.firmware ? 'ok' : 'unknown') : 'skipped', message: nas?.firmware ? '已读取系统版本' : '未检查' },
    { name: 'gateway', status: 'skipped', message: '由 MCP 网关负责' },
    { name: 'components', status: 'skipped', message: '未做离线套件清单比对' },
    { name: 'methods', status: 'skipped', message: '命令面由 ugreen-nas 提供' },
    { name: 'warnings', status: 'skipped', message: '' },
  ]
  const summary = { ok: 0, warn: 0, fail: 0, unknown: 0 }
  for (const check of checks) {
    if (check.status === 'ok') summary.ok += 1
    else if (check.status === 'warn') summary.warn += 1
    else if (check.status === 'fail') summary.fail += 1
    else if (check.status === 'unknown') summary.unknown += 1
  }
  return {
    success: true,
    schema_version: 1,
    complete: true,
    overall_status: summary.fail > 0 ? 'unhealthy' : 'healthy',
    summary,
    checks,
  }
}

async function dispatch(parsed: ParsedArgv): Promise<void> {
  const [group, sub, , fourth] = parsed.positionals
  const command = parsed.positionals.join(' ')

  if (group === 'version') {
    emit({
      success: true,
      version: CLI_VERSION,
      runtime: 'ugreen-nas',
      version_string: `${CLI_VERSION} (ugreen-nas)`,
    })
    return
  }

  if (group === 'doctor') {
    if (parsed.flags.get('offline') === true) {
      let authOk = false
      try {
        resolveCredentials()
        authOk = true
      } catch {
        authOk = false
      }
      emit(doctorReport(authOk))
      return
    }
    const client = clientFromConfig(parsed)
    try {
      const { endpoint: _endpoint, ...ping } = await client.ping()
      const capabilities = await client.capabilities()
      emit({
        ...doctorReport(true, { ok: true, firmware: Boolean(ping.identity) }),
        data: { ...ping, capabilities },
      })
    } finally {
      client.close()
    }
    return
  }

  if (group === 'auth' && sub === 'login') {
    const uglink = flag(parsed, 'uglink-id')
    const endpoint = uglink
      ? `https://ug.link/${uglink}`
      : process.env.UNC_NAS_URL?.trim() || process.env.UGREEN_NAS_URL?.trim() || ''
    const token = process.env.UNC_NAS_TOKEN?.trim() || process.env.UGREEN_NAS_TOKEN?.trim() || flag(parsed, 'token') || ''
    if (!endpoint || !token) throw new Error('未登录')
    const client = openClient(endpoint, token, parsed.timeoutSec)
    try {
      await client.ping()
      saveConfig({
        defaultDevice: 'default',
        devices: {
          default: {
            id: 'default',
            endpoint,
            token,
            tlsMode: 'strict',
            credentialEndpoint: endpoint,
          },
        },
      })
      emit({ success: true, authenticated: true })
    } finally {
      client.close()
    }
    return
  }

  if (group === 'auth' && sub === 'status') {
    let creds: ReturnType<typeof resolveCredentials> | undefined
    try {
      creds = resolveCredentials()
    } catch {
      creds = undefined
    }
    if (!creds) {
      emit({ success: true, authenticated: false, message: '未登录' })
      return
    }
    if (parsed.flags.get('check') !== true) {
      emit({ success: true, authenticated: true })
      return
    }
    const client = openClient(creds.endpoint, creds.token, parsed.timeoutSec)
    try {
      await client.ping()
      emit({ success: true, authenticated: true })
    } catch (error) {
      const status = (error as { status?: number }).status
      const message = error instanceof Error ? error.message : String(error)
      if (status === 401 || /unauthenticated|invalid token|未登录/i.test(message)) {
        emit({ success: true, authenticated: false, message: '未登录' })
        return
      }
      throw error
    } finally {
      client.close()
    }
    return
  }

  if (group === 'auth' && sub === 'logout') {
    const current = loadConfig()
    for (const device of Object.values(current.devices)) {
      if (device.token) device.token = undefined
    }
    saveConfig({ ...current, devices: Object.fromEntries(Object.entries(current.devices).map(([id, device]) => [id, { ...device, token: undefined }])) })
    rmSync(configPath(), { force: true })
    emit({ success: true, authenticated: false })
    return
  }

  const client = clientFromConfig(parsed)
  try {
    const confirm = mutation(parsed)
    if (command === 'ctl os identity') emit(envelope(command, await client.ctl.osIdentity()))
    else if (command === 'ctl os update-status') emit(envelope(command, await client.ctl.osUpdateStatus()))
    else if (command === 'ctl user ls') emit(envelope(command, await client.ctl.users()))
    else if (command === 'ctl group ls') emit(envelope(command, await client.ctl.groups()))
    else if (command === 'ctl hardware fan') emit(envelope(command, await client.ctl.fanConfig()))
    else if (command === 'ctl hardware beep') emit(envelope(command, await client.ctl.beepConfig()))
    else if (command === 'ctl hardware cpu') emit(envelope(command, await client.ctl.cpuConfig()))
    else if (command === 'ctl hardware led') emit(envelope(command, await client.ctl.ledConfig()))
    else if (command === 'ctl hardware zram') emit(envelope(command, await client.ctl.zramConfig()))
    else if (command === 'ctl hardware power') emit(envelope(command, await client.ctl.powerConfig()))
    else if (command === 'ctl hardware ups') emit(envelope(command, await client.ctl.upsConfig()))
    else if (command === 'taskmgr overview') {
      const overview = await client.task.overview()
      if (overview && typeof overview === 'object' && !Object.hasOwn(overview, 'gpu_used_percent')) {
        ;(overview as { gpu_used_percent?: number }).gpu_used_percent = 0
      }
      emit(envelope(command, overview))
    }
    else if (command === 'taskmgr cpu') emit(envelope(command, await client.task.cpu()))
    else if (command === 'taskmgr mem') emit(envelope(command, await client.task.memory()))
    else if (command === 'taskmgr gpu') emit(envelope(command, await client.task.gpu()))
    else if (command === 'taskmgr net') emit(envelope(command, await client.task.network()))
    else if (command === 'taskmgr disk') emit(envelope(command, await client.task.disk()))
    else if (command === 'taskmgr volume') emit(envelope(command, await client.task.volume()))
    else if (command === 'taskmgr process ls') emit(envelope(command, await client.task.processes()))
    else if (command === 'taskmgr service ls') emit(envelope(command, await client.task.services()))
    else if (command === 'storage disk ls') emit(envelope(command, await client.storage.disks()))
    else if (command === 'storage pool ls') emit(envelope(command, await client.storage.pools()))
    else if (command === 'storage volume ls') emit(envelope(command, await client.storage.volumes()))
    else if (command === 'storage disk smart') emit(envelope(command, await client.storage.smart()))
    else if (command === 'network general') emit(envelope(command, await client.ctl.networkGeneral()))
    else if (command === 'network iface ls') {
      const listed = await client.ctl.interfaces()
      const name = fourth
      emit(envelope(command, name ? filterInterfaces(listed, name) : listed))
    } else if (command === 'docker ps') {
      emit(envelope(command, await client.docker.containers(defined([
        ['container_name', flag(parsed, 'name')],
        ['page_num', numberFlag(parsed, 'page')],
        ['page_size', numberFlag(parsed, 'page-size')],
      ]))))
    } else if (command === 'docker images') {
      emit(envelope(command, await client.docker.images(defined([['image_name', flag(parsed, 'name')]]))))
    } else if (command === 'docker compose ls') {
      emit(envelope(command, await client.docker.composeProjects(defined([['project_name', flag(parsed, 'name')]]))))
    } else if (command === 'docker search' || command.startsWith('docker search ')) {
      emit(envelope(command, await client.docker.searchImages(parsed.positionals[2]!, defined([
        ['page_num', numberFlag(parsed, 'page')],
        ['page_size', numberFlag(parsed, 'page-size')],
      ]))))
    } else if (command === 'docker port-check') {
      emit(envelope(command, await client.docker.portCheck(Number(parsed.positionals[2]), (flag(parsed, 'protocol') as 'tcp' | 'udp') || 'tcp')))
    } else if (command === 'docker dir-check') {
      emit(envelope(command, await client.docker.dirCheck(parsed.positionals[2]!)))
    } else if (command === 'docker logs') emit(envelope(command, await client.docker.logs(parsed.positionals[2]!)))
    else if (command === 'docker compose logs') emit(envelope(command, await client.docker.composeLogs(parsed.positionals[3]!)))
    else if (command === 'docker pull') emit(envelope(command, await client.docker.pullImage(parsed.positionals[2]!)))
    else if (command === 'docker start') emit(envelope(command, await client.docker.start(parsed.positionals[2]!)))
    else if (command === 'docker stop') emit(envelope(command, await client.docker.stop(parsed.positionals[2]!, confirm)))
    else if (command === 'docker restart') emit(envelope(command, await client.docker.restart(parsed.positionals[2]!, confirm)))
    else if (command === 'docker compose start') emit(envelope(command, await client.docker.composeStart(parsed.positionals[3]!)))
    else if (command === 'docker compose stop') emit(envelope(command, await client.docker.composeStop(parsed.positionals[3]!, confirm)))
    else if (command === 'docker compose restart') emit(envelope(command, await client.docker.composeRestart(parsed.positionals[3]!, confirm)))
    else if (command === 'docker compose delete') emit(envelope(command, await client.docker.composeDelete(parsed.positionals[3]!, confirm)))
    else if (command === 'docker stats') emit(envelope(command, await client.docker.stats()))
    else if (command === 'docker gpu-check') emit(envelope(command, await client.docker.gpuCheck()))
    else if (command === 'download ls') {
      const listed = await client.download.list()
      if (listed && typeof listed === 'object' && !Array.isArray(listed) && !Object.hasOwn(listed, 'tasks')) {
        ;(listed as { tasks?: unknown[] }).tasks = []
      }
      emit(envelope(command, listed))
    }
    else if (command === 'download status') emit(envelope(command, await client.download.status([parsed.positionals[2]!])))
    else if (command === 'download pause') emit(envelope(command, await client.download.pause([parsed.positionals[2]!])))
    else if (command === 'download resume') emit(envelope(command, await client.download.resume([parsed.positionals[2]!])))
    else if (command === 'download retry') emit(envelope(command, await client.download.retry([parsed.positionals[2]!])))
    else if (command === 'download rm') emit(envelope(command, await client.download.remove([parsed.positionals[2]!], confirm)))
    else if (command === 'download create') {
      emit(envelope(command, await client.download.create(parsed.positionals[2]!, flag(parsed, 'dir') || '')))
    } else if (command === 'app ls') {
      const installedOnly = parsed.flags.get('installed') === true
      const listed = await client.app.list({
        inst_only: installedOnly,
        need_update_only: parsed.flags.get('update-available') === true,
      })
      if (!installedOnly && listed && typeof listed === 'object' && Array.isArray((listed as { apps?: unknown[] }).apps)) {
        ;(listed as { apps: Array<{ brief?: { app_type?: string } }> }).apps = (listed as { apps: Array<{ brief?: { app_type?: string } }> }).apps
          .filter((app) => app?.brief?.app_type !== 'APP_TYPE_THIRD_PARTY')
      }
      emit(envelope(command, listed))
    } else if (command.startsWith('app search ')) emit(envelope(command, await client.app.search(parsed.positionals.slice(2).join(' '))))
    else if (command.startsWith('app get ')) emit(envelope(command, await client.app.get(parsed.positionals[2]!)))
    else if (command.startsWith('app status ')) emit(envelope(command, await client.app.status([parsed.positionals[2]!])))
    else if (command.startsWith('app start ')) emit(envelope(command, await client.app.start(parsed.positionals[2]!)))
    else if (command.startsWith('app stop ')) emit(envelope(command, await client.app.stop(parsed.positionals[2]!, confirm)))
    else if (command.startsWith('app update ')) emit(envelope(command, await client.app.updateStream({ ids: [parsed.positionals[2]!], ...confirm })))
    else if (command.startsWith('app uninstall ')) emit(envelope(command, await client.app.uninstallStream({ ids: [parsed.positionals[2]!], ...confirm })))
    else if (command.startsWith('app install ')) {
      emit(envelope(command, await client.app.installStream({
        ids: [parsed.positionals[2]!],
        install_path: flag(parsed, 'path'),
        no_start: parsed.flags.get('no-start') === true,
        ...confirm,
      })))
    } else if (command === 'search title' || command.startsWith('search title ')) await searchTitle(client, parsed)
    else if (command.startsWith('search rm ')) {
      emit(envelope(command, await client.call(
        'ugreen.search.grpc',
        'search.Search',
        'RemoveTitleTask',
        { task_id: parsed.positionals[2] },
        { retry: 0, idempotent: false },
      )))
    } else if (group === 'file') await dispatchFile(client, parsed, confirm)
    else throw new Error(`Unknown command: ${command}`)
  } finally {
    client.close()
  }
}

function filterInterfaces(result: unknown, name: string): unknown {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result
  const record = result as Record<string, unknown>
  for (const key of ['ifaces', 'interfaces', 'iface_list', 'list']) {
    if (!Array.isArray(record[key])) continue
    return {
      ...record,
      [key]: record[key].filter((item) => {
        const row = item as { interface?: string; name?: string; iface?: string; ifname?: string }
        return [row?.interface, row?.name, row?.iface, row?.ifname].includes(name)
      }),
    }
  }
  return result
}

async function dispatchFile(
  client: Client,
  parsed: ParsedArgv,
  confirm: { confirm: boolean; dryRun: boolean },
): Promise<void> {
  const parts = parsed.positionals
  const command = parts.join(' ')
  const path = parts[2]
  if (command.startsWith('file ls-root ')) {
    const listed = await client.file.list(path, defined([
      ['limit', numberFlag(parsed, 'limit')],
      ['page', numberFlag(parsed, 'page') ?? 1],
      ['is_shield_recycle', parsed.flags.get('shield-recycle') === true],
    ]))
    emit(items(command, path!, { entries: directoryEntries(listed), data: listed }))
    return
  }
  if (command.startsWith('file ls ')) {
    const listed = await client.file.list(path, { limit: numberFlag(parsed, 'limit') ?? 100, page: 1 })
    emit(items(command, path!, { entries: directoryEntries(listed) }))
    return
  }
  if (command.startsWith('file stat ')) emit(items(command, path!, { data: await client.file.stat(path!) }))
  else if (command.startsWith('file md5sum ')) emit(items(command, path!, { data: await client.file.md5sum(path!) }))
  else if (command.startsWith('file sha256sum ')) emit(items(command, path!, { data: await client.file.sha256sum(path!) }))
  else if (command === 'file quota get' || command.startsWith('file quota get ')) {
    const quotaPath = parts[3]
    emit(items(command, quotaPath || '', { data: await client.file.getQuota(quotaPath) }))
  } else if (command.startsWith('file getfattr ')) {
    emit(items(command, path!, { data: await client.file.getfattr(path!, flag(parsed, 'name')) }))
  } else if (command.startsWith('file du ')) {
    emit(items(command, path!, {
      data: await client.file.du(path!, {
        max_depth: numberFlag(parsed, 'd') ?? 1,
        skip_hard_link: parsed.flags.get('skip-hard-links') === true,
      }),
    }))
  } else if (command.startsWith('file find ')) {
    const frames = await client.file.find(path!, flag(parsed, 'name') || parts[3] || '', {
      limit: numberFlag(parsed, 'limit') ?? 100,
      max_depth: numberFlag(parsed, 'maxdepth') ?? 8,
    })
    const list = Array.isArray(frames) ? frames : [frames]
    emit({
      success: true,
      action: command,
      items: list.map((frame) => (frame && typeof frame === 'object' ? { success: true, ...frame } : { success: true, path, data: frame })),
    })
  } else if (command.startsWith('file cat ')) {
    const content = await client.file.read(path!, {
      offset: numberFlag(parsed, 'offset') ?? 0,
      length: numberFlag(parsed, 'length') ?? 8192,
      bytes: 'base64',
    })
    emit(items(command, path!, { data: typeof content === 'string' ? { content } : content }))
  } else if (command.startsWith('file mkdir ')) emit(items(command, path!, { data: await client.file.mkdir(path!) }))
  else if (command.startsWith('file rm ')) {
    emit(items(command, path!, { data: await client.file.remove(path!, { forever: parsed.flags.get('forever') === true, ...confirm }) }))
  } else if (command.startsWith('file touch ')) emit(items(command, path!, { data: await client.file.createFile(path!) }))
  else if (command.startsWith('file cp ')) {
    emit(items(command, parts[2]!, { data: await client.file.copyOrMove(parts[2]!, parts[3]!, false, confirm) }))
  } else if (command.startsWith('file mv ')) {
    emit(items(command, parts[2]!, { data: await client.file.copyOrMove(parts[2]!, parts[3]!, true, confirm) }))
  } else if (command.startsWith('file tee ')) {
    const content = await readStdin()
    const mode = flag(parsed, 'mode') || 'write'
    const written = mode === 'append'
      ? await client.file.write(path!, content, { mode: 'append', ...confirm })
      : await client.file.writeOrCreate(path!, content, confirm)
    emit(items(command, path!, { data: written }))
  } else if (command.startsWith('file quota set ')) {
    emit(items(command, path!, { data: await client.file.setQuota(path!, numberFlag(parsed, 'quota-mb') ?? 0, confirm) }))
  } else if (command.startsWith('file upload ')) {
    emit(items(command, parts[3]!, {
      data: await client.file.uploadFrom(parts[3]!, parts[2]!, {
        onConflict: (flag(parsed, 'on-conflict') as 'rename' | 'skip' | 'replace') || 'rename',
        ...confirm,
      }),
    }))
  } else if (command === 'file tag list') emit(envelope(command, await client.file.listTags()))
  else if (command.startsWith('file tag get ')) emit(envelope(command, await client.file.getTag({ tagId: parts[3] })))
  else if (command.startsWith('file tag add ')) {
    emit(envelope(command, await client.file.addTag(parts[3]!, flag(parsed, 'color') || '')))
  } else if (command.startsWith('file tag delete ')) {
    emit(envelope(command, await client.file.deleteTag(parts[3]!, confirm)))
  } else if (command.startsWith('file tag file get ')) {
    emit(items(command, parts[4]!, { data: await client.file.getFileTags(parts[4]!) }))
  } else if (command.startsWith('file tag filter ')) {
    const entries = tagEntries(await client.file.filterByTag(flag(parsed, 'path') || '', parts[3]!))
    emit({ success: true, action: command, entries, data: { entries } })
  } else if (command.startsWith('file tag file add ')) {
    emit(items(command, parts[4]!, { data: await client.file.addFileTag(parts[4]!, parts[3]!) }))
  } else if (command.startsWith('file tag file delete ')) {
    emit(items(command, parts[4]!, { data: await client.file.deleteFileTag(parts[4]!, parts[3]!, confirm) }))
  } else throw new Error(`Unknown command: ${command}`)
}

export async function runUncCompat(argv: string[]): Promise<void> {
  try {
    await dispatch(parseUncArgv(argv))
  } catch (error) {
    printError(error, true)
  }
}
