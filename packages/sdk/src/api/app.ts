import { SOCKET } from '../sockets.js'
import { localPlan, requireConfirmation, type MutationOptions } from '../safety.js'
import { ApiBase } from './base.js'

const SVC = 'app.App'

export class AppApi extends ApiBase {
  status(ids: string[] = ['com.ugreen.appmgr']) {
    return this.client.call(SOCKET.APP, SVC, 'GetAppStatus', { ids })
  }

  get(appId: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.APP, SVC, 'GetAppDetail', { app_id: appId, ...options })
  }

  search(query: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.APP, SVC, 'Search', { key: query, ...options })
  }

  list(options: Record<string, unknown> = {}) {
    const { option, ...rest } = options
    return this.client.call(SOCKET.APP, SVC, 'DetailList', {
      option: option ?? { inst_only: true, ...rest },
    })
  }

  start(appId: string) {
    return this.client.call(SOCKET.APP, SVC, 'Start', { app_id: appId })
  }

  stop(appId: string, options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('app.stop', { appId }))
    requireConfirmation('R2', options, 'app.stop')
    return this.client.call(SOCKET.APP, SVC, 'Stop', { app_id: appId })
  }

  installStream(request: Record<string, unknown> & MutationOptions, timeoutMs?: number) {
    if (request.dryRun) return Promise.resolve([localPlan('app.install', { appId: request.app_id })])
    requireConfirmation('R2', request, 'app.install')
    const { confirm: _confirm, dryRun: _dryRun, ...rest } = request
    return this.client.callStream(SOCKET.APP, SVC, 'InstallStream', rest, timeoutMs)
  }

  updateStream(request: Record<string, unknown> & MutationOptions, timeoutMs?: number) {
    if (request.dryRun) return Promise.resolve([localPlan('app.update', { appId: request.app_id })])
    requireConfirmation('R2', request, 'app.update')
    const { confirm: _confirm, dryRun: _dryRun, ...rest } = request
    return this.client.callStream(SOCKET.APP, SVC, 'UpdateStream', rest, timeoutMs)
  }

  uninstallStream(request: Record<string, unknown> & MutationOptions, timeoutMs?: number) {
    if (request.dryRun) return Promise.resolve([localPlan('app.uninstall', { appId: request.app_id })])
    requireConfirmation('R3', request, 'app.uninstall')
    const { confirm: _confirm, dryRun: _dryRun, ...rest } = request
    return this.client.callStream(SOCKET.APP, SVC, 'UninstallStream', rest, timeoutMs)
  }
}
