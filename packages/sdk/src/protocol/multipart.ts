import { randomBytes } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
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
