import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import { UgreenNasClient, loadCatalog, encodeMessage, SOCKET } from '../packages/sdk/dist/index.js'

const c = new UgreenNasClient({
  endpoint: process.env.UGREEN_NAS_UGLINK_ID,
  token: process.env.UGREEN_NAS_TOKEN,
  tls: { mode: 'strict' },
})
const catalog = loadCatalog()
const personal = await c.file.list(undefined, { root_type: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER', page: 1, limit: 20 })
const dirs = (personal?.data?.file_list?.files || []).filter(
  (f) => f.file_type === 1 && String(f.path || '').startsWith('/home/'),
)
const base = dirs.find((d) => /Others/i.test(d.name || ''))?.path || dirs[0]?.path
const stamp = 'ugreen-nas-sdk-test-' + Date.now()
const dir = base.replace(/\/$/, '') + '/' + stamp
const file = dir + '/upload-probe.bin'
const buf = Buffer.from('multipart-upload-probe-' + stamp)
await c.file.mkdir(dir)
await c.connect()

const info = encodeMessage(catalog, 'ugidl.filemgr.transfer.UploadFileInfo', {
  path: file,
  offset: 0,
  action_type: 'UPLOAD_ACTION_TYPE_OVERRIDE',
  size: buf.length,
  is_dry_run: false,
})
const metaMsg = encodeMessage(catalog, 'ugidl.openapi.upload.UploadMetadata', {
  business_request: info.toString('base64'),
  file_name: 'upload-probe.bin',
  content_type: 'application/octet-stream',
  file_size: buf.length,
  sha256: createHash('sha256').update(buf).digest().toString('base64'),
})
const fullReq = encodeMessage(catalog, 'ugidl.openapi.upload.UploadRequest', {
  metadata: {
    business_request: info.toString('base64'),
    file_name: 'upload-probe.bin',
    content_type: 'application/octet-stream',
    file_size: buf.length,
    sha256: createHash('sha256').update(buf).digest().toString('base64'),
  },
  chunk: buf.toString('base64'),
})

function postMultipart(parts) {
  const boundary = '----ugreen' + randomBytes(12).toString('hex')
  const chunks = []
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`))
    chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"${part.filename ? `; filename="${part.filename}"` : ''}\r\n`))
    chunks.push(Buffer.from(`Content-Type: ${part.type}\r\n\r\n`))
    chunks.push(part.body)
    chunks.push(Buffer.from('\r\n'))
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`))
  const body = Buffer.concat(chunks)
  const endpoint = new URL(c.endpoint)
  const target = new URL(
    `${endpoint.pathname.replace(/\/$/, '')}/ugreen/opencli/v1/${encodeURIComponent(SOCKET.FILE)}/filemgr.Filemgr/UploadFile`,
    endpoint,
  )
  const lib = target.protocol === 'http:' ? http : https
  return new Promise((resolve) => {
    const req = lib.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || (target.protocol === 'http:' ? 80 : 443),
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.UGREEN_NAS_TOKEN}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(body.length),
          Accept: 'application/x-protobuf',
          'X-OpenCLI-Body-Format': 'protobuf',
        },
        rejectUnauthorized: true,
      },
      (res) => {
        const out = []
        res.on('data', (d) => out.push(d))
        res.on('end', () => {
          const bufOut = Buffer.concat(out)
          let text = ''
          try {
            text = bufOut.toString('utf8')
          } catch {}
          resolve({ status: res.statusCode, grpc: res.headers['x-grpc-code'], text: text.slice(0, 180), len: bufOut.length })
        })
      },
    )
    req.on('error', (e) => resolve({ status: 0, error: e.message }))
    req.end(body)
  })
}

const variants = [
  ['meta+file', [{ name: 'metadata', type: 'application/x-protobuf', body: metaMsg }, { name: 'file', type: 'application/octet-stream', filename: 'upload-probe.bin', body: buf }]],
  ['metadata+chunk', [{ name: 'metadata', type: 'application/x-protobuf', body: metaMsg }, { name: 'chunk', type: 'application/octet-stream', filename: 'upload-probe.bin', body: buf }]],
  ['request+file', [{ name: 'request', type: 'application/x-protobuf', body: fullReq }, { name: 'file', type: 'application/octet-stream', filename: 'upload-probe.bin', body: buf }]],
  ['upload_metadata+upload_file', [{ name: 'upload_metadata', type: 'application/x-protobuf', body: metaMsg }, { name: 'upload_file', type: 'application/octet-stream', filename: 'upload-probe.bin', body: buf }]],
]

try {
  for (const [name, parts] of variants) {
    const r = await postMultipart(parts)
    console.log(name, r)
  }
} finally {
  try {
    await c.file.remove(file, { forever: true, confirm: true })
  } catch {}
  try {
    await c.file.remove(dir, { forever: true, confirm: true })
  } catch {}
}
