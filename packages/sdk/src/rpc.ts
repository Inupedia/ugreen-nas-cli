import { SOCKET } from './sockets.js'

const SERVICE_SOCKETS: Array<[string, string]> = [
  ['app.', SOCKET.APP],
  ['ctlserv.', SOCKET.CTL],
  ['ugidl.ctlserv.', SOCKET.CTL],
  ['ugidl_ctl.', SOCKET.CTL],
  ['docker.', SOCKET.DOCKER],
  ['filemgr.', SOCKET.FILE],
  ['ugidl.filemgr.', SOCKET.FILE],
  ['ugidl.filesystem.', SOCKET.FILE],
  ['search.', SOCKET.SEARCH],
  ['storage.', SOCKET.STORAGE],
  ['taskserv.', SOCKET.TASK],
  ['download.', SOCKET.DOWNLOAD],
]

/** Known service prefixes. Other services need an explicit socketId. */
export function socketForService(service: string): string | undefined {
  return SERVICE_SOCKETS.find(([prefix]) => service.startsWith(prefix))?.[1]
}
