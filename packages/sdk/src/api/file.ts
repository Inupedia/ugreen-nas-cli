import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { link, lstat, open, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { OpenCLIError } from '../errors.js'
import { postMultipartStream, streamMultipartFile } from '../protocol/multipart.js'
import { asServerDryRun, requireConfirmation, type MutationOptions } from '../safety.js'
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

function fileBytes(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (typeof data === 'string' && data.length > 0) return Buffer.from(data, 'base64')
  return Buffer.alloc(0)
}

function readChunkBytes(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value) || (value as number) < 16 * 1024) return fallback
  return Math.min(Math.floor(value as number), 1024 * 1024)
}

type FileSnapshot = { size: number; mtimeMs: number; ino: number }

function snapshotOf(info: { size: number; mtimeMs: number; ino: number }): FileSnapshot {
  return { size: info.size, mtimeMs: info.mtimeMs, ino: info.ino }
}

function sameSnapshot(left: FileSnapshot, right: FileSnapshot): boolean {
  return left.size === right.size && left.mtimeMs === right.mtimeMs && left.ino === right.ino
}

async function destinationInfo(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function localExists() {
  return new OpenCLIError('Refusing to overwrite a local file. Pass overwrite: true.', { code: 'local_exists' })
}

function checkDownloadAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new OpenCLIError('The download was aborted', { code: 'aborted' })
}

async function writeAll(handle: FileHandle, chunk: Buffer): Promise<void> {
  let offset = 0
  while (offset < chunk.length) {
    const { bytesWritten } = await handle.write(chunk, offset)
    if (bytesWritten <= 0) throw new OpenCLIError('The local download write stalled', { code: 'network' })
    offset += bytesWritten
  }
}

/**
 * Publish a complete temp file.
 * POSIX rename replaces the destination. If that is refused, move the destination aside and put it back when the new name fails.
 */
async function commitTempFile(partial: string, dest: string, overwrite: boolean, signal?: AbortSignal): Promise<void> {
  checkDownloadAbort(signal)
  if (!overwrite) {
    try {
      await link(partial, dest)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw localExists()
      throw new OpenCLIError('Could not commit the download without overwriting. The destination must support hard links.', {
        code: 'local_commit_failed',
        cause: error,
      })
    }
    await rm(partial, { force: true })
    return
  }
  try {
    await rename(partial, dest)
    return
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if ((code !== 'EEXIST' && code !== 'EPERM') || !(await destinationInfo(dest))?.isFile()) throw error
  }
  const backup = `${dest}.${randomBytes(6).toString('hex')}.bak`
  checkDownloadAbort(signal)
  await rename(dest, backup)
  try {
    checkDownloadAbort(signal)
    await rename(partial, dest)
  } catch (error) {
    try {
      await link(backup, dest)
      await rm(backup)
    } catch (restoreError) {
      throw new OpenCLIError(`Could not restore the previous download target. Backup: ${backup}`, {
        code: 'local_restore_failed',
        backupPath: backup,
        cause: new AggregateError([error, restoreError]),
      })
    }
    throw error
  }
  await rm(backup, { force: true })
}

async function* withProgress(source: Readable, onProgress?: (progress: { transferred: number }) => void, signal?: AbortSignal) {
  let transferred = 0
  for await (const chunk of source) {
    if (signal?.aborted) throw new OpenCLIError('The upload was aborted', { code: 'aborted' })
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    transferred += buf.length
    onProgress?.({ transferred })
    yield buf
  }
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

  read(path: string, options: { offset?: number | string; length?: number | string; signal?: AbortSignal; retry?: number; bytes?: 'base64' | 'buffer' } = {}) {
    return this.client.call(
      SOCKET.FILE,
      FS,
      'ReadFile',
      {
        path,
        offset: options.offset ?? 0,
        length: options.length ?? 65536,
        is_dry_run: false,
      },
      { signal: options.signal, retry: options.retry, bytes: options.bytes },
    )
  }

  /**
   * Read a whole file into memory. Throws `payload_too_large` when the file continues past `maxBytes`
   * instead of returning a truncated buffer.
   */
  async readBytes(path: string, maxBytes = 8 * 1024 * 1024): Promise<Buffer> {
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of this.downloadStream(path, { length: Math.min(1_048_576, maxBytes) })) {
      if (total + chunk.length > maxBytes) {
        throw new OpenCLIError(`File is larger than the ${maxBytes} byte readBytes limit. Use downloadTo or downloadStream.`, {
          code: 'payload_too_large',
        })
      }
      chunks.push(chunk)
      total += chunk.length
    }
    return Buffer.concat(chunks)
  }

  /**
   * Page a file in bounded chunks. Each yielded buffer is one read, not the whole file.
   * ReadFile and DownloadFile both return protobuf bytes. The catalog has no raw octet-stream download,
   * so this path decodes those bytes directly instead of turning them into base64 and back.
   */
  async *downloadStream(
    path: string,
    options: { length?: number; signal?: AbortSignal; onProgress?: (progress: { transferred: number }) => void } = {},
  ): AsyncGenerator<Buffer> {
    const length = Math.min(Math.max(options.length ?? 1_048_576, 1), 1_048_576)
    let offset = 0
    for (;;) {
      checkDownloadAbort(options.signal)
      const chunk = await this.read(path, { offset, length, signal: options.signal, retry: 2, bytes: 'buffer' })
      const data = fileBytes(chunk.data)
      if (data.length > 0) {
        yield data
        offset += data.length
        options.onProgress?.({ transferred: offset })
      }
      if (chunk.eof || data.length === 0) return
    }
  }

  /**
   * Write a remote file to a local path without holding the whole file in memory.
   * Bytes go to a unique temp file created with `wx`, then replace the destination.
   * An existing destination is left untouched unless `overwrite` is set.
   * A file created by someone else during the download is also left untouched.
   * A failed download deletes the temp file unless `keepPartial` is set.
   */
  async downloadTo(
    remotePath: string,
    localPath: string,
    options: {
      signal?: AbortSignal
      onProgress?: (progress: { transferred: number }) => void
      overwrite?: boolean
      keepPartial?: boolean
      chunkBytes?: number
    } = {},
  ): Promise<{ bytes: number; path: string }> {
    checkDownloadAbort(options.signal)
    if (!options.overwrite && await destinationInfo(localPath)) throw localExists()
    const partial = join(dirname(localPath), `.${basename(localPath)}.${randomBytes(8).toString('hex')}.partial`)
    const handle = await open(partial, 'wx')
    let bytes = 0
    let closed = false
    const closeHandle = async () => {
      if (closed) return
      closed = true
      await handle.close()
    }
    try {
      for await (const chunk of this.downloadStream(remotePath, { ...options, length: options.chunkBytes })) {
        await writeAll(handle, chunk)
        bytes += chunk.length
      }
      await handle.sync()
      await closeHandle()
      await commitTempFile(partial, localPath, options.overwrite === true, options.signal)
    } catch (error) {
      await closeHandle().catch(() => undefined)
      if (!options.keepPartial) await rm(partial, { force: true }).catch(() => undefined)
      throw error
    }
    return { bytes, path: localPath }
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

  rename(path: string, newName: string, options: MutationOptions = {}) {
    if (!options.dryRun) requireConfirmation('R2', options, 'file.rename')
    const slash = path.lastIndexOf('/')
    const dir = slash >= 0 ? path.slice(0, slash) : ''
    const oldName = slash >= 0 ? path.slice(slash + 1) : path
    return this.client.call(SOCKET.FILE, FS, 'Rename', {
      dir,
      old_name: oldName,
      new_name: newName,
      is_dry_run: Boolean(options.dryRun),
    }).then((result) => asServerDryRun(options.dryRun, 'R2', result))
  }

  copyOrMove(source: string, destination: string, move = false, options: MutationOptions = {}) {
    if (!options.dryRun) requireConfirmation('R2', options, move ? 'file.move' : 'file.copy')
    return this.client.call(SOCKET.FILE, FS, 'CpMovePath', {
      source,
      destination,
      type: move,
      is_dry_run: Boolean(options.dryRun),
    }).then((result) => asServerDryRun(options.dryRun, 'R2', result))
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
    }).then((result) => asServerDryRun(options.dryRun, level, result))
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

  deleteTag(tagId: string | number, options: MutationOptions = {}) {
    if (!options.dryRun) requireConfirmation('R3', options, 'file.deleteTag')
    return this.client.call(SOCKET.FILE, FM, 'DeleteTag', { tag_id: [tagId], is_dry_run: Boolean(options.dryRun) }).then((result) =>
      asServerDryRun(options.dryRun, 'R3', result),
    )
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

  deleteFileTag(path: string, tagId: string | number, options: MutationOptions = {}) {
    if (!options.dryRun) requireConfirmation('R2', options, 'file.deleteFileTag')
    return this.client.call(SOCKET.FILE, FM, 'DeleteFileTag', {
      paths: [path],
      tag_id: tagId,
      is_dry_run: Boolean(options.dryRun),
    }).then((result) => asServerDryRun(options.dryRun, 'R2', result))
  }

  filterByTag(path: string, tagId: string | number, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.FILE, FM, 'filterTag', {
      paths: [path],
      tag_ids: [tagId],
      recursive: true,
      ...options,
    })
  }

  setQuota(path: string, quotaMb: number, options: MutationOptions = {}) {
    if (!options.dryRun) requireConfirmation('R2', options, 'file.setQuota')
    const bytes = Math.max(0, Math.floor(quotaMb)) * 1024 * 1024
    return this.client.call(SOCKET.FILE, FM, 'SetQuota', {
      path,
      quota: bytes,
      is_dry_run: Boolean(options.dryRun),
    }).then((result) => asServerDryRun(options.dryRun, 'R2', result))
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
      signal?: AbortSignal
    } & MutationOptions = {},
  ) {
    const buf = toBuffer(data)
    const sha256 = options.verify === false ? undefined : createHash('sha256').update(buf).digest()
    return this.uploadStream(path, Readable.from([buf]), buf.length, { ...options, sha256 })
  }

  /**
   * Upload a readable source of known length. File bytes stay in the stream; they are not concatenated first.
   * `onConflict: 'replace'` is R2 and requires confirm. Dry-run sets the server `is_dry_run` flag.
   */
  async uploadStream(
    path: string,
    source: Readable,
    size: number,
    options: {
      contentType?: string
      onConflict?: 'rename' | 'skip' | 'replace'
      timeoutMs?: number
      signal?: AbortSignal
      onProgress?: (progress: { transferred: number }) => void
      sha256?: Buffer
    } & MutationOptions = {},
  ) {
    if (options.onConflict === 'replace' && !options.dryRun) requireConfirmation('R2', options, 'file.upload')
    if (!Number.isFinite(size) || size < 0) {
      throw new OpenCLIError('uploadStream requires the exact byte length so the request can be streamed', {
        code: 'bad_request',
      })
    }
    const catalog = this.client.catalog
    const transport = this.client.transport
    const action =
      options.onConflict === 'skip'
        ? 'UPLOAD_ACTION_TYPE_IGNORE'
        : options.onConflict === 'replace'
          ? 'UPLOAD_ACTION_TYPE_OVERRIDE'
          : 'UPLOAD_ACTION_TYPE_RENAME'
    const contentType = options.contentType || 'application/octet-stream'
    const info = encodeMessage(catalog, 'ugidl.filemgr.transfer.UploadFileInfo', {
      path,
      offset: 0,
      action_type: action,
      size,
      is_dry_run: Boolean(options.dryRun),
    })
    const metadataFields: Record<string, unknown> = {
      business_request: info.toString('base64'),
      file_name: basename(path),
      content_type: contentType,
      file_size: size,
    }
    if (options.sha256) metadataFields.sha256 = options.sha256.toString('base64')
    const metadata = encodeMessage(catalog, 'ugidl.openapi.upload.UploadMetadata', metadataFields)
    const response = await transport.schedule(options.signal, async (signal) => {
      const endpoint = await transport.ensureEndpoint()
      const url = new URL(endpoint)
      transport.assertProtectedTransport(url)
      const target = new URL(
        `${url.pathname.replace(/\/$/, '')}/ugreen/opencli/v1/${encodeURIComponent(SOCKET.FILE)}/filemgr.Filemgr/UploadFile`,
        url,
      )
      const framed = streamMultipartFile(
        metadata,
        Readable.from(withProgress(source, options.onProgress, signal)),
        size,
        basename(path),
        contentType,
      )
      return postMultipartStream({
        url: target,
        token: transport.token,
        timeoutMs: options.timeoutMs ?? Math.max(transport.timeoutMs, 120_000),
        userAgent: transport.userAgent,
        httpAgent: transport.httpAgent,
        httpsAgent: transport.httpsAgent,
        rejectUnauthorized: transport.rejectUnauthorized,
        stream: framed.stream,
        contentType: framed.contentType,
        contentLength: framed.contentLength,
        signal,
      })
    })
    const grpcCode = response.headers['x-grpc-code']
    if (response.statusCode === 200 && (grpcCode === undefined || grpcCode === '0')) {
      const value = decodeMessage(catalog, 'ugidl.openapi.upload.UploadResponse', response.body)
      return asServerDryRun(options.dryRun, 'R2', value)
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

  /** Stream a local file. Hashes in a separate pass when verify is left on, so the body is never buffered. */
  async uploadFrom(
    remotePath: string,
    localPath: string,
    options: {
      contentType?: string
      onConflict?: 'rename' | 'skip' | 'replace'
      verify?: boolean
      timeoutMs?: number
      signal?: AbortSignal
      onProgress?: (progress: { transferred: number }) => void
      /** Runs after the hash pass and before the body is opened. */
      onBeforeBody?: () => void | Promise<void>
      chunkBytes?: number
    } & MutationOptions = {},
  ) {
    if (options.signal?.aborted) throw new OpenCLIError('The upload was aborted', { code: 'aborted' })
    const highWaterMark = readChunkBytes(options.chunkBytes, 64 * 1024)
    const before = snapshotOf(await stat(localPath))
    let sha256: Buffer | undefined
    if (options.verify !== false) {
      const hash = createHash('sha256')
      try {
        await pipeline(createReadStream(localPath, { highWaterMark }), hash, { signal: options.signal })
      } catch (error) {
        if (options.signal?.aborted || (error as { name?: string }).name === 'AbortError') {
          throw new OpenCLIError('The upload was aborted', { code: 'aborted', cause: error })
        }
        throw error
      }
      sha256 = hash.digest()
    }
    await options.onBeforeBody?.()
    const after = snapshotOf(await stat(localPath))
    if (!sameSnapshot(before, after)) {
      throw new OpenCLIError('The local file changed while it was being read for upload', { code: 'file_changed' })
    }
    const body = createReadStream(localPath, { highWaterMark })
    try {
      return await this.uploadStream(remotePath, body, before.size, { ...options, sha256 })
    } catch (error) {
      body.destroy()
      throw error
    }
  }
}
