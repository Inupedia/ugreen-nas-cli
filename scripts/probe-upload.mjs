import { createHash } from 'node:crypto'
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
const buf = Buffer.from('multipart-or-unary-upload-probe')
await c.file.mkdir(dir)
try {
  const info = encodeMessage(catalog, 'ugidl.filemgr.transfer.UploadFileInfo', {
    path: file,
    offset: 0,
    action_type: 'UPLOAD_ACTION_TYPE_OVERRIDE',
    size: buf.length,
    is_dry_run: false,
  })
  const sha = createHash('sha256').update(buf).digest()
  try {
    const r = await c.call(SOCKET.FILE, 'filemgr.Filemgr', 'UploadFile', {
      metadata: {
        business_request: info.toString('base64'),
        file_name: 'upload-probe.bin',
        content_type: 'application/octet-stream',
        file_size: buf.length,
        sha256: sha.toString('base64'),
      },
      chunk: buf.toString('base64'),
    })
    console.log('unary_upload_ok', Object.keys(r || {}))
  } catch (e) {
    console.log('unary_upload_fail', e.code, String(e.message).slice(0, 200))
  }
} finally {
  try {
    await c.file.remove(file, { forever: true, confirm: true })
  } catch {}
  try {
    await c.file.remove(dir, { forever: true, confirm: true })
  } catch {}
}
