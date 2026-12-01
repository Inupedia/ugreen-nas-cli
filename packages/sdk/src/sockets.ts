/** OpenCLI unix-socket routing IDs used by UGOS app_serv. */
export const SOCKET = {
  APP: 'ugreen.app.grpc',
  FILE: 'ugreen.filemgr.internal.grpc',
  STORAGE: 'ugreen.storage.grpc',
  TASK: 'ugreen.taskmgr.internal.grpc',
  DOCKER: 'ugreen.dockerserv.internal.grpc',
  DOWNLOAD: 'ugreen.downloadserv.internal.grpc',
  CTL: 'ugreen.ctlserv.internal.grpc',
  SEARCH: 'ugreen.search.grpc',
} as const

export type SocketId = (typeof SOCKET)[keyof typeof SOCKET]
