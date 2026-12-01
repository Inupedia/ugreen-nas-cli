import { SOCKET } from '../sockets.js'
import { localPlan, requireConfirmation, type MutationOptions } from '../safety.js'
import { ApiBase } from './base.js'

const SVC = 'download.DownloadService'

export class DownloadApi extends ApiBase {
  list(options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'BatchGetDownloadTask', options)
  }

  /** Status for specific task ids (same BatchGet RPC with filters when provided). */
  status(ids: string[], options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'BatchGetDownloadTask', { ids, ...options })
  }

  create(url: string, path: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'CreateDownload', { url, path, ...options })
  }

  pause(ids: string[]) {
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'PauseDownloadTask', { ids })
  }

  resume(ids: string[]) {
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'ResumeDownloadTask', { ids })
  }

  retry(ids: string[]) {
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'ForceStartFailedDownloadTask', { ids })
  }

  remove(ids: string[], options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('download.remove', { ids }))
    requireConfirmation('R3', options, 'download.remove')
    return this.client.call(SOCKET.DOWNLOAD, SVC, 'RemoveDownloadTask', { ids })
  }
}
