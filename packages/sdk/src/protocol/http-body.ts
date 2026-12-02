import type { IncomingMessage } from 'node:http'
import { OpenCLIError } from '../errors.js'

export const DEFAULT_MAX_RESPONSE_BYTES = 32 * 1024 * 1024

/** Read a response to completion, or fail on error, abort, early close, or an oversized body. */
export function readHttpResponse(res: IncomingMessage, maxBytes = DEFAULT_MAX_RESPONSE_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    const finish = (error?: OpenCLIError, body?: Buffer) => {
      if (settled) return
      settled = true
      if (error) {
        res.resume()
        reject(error)
        return
      }
      resolve(body ?? Buffer.alloc(0))
    }
    res.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        finish(new OpenCLIError(`OpenCLI response exceeded ${maxBytes} bytes`, { code: 'payload_too_large' }))
        res.destroy()
        return
      }
      chunks.push(chunk)
    })
    res.on('end', () => finish(undefined, chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total)))
    res.on('error', (error) => {
      finish(new OpenCLIError(`OpenCLI response failed: ${error.message}`, { code: 'network', cause: error }))
    })
    res.on('aborted', () => {
      finish(new OpenCLIError('The response was aborted', { code: 'aborted' }))
    })
    res.on('close', () => {
      if (!res.complete) finish(new OpenCLIError('The response ended before completion', { code: 'network' }))
    })
  })
}
