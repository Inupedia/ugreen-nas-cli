import { randomBytes } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'
import type { Readable as ReadableStream } from 'node:stream'
import type { Agent as HttpAgent } from 'node:http'
import type { Agent as HttpsAgent } from 'node:https'
import { OpenCLIError } from '../errors.js'

export type MultipartPart = {
  name: string
  body: Buffer
  type: string
  filename?: string
}

export function encodeMultipart(parts: MultipartPart[]): { body: Buffer; contentType: string } {
  const boundary = '----ugreen' + randomBytes(12).toString('hex')
  const chunks: Buffer[] = []
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`))
    const filename = part.filename ? `; filename="${part.filename}"` : ''
    chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"${filename}\r\n`))
    chunks.push(Buffer.from(`Content-Type: ${part.type}\r\n\r\n`))
    chunks.push(part.body)
    chunks.push(Buffer.from('\r\n'))
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`))
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  }
}

export type MultipartPostOptions = {
  url: URL
  token: string
  parts: MultipartPart[]
  timeoutMs: number
  userAgent: string
  httpAgent: HttpAgent
  httpsAgent: HttpsAgent
  rejectUnauthorized: boolean
}

export async function postMultipartProtobuf(options: MultipartPostOptions): Promise<{
  statusCode: number
  headers: http.IncomingHttpHeaders
  body: Buffer
}> {
  const { body, contentType } = encodeMultipart(options.parts)
  const lib = options.url.protocol === 'http:' ? http : https
  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: options.url.protocol,
        hostname: options.url.hostname,
        port: options.url.port || (options.url.protocol === 'http:' ? 80 : 443),
        path: `${options.url.pathname}${options.url.search}`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.token}`,
          'Content-Type': contentType,
          'Content-Length': String(body.length),
          Accept: 'application/x-protobuf',
          'X-OpenCLI-Body-Format': 'protobuf',
          'User-Agent': options.userAgent,
        },
        agent: options.url.protocol === 'http:' ? options.httpAgent : options.httpsAgent,
        rejectUnauthorized: options.rejectUnauthorized,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () =>
          resolve({ statusCode: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }),
        )
      },
    )
    req.setTimeout(options.timeoutMs, () => {
      req.destroy(new OpenCLIError(`OpenCLI multipart upload timed out (${options.timeoutMs}ms)`, { code: 'timeout' }))
    })
    req.on('error', (error) => {
      if (error instanceof OpenCLIError) reject(error)
      else reject(new OpenCLIError(`Cannot upload to NAS: ${error.message}`, { code: 'network', cause: error }))
    })
    req.end(body)
  })
}

export function multipartUploadParts(metadata: Buffer, fileSize: number, filename: string, contentType: string) {
  const boundary = '----ugreen' + randomBytes(12).toString('hex')
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\nContent-Type: application/x-protobuf\r\n\r\n`,
  )
  const middle = Buffer.from(
    `\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
  return {
    boundary,
    head,
    middle,
    tail,
    contentType: `multipart/form-data; boundary=${boundary}`,
    contentLength: head.length + metadata.length + middle.length + fileSize + tail.length,
  }
}

/** Metadata, then a file stream, then the closing boundary. The file bytes are not buffered. */
export function streamMultipartFile(metadata: Buffer, file: ReadableStream, fileSize: number, filename: string, contentType: string) {
  const parts = multipartUploadParts(metadata, fileSize, filename, contentType)
  async function* chunks() {
    yield parts.head
    yield metadata
    yield parts.middle
    let sent = 0
    for await (const chunk of file) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      sent += buf.length
      if (sent > fileSize) {
        throw new OpenCLIError('Upload stream produced more bytes than the declared size', { code: 'payload_too_large' })
      }
      yield buf
    }
    if (sent !== fileSize) {
      throw new OpenCLIError(`Upload stream ended after ${sent} bytes; expected ${fileSize}`, { code: 'incomplete_upload' })
    }
    yield parts.tail
  }
  return {
    stream: Readable.from(chunks()),
    contentType: parts.contentType,
    contentLength: parts.contentLength,
  }
}

export async function postMultipartStream(options: Omit<MultipartPostOptions, 'parts'> & {
  stream: ReadableStream
  contentType: string
  contentLength: number
  signal?: AbortSignal
}): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const lib = options.url.protocol === 'http:' ? http : https
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new OpenCLIError('The upload was aborted', { code: 'aborted' }))
      return
    }
    const req = lib.request(
      {
        protocol: options.url.protocol,
        hostname: options.url.hostname,
        port: options.url.port || (options.url.protocol === 'http:' ? 80 : 443),
        path: `${options.url.pathname}${options.url.search}`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.token}`,
          'Content-Type': options.contentType,
          'Content-Length': String(options.contentLength),
          Accept: 'application/x-protobuf',
          'X-OpenCLI-Body-Format': 'protobuf',
          'User-Agent': options.userAgent,
        },
        agent: options.url.protocol === 'http:' ? options.httpAgent : options.httpsAgent,
        rejectUnauthorized: options.rejectUnauthorized,
        signal: options.signal,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => resolve({ statusCode: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }))
      },
    )
    const fail = (error: unknown) => {
      if (error instanceof OpenCLIError) reject(error)
      else if ((error as { name?: string })?.name === 'AbortError') reject(new OpenCLIError('The upload was aborted', { code: 'aborted' }))
      else reject(new OpenCLIError(`Cannot upload to NAS: ${(error as Error).message}`, { code: 'network', cause: error }))
    }
    req.setTimeout(options.timeoutMs, () => {
      req.destroy(new OpenCLIError(`OpenCLI multipart upload timed out (${options.timeoutMs}ms)`, { code: 'timeout' }))
    })
    options.stream.on('error', fail)
    options.stream.pipe(req)
    req.on('error', fail)
  })
}
