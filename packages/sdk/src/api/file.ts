import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { OpenCLIError } from '../errors.js'
import { postMultipartProtobuf } from '../protocol/multipart.js'
import { requireConfirmation, type MutationOptions } from '../safety.js'
import { decodeMessage, encodeMessage } from '../protocol/protobuf.js'
import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

const FS = 'ugidl.filesystem.Filesystem'
const FM = 'filemgr.Filemgr'

function toBase64(data: string | Buffer): string {
  return Buffer.isBuffer(data) ? data.toString('base64') : Buffer.from(data, 'utf8').toString('base64')
}

function toBuffer(data: string | Buffer): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8')
}

export class FileApi extends ApiBase {
  stat(path: string) {
    return this.client.call(SOCKET.FILE, FS, 'Stat', { path })
  }

  /**
   * List a directory. Prefer an absolute `path`, or pass `root_type`
   * (e.g. ROOT_FOLDER_TYPE_PERSONAL_FOLDER / SHARED_FOLDER).
   */
  list(path?: string, options: Record<string, unknown> = {}) {
    const request: Record<string, unknown> = { page: 1, limit: 100, ...options }
    if (path) request.path = path
    return this.client.call(SOCKET.FILE, FS, 'CategoryOrFileDirList', request)
  }

  read(path: string, options: { offset?: number | string; length?: number | string } = {}) {
    return this.client.call(SOCKET.FILE, FS, 'ReadFile', {
      path,
      offset: options.offset ?? 0,
      length: options.length ?? 65536,
      is_dry_run: false,
    })
  }

  /** Read entire file (bounded) as Buffer. */
  async readBytes(path: string, maxBytes = 8 * 1024 * 1024): Promise<Buffer> {
    const chunks: Buffer[] = []
    let offset = 0
    for (;;) {
      const chunk = await this.read(path, { offset, length: Math.min(1_048_576, maxBytes - offset) })
      const data = chunk.data ? Buffer.from(String(chunk.data), 'base64') : Buffer.alloc(0)
      chunks.push(data)
      offset += data.length
      if (chunk.eof || data.length === 0 || offset >= maxBytes) break
    }
    return Buffer.concat(chunks)
  }

  createFile(path: string, content: string | Buffer = Buffer.alloc(0), options: Record<string, unknown> = {}) {
    const buf = toBuffer(content)
    return this.client.call(SOCKET.FILE, FS, 'CreateFile', {
      path,
      mode: 0,
      content: toBase64(buf),
      exclusive: true,
      is_dry_run: false,
      ...options,
    })
  }

  /**
   * Overwrite an existing file (R2). Target must already exist (use writeOrCreate).
   * Requires confirm, or dryRun to send is_dry_run.
   */
  write(
    path: string,
    data: string | Buffer,
    options: { mode?: 'overwrite' | 'append' | 'patch'; offset?: number } & MutationOptions = {},
  ) {
    if (!options.dryRun) requireConfirmation('R2', options, 'file.write')
    const buf = toBuffer(data)
    const modeMap = {
      overwrite: 'WRITE_FILE_MODE_OVERWRITE',
      append: 'WRITE_FILE_MODE_APPEND',
      patch: 'WRITE_FILE_MODE_PATCH',
    } as const
    return this.client.call(SOCKET.FILE, FS, 'WriteFile', {
      path,
      content: toBase64(buf),
      mode: modeMap[options.mode ?? 'overwrite'],
      offset: options.offset ?? 0,
      is_dry_run: Boolean(options.dryRun),
      total_size: buf.length,
    })
  }

  /**
   * Create if missing (R1). Overwrite only when confirm is set (R2).
   * OpenCLI has no WRITE CREATE mode.
   */
  async writeOrCreate(path: string, data: string | Buffer, options: MutationOptions = {}) {
    const buf = toBuffer(data)
    if (options.dryRun) {
      return { created: false, dryRun: 'server' as const, result: await this.write(path, buf, { ...options, dryRun: true, confirm: true }) }
    }
    try {
      return { created: true, result: await this.createFile(path, buf) }
    } catch (error) {
      const message = (error as { message?: string }).message || ''
      const code = (error as { code?: string }).code || ''
      const exists = /exist|已存在|1327|409/i.test(message) || code === 'grpc_error' && /exist|已存在|1327/i.test(message)
      if (!exists) throw error
      requireConfirmation('R2', options, 'file.writeOrCreate')
      return { created: false, result: await this.write(path, buf, { ...options, confirm: true }) }
    }
  }

  mkdir(path: string, options: { makeAll?: boolean } = {}) {
    return this.client.call(SOCKET.FILE, FS, 'CreateDir', {
      path,
      make_all: Boolean(options.makeAll),
      is_dry_run: false,
    })
  }

  rename(path: string, newName: string) {
    return this.client.call(SOCKET.FILE, FS, 'Rename', { path, new_name: newName, newName })
  }

  copyOrMove(source: string, destination: string, move = false, options: MutationOptions = {}) {
    if (move && !options.dryRun) requireConfirmation('R2', options, 'file.copyOrMove')
    return this.client.call(SOCKET.FILE, FS, 'CpMovePath', {
      source,
      destination,
      type: move,
      is_dry_run: Boolean(options.dryRun),
    })
  }

  /**
   * Delete a path. Recycle is R2; forever is R3. Both require confirm.
   * dryRun uses the server is_dry_run flag (a real server preview, not a local plan).
   */
  remove(path: string, options: { forever?: boolean } & MutationOptions = {}) {
    const level = options.forever ? 'R3' : 'R2'
    if (!options.dryRun) requireConfirmation(level, options, 'file.remove')
    return this.client.call(SOCKET.FILE, FS, 'DelPath', {
      path,
      forever: options.forever ?? false,
      is_dry_run: Boolean(options.dryRun),
    }).then((result) => (options.dryRun ? { dryRun: 'server' as const, risk: level, result } : result))
  }

  getQuota(path?: string) {
    return this.client.call(SOCKET.FILE, FM, 'GetQuota', path ? { path } : {})
  }

  listTags() {
    return this.client.call(SOCKET.FILE, FM, 'getUserTag', {})
  }

  getTag(options: { tagId?: string | number; name?: string } = {}) {
    const req: Record<string, unknown> = {}
    if (options.tagId !== undefined) req.tag_id = [options.tagId]
    if (options.name) req.name = [options.name]
    return this.client.call(SOCKET.FILE, FM, 'GetTag', req)
  }

  addTag(name: string, color: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.FILE, FM, 'AddTag', {
      tag_infos: [{ name, colour: color, ...options }],
      is_dry_run: false,
    })
  }

  deleteTag(tagId: string | number) {
    return this.client.call(SOCKET.FILE, FM, 'DeleteTag', { tag_id: [tagId], is_dry_run: false })
  }

  getFileTags(path: string) {
    return this.client.call(SOCKET.FILE, FM, 'getFileTag', { paths: [path] })
  }

  addFileTag(path: string, tagId: string | number) {
    return this.client.call(SOCKET.FILE, FM, 'AddFileTag', {
      paths: [path],
      tag_id: tagId,
      is_dry_run: false,
    })
  }

  deleteFileTag(path: string, tagId: string | number) {
    return this.client.call(SOCKET.FILE, FM, 'DeleteFileTag', {
      paths: [path],
      tag_id: tagId,
      is_dry_run: false,
    })
  }

  filterByTag(path: string, tagId: string | number, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.FILE, FM, 'filterTag', {
      paths: [path],
      tag_ids: [tagId],
      recursive: true,
      ...options,
    })
  }

  setQuota(path: string, quotaMb: number) {
    const bytes = Math.max(0, Math.floor(quotaMb)) * 1024 * 1024
    return this.client.call(SOCKET.FILE, FM, 'SetQuota', {
      path,
      quota: bytes,
      is_dry_run: false,
    })
  }

  md5sum(path: string) {
    return this.client.call(SOCKET.FILE, FS, 'Md5sum', { paths: path, is_dry_run: false })
  }

  sha256sum(path: string) {
    return this.client.call(SOCKET.FILE, FS, 'Sha256sum', { paths: path, is_dry_run: false })
  }

  du(path: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.FILE, FS, 'Du', {
      path,
      skip_hard_link: true,
      max_depth: 1,
      is_dry_run: false,
      ...options,
    })
  }

  getfattr(path: string, name?: string) {
    return this.client.call(SOCKET.FILE, FS, 'Getfattr', {
      path,
      attr_name: name,
      get_all: !name,
      is_dry_run: false,
    })
  }

  /** Find is a server-streaming OpenCLI method. */
  find(rootPath: string, pattern: string, options: Record<string, unknown> = {}, timeoutMs?: number) {
    return this.client.callStream(
      SOCKET.FILE,
      FS,
      'Find',
      {
        root_path: [rootPath],
        pattern,
        max_depth: 8,
        limit: 100,
        is_dry_run: false,
        ...options,
      },
      timeoutMs ?? 30_000,
    )
  }

  /**
   * Upload via OpenCLI multipart `filemgr.Filemgr/UploadFile`.
   * Form fields: `metadata` (UploadMetadata protobuf) then `file` (raw bytes).
   */
  async upload(
    path: string,
    data: string | Buffer,
    options: {
      contentType?: string
      onConflict?: 'rename' | 'skip' | 'replace'
      verify?: boolean
      timeoutMs?: number
    } = {},
  ) {
    const buf = toBuffer(data)
    const catalog = this.client.catalog
    const transport = this.client.transport
    const action =
      options.onConflict === 'skip'
        ? 'UPLOAD_ACTION_TYPE_IGNORE'
        : options.onConflict === 'replace'
          ? 'UPLOAD_ACTION_TYPE_OVERRIDE'
          : 'UPLOAD_ACTION_TYPE_RENAME'
    const info = encodeMessage(catalog, 'ugidl.filemgr.transfer.UploadFileInfo', {
      path,
      offset: 0,
      action_type: action,
      size: buf.length,
      is_dry_run: false,
    })
    const metadataFields: Record<string, unknown> = {
      business_request: info.toString('base64'),
      file_name: basename(path),
      content_type: options.contentType || 'application/octet-stream',
      file_size: buf.length,
    }
    if (options.verify !== false) {
      metadataFields.sha256 = createHash('sha256').update(buf).digest().toString('base64')
    }
    const metadata = encodeMessage(catalog, 'ugidl.openapi.upload.UploadMetadata', metadataFields)
    const endpoint = await transport.ensureEndpoint()
    const url = new URL(endpoint)
    transport.assertProtectedTransport(url)
    const target = new URL(
      `${url.pathname.replace(/\/$/, '')}/ugreen/opencli/v1/${encodeURIComponent(SOCKET.FILE)}/filemgr.Filemgr/UploadFile`,
      url,
    )
    const response = await postMultipartProtobuf({
      url: target,
      token: transport.token,
      timeoutMs: options.timeoutMs ?? Math.max(transport.timeoutMs, 120_000),
      userAgent: transport.userAgent,
      httpAgent: transport.httpAgent,
      httpsAgent: transport.httpsAgent,
      rejectUnauthorized: transport.rejectUnauthorized,
      parts: [
        { name: 'metadata', type: 'application/x-protobuf', body: metadata },
        {
          name: 'file',
          type: options.contentType || 'application/octet-stream',
          filename: basename(path),
          body: buf,
        },
      ],
    })
    const grpcCode = response.headers['x-grpc-code']
    if (response.statusCode === 200 && (grpcCode === undefined || grpcCode === '0')) {
      return decodeMessage(catalog, 'ugidl.openapi.upload.UploadResponse', response.body)
    }
    let parsed: { message?: string; code?: string; request_id?: string } = {}
    try {
      parsed = JSON.parse(response.body.toString('utf8')) as typeof parsed
    } catch {
      parsed = {}
    }
    throw new OpenCLIError(parsed.message || parsed.code || `OpenCLI upload HTTP ${response.statusCode}`, {
      code: parsed.code || (grpcCode ? `grpc_${String(grpcCode)}` : 'http_error'),
      status: response.statusCode,
      requestId: parsed.request_id,
    })
  }
}
