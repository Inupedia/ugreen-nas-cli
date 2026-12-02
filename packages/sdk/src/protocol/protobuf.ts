/**
 * Minimal protobuf wire codec driven by a compact descriptor catalog.
 *
 * Adapted from BuvkB/dsh-ugreen-nas (MIT). See packages/sdk/NOTICE-dsh-ugreen-nas.txt.
 */

import type { ProtoCatalog, ProtoField } from '../catalog/types.js'

const WIRE: Record<string, number> = {
  DOUBLE: 1,
  FLOAT: 5,
  INT64: 0,
  UINT64: 0,
  INT32: 0,
  FIXED64: 1,
  FIXED32: 5,
  BOOL: 0,
  STRING: 2,
  GROUP: 3,
  MESSAGE: 2,
  BYTES: 2,
  UINT32: 0,
  ENUM: 0,
  SFIXED32: 5,
  SFIXED64: 1,
  SINT32: 0,
  SINT64: 0,
}

const NUMERIC = new Set([
  'DOUBLE',
  'FLOAT',
  'INT64',
  'UINT64',
  'INT32',
  'FIXED64',
  'FIXED32',
  'BOOL',
  'UINT32',
  'ENUM',
  'SFIXED32',
  'SFIXED64',
  'SINT32',
  'SINT64',
])

const cleanType = (name: string | undefined): string => String(name || '').replace(/^\.+/, '')

export type DecodeBytes = 'base64' | 'buffer'
export type DecodeOptions = { bytes?: DecodeBytes }

function writeVarint(value: bigint | number): Buffer {
  let v = BigInt(value)
  if (v < 0n) v = BigInt.asUintN(64, v)
  const bytes: number[] = []
  while (v > 0x7fn) {
    bytes.push(Number((v & 0x7fn) | 0x80n))
    v >>= 7n
  }
  bytes.push(Number(v))
  return Buffer.from(bytes)
}

function zigzag(value: bigint | number, bits: number): bigint {
  const v = BigInt(value)
  return BigInt.asUintN(bits, (v << 1n) ^ (v >> BigInt(bits - 1)))
}

class Reader {
  buf: Buffer
  pos = 0
  constructor(buffer: Buffer) {
    this.buf = buffer
  }
  get eof(): boolean {
    return this.pos >= this.buf.length
  }
  varint(): bigint {
    let result = 0n
    let shift = 0n
    let byte: number
    do {
      if (this.pos >= this.buf.length) throw new Error('protobuf: truncated varint')
      byte = this.buf[this.pos++]!
      result |= BigInt(byte & 0x7f) << shift
      shift += 7n
      if (shift > 70n) throw new Error('protobuf: varint too long')
    } while (byte & 0x80)
    return result
  }
  bytes(): Buffer {
    const len = Number(this.varint())
    if (len < 0 || this.pos + len > this.buf.length) throw new Error('protobuf: truncated bytes')
    const out = this.buf.subarray(this.pos, this.pos + len)
    this.pos += len
    return out
  }
  fixed32(): number {
    if (this.pos + 4 > this.buf.length) throw new Error('protobuf: truncated fixed32')
    const out = this.buf.readUInt32LE(this.pos)
    this.pos += 4
    return out
  }
  fixed64(): bigint {
    if (this.pos + 8 > this.buf.length) throw new Error('protobuf: truncated fixed64')
    const out = this.buf.readBigUInt64LE(this.pos)
    this.pos += 8
    return out
  }
  skip(wireType: number): void {
    if (wireType === 0) {
      this.varint()
      return
    }
    if (wireType === 1) {
      this.pos += 8
      return
    }
    if (wireType === 2) {
      this.bytes()
      return
    }
    if (wireType === 5) {
      this.pos += 4
      return
    }
    // Deprecated group wire types (3=start, 4=end) — skip start-group until end.
    if (wireType === 4) return
    if (wireType === 3) {
      while (!this.eof) {
        const tag = Number(this.varint())
        const inner = tag % 8
        if (inner === 4) return
        this.skip(inner)
      }
      return
    }
    throw new Error('protobuf: unsupported wire type ' + wireType)
  }
}

function numberOrString(value: bigint): number | string {
  return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
    ? Number(value)
    : value.toString()
}

function enumNumber(catalog: ProtoCatalog, typeName: string | undefined, value: unknown): number {
  if (typeof value === 'number') return value
  const name = String(value ?? '')
  const values = catalog.enums?.[cleanType(typeName)] || []
  const idx = values.indexOf(name)
  if (idx >= 0) return idx
  const n = Number(name)
  return Number.isFinite(n) ? n : 0
}

function enumName(catalog: ProtoCatalog, typeName: string | undefined, value: bigint | number): string | number {
  const values = catalog.enums?.[cleanType(typeName)] || []
  return values[Number(value)] ?? Number(value)
}

function encodeScalar(
  catalog: ProtoCatalog,
  type: string,
  typeName: string | undefined,
  value: unknown,
): Buffer {
  switch (type) {
    case 'STRING':
      return Buffer.from(String(value), 'utf8')
    case 'BYTES':
      return Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'base64')
    case 'BOOL':
      return writeVarint(value ? 1 : 0)
    case 'ENUM':
      return writeVarint(enumNumber(catalog, typeName, value))
    case 'SINT32':
      return writeVarint(zigzag(Number(value), 32))
    case 'SINT64':
      return writeVarint(zigzag(BigInt(value as bigint | number | string), 64))
    case 'INT32':
    case 'INT64':
    case 'UINT32':
    case 'UINT64':
      return writeVarint(BigInt(value as bigint | number | string))
    case 'FIXED32':
    case 'SFIXED32': {
      const b = Buffer.alloc(4)
      b.writeUInt32LE(Number(value) >>> 0)
      return b
    }
    case 'FIXED64':
    case 'SFIXED64': {
      const b = Buffer.alloc(8)
      b.writeBigUInt64LE(BigInt(value as bigint | number | string))
      return b
    }
    case 'FLOAT': {
      const b = Buffer.alloc(4)
      b.writeFloatLE(Number(value))
      return b
    }
    case 'DOUBLE': {
      const b = Buffer.alloc(8)
      b.writeDoubleLE(Number(value))
      return b
    }
    case 'MESSAGE':
      return encodeMessage(catalog, typeName!, value as Record<string, unknown>)
    default:
      throw new Error('protobuf: unsupported field type ' + type)
  }
}

function fieldValue(obj: Record<string, unknown> | null | undefined, field: ProtoField): unknown {
  if (!obj || typeof obj !== 'object') return undefined
  if (Object.prototype.hasOwnProperty.call(obj, field.name)) return obj[field.name]
  if (field.jsonName && Object.prototype.hasOwnProperty.call(obj, field.jsonName)) return obj[field.jsonName]
  return undefined
}

function encodeField(catalog: ProtoCatalog, field: ProtoField, value: unknown): Buffer {
  const type = field.type
  if (field.repeated && type === 'MESSAGE' && value && typeof value === 'object' && !Array.isArray(value)) {
    const parts: Buffer[] = []
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const entry = encodeMessage(catalog, field.typeName!, { key, value: val })
      parts.push(writeVarint((field.number << 3) | 2), writeVarint(entry.length), entry)
    }
    return Buffer.concat(parts)
  }
  if (field.repeated) {
    if (!Array.isArray(value)) return Buffer.alloc(0)
    if (NUMERIC.has(type) && type !== 'STRING' && type !== 'BYTES' && type !== 'MESSAGE') {
      const payload = Buffer.concat(
        value.map((item) => encodeScalar(catalog, type, field.typeName, item)),
      )
      return Buffer.concat([writeVarint((field.number << 3) | 2), writeVarint(payload.length), payload])
    }
    const parts: Buffer[] = []
    for (const item of value) {
      const payload = encodeScalar(catalog, type, field.typeName, item)
      parts.push(
        writeVarint((field.number << 3) | (WIRE[type] ?? 2)),
        writeVarint(payload.length),
        payload,
      )
    }
    return Buffer.concat(parts)
  }
  const payload = encodeScalar(catalog, type, field.typeName, value)
  if (type === 'MESSAGE' || type === 'STRING' || type === 'BYTES') {
    return Buffer.concat([writeVarint((field.number << 3) | 2), writeVarint(payload.length), payload])
  }
  return Buffer.concat([writeVarint((field.number << 3) | (WIRE[type] ?? 2)), payload])
}

export function encodeMessage(
  catalog: ProtoCatalog,
  typeName: string,
  value: Record<string, unknown> | null | undefined,
): Buffer {
  const schema = catalog.messages?.[cleanType(typeName)]
  if (!schema) throw new Error(`protobuf: unknown message type ${typeName}`)
  const parts: Buffer[] = []
  for (const field of schema.fields || []) {
    const v = fieldValue(value ?? undefined, field)
    if (v === undefined || v === null) continue
    if (field.repeated && Array.isArray(v) && v.length === 0) continue
    parts.push(encodeField(catalog, field, v))
  }
  return Buffer.concat(parts)
}

function decodeScalar(
  catalog: ProtoCatalog,
  field: ProtoField,
  reader: Reader,
  wireType: number,
  options?: DecodeOptions,
): unknown {
  const type = field.type
  switch (type) {
    case 'STRING':
      return reader.bytes().toString('utf8')
    case 'BYTES': {
      const raw = reader.bytes()
      return options?.bytes === 'buffer' ? raw : raw.toString('base64')
    }
    case 'BOOL':
      return Boolean(Number(reader.varint()))
    case 'ENUM':
      return enumName(catalog, field.typeName, reader.varint())
    case 'SINT32': {
      const n = reader.varint()
      return Number((n >> 1n) ^ -(n & 1n))
    }
    case 'SINT64': {
      const n = reader.varint()
      return numberOrString((n >> 1n) ^ -(n & 1n))
    }
    case 'INT32':
      return Number(BigInt.asIntN(32, reader.varint()))
    case 'UINT32':
      return Number(BigInt.asUintN(32, reader.varint()))
    case 'INT64':
      return numberOrString(BigInt.asIntN(64, reader.varint()))
    case 'UINT64':
      return numberOrString(BigInt.asUintN(64, reader.varint()))
    case 'FIXED32':
      return reader.fixed32()
    case 'SFIXED32':
      return reader.fixed32() | 0
    case 'FIXED64':
      return numberOrString(reader.fixed64())
    case 'SFIXED64':
      return numberOrString(BigInt.asIntN(64, reader.fixed64()))
    case 'FLOAT': {
      if (wireType !== 5) throw new Error('protobuf: bad float wire type')
      if (reader.pos + 4 > reader.buf.length) throw new Error('protobuf: truncated float')
      const v = reader.buf.readFloatLE(reader.pos)
      reader.pos += 4
      return v
    }
    case 'DOUBLE': {
      if (wireType !== 1) throw new Error('protobuf: bad double wire type')
      if (reader.pos + 8 > reader.buf.length) throw new Error('protobuf: truncated double')
      const v = reader.buf.readDoubleLE(reader.pos)
      reader.pos += 8
      return v
    }
    case 'MESSAGE':
      return decodeMessage(catalog, field.typeName!, reader.bytes(), options)
    default:
      throw new Error('protobuf: unsupported field type ' + type)
  }
}

export function decodeMessage(
  catalog: ProtoCatalog,
  typeName: string,
  buffer: Buffer | Uint8Array | string,
  options?: DecodeOptions,
): Record<string, unknown> {
  const schema = catalog.messages?.[cleanType(typeName)]
  if (!schema) return {}
  const out: Record<string, unknown> = {}
  const reader = new Reader(Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []))
  while (!reader.eof) {
    const tag = Number(reader.varint())
    const fieldNumber = Math.floor(tag / 8)
    const wireType = tag % 8
    const field = (schema.fields || []).find((f) => f.number === fieldNumber)
    if (!field) {
      reader.skip(wireType)
      continue
    }
    const target = catalog.messages?.[cleanType(field.typeName)]
    if (field.repeated && target?.mapEntry) {
      const entry = decodeMessage(catalog, field.typeName!, reader.bytes(), options)
      const map = (out[field.name] ??= {}) as Record<string, unknown>
      map[String(entry.key ?? '')] = entry.value
      continue
    }
    if (field.repeated && NUMERIC.has(field.type) && wireType === 2) {
      const payload = reader.bytes()
      const sub = new Reader(payload)
      const arr = (out[field.name] ??= []) as unknown[]
      while (!sub.eof) arr.push(decodeScalar(catalog, field, sub, WIRE[field.type]!, options))
      continue
    }
    const value = decodeScalar(catalog, field, reader, wireType, options)
    if (field.repeated) {
      const arr = (out[field.name] ??= []) as unknown[]
      arr.push(value)
    } else {
      out[field.name] = value
    }
  }
  return out
}

export function methodSchema(catalog: ProtoCatalog, serviceName: string, methodName: string) {
  const svc = catalog.services?.[serviceName]
  const method = svc?.methods?.[methodName]
  if (!method) throw new Error(`unknown OpenCLI method: ${serviceName}/${methodName}`)
  return {
    method,
    inputType: cleanType(method.input),
    outputType: cleanType(method.output),
  }
}
