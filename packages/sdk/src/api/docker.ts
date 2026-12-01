import { SOCKET } from '../sockets.js'
import { localPlan, requireConfirmation, type MutationOptions } from '../safety.js'
import { ApiBase } from './base.js'

const SVC = 'docker.Docker'

export class DockerApi extends ApiBase {
  containers(options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'ContainerList', options)
  }

  logs(containerId: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'GetContainerLogs', { id: containerId, ...options })
  }

  start(containerId: string) {
    return this.client.call(SOCKET.DOCKER, SVC, 'StartContainer', { id: containerId })
  }

  stop(containerId: string, options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('docker.stop', { id: containerId }))
    requireConfirmation('R2', options, 'docker.stop')
    return this.client.call(SOCKET.DOCKER, SVC, 'StopContainer', { id: containerId })
  }

  restart(containerId: string, options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('docker.restart', { id: containerId }))
    requireConfirmation('R2', options, 'docker.restart')
    return this.client.call(SOCKET.DOCKER, SVC, 'RestartContainer', { id: containerId })
  }

  composeProjects(options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'GetComposeProjectList', options)
  }

  composeLogs(project: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'GetComposeProjectLogs', { name: project, project, ...options })
  }

  composeStart(project: string) {
    return this.client.call(SOCKET.DOCKER, SVC, 'StartComposeProject', { name: project, project })
  }

  composeStop(project: string, options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('docker.composeStop', { project }))
    requireConfirmation('R2', options, 'docker.composeStop')
    return this.client.call(SOCKET.DOCKER, SVC, 'StopComposeProject', { name: project, project })
  }

  composeRestart(project: string, options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('docker.composeRestart', { project }))
    requireConfirmation('R2', options, 'docker.composeRestart')
    return this.client.call(SOCKET.DOCKER, SVC, 'RestartComposeProject', { name: project, project })
  }

  composeDelete(project: string, options: MutationOptions = {}) {
    if (options.dryRun) return Promise.resolve(localPlan('docker.composeDelete', { project }))
    requireConfirmation('R3', options, 'docker.composeDelete')
    return this.client.call(SOCKET.DOCKER, SVC, 'DeleteComposeProject', { name: project, project })
  }

  images(options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'ShowLocalImage', options)
  }

  searchImages(query: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'SearchImage', {
      image_name: query,
      page_num: 1,
      page_size: 20,
      ...options,
    })
  }

  pullImage(image: string, options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'PullImage', { image, name: image, ...options })
  }

  portCheck(port: number, protocol: 'tcp' | 'udp' = 'tcp') {
    return this.client.call(SOCKET.DOCKER, SVC, 'CheckPortOccupiedByContainer', {
      port,
      protocol: protocol === 'udp' ? 'PORT_PROTOCOL_UDP' : 'PORT_PROTOCOL_TCP',
    })
  }

  dirCheck(path: string) {
    return this.client.call(SOCKET.DOCKER, SVC, 'CheckDirUsedByContainer', { path })
  }

  stats(appIds: string[] = [], options: Record<string, unknown> = {}) {
    return this.client.call(SOCKET.DOCKER, SVC, 'GetAppUsage', { app_ids: appIds, ...options })
  }

  gpuCheck(vendor: 'NVIDIA' | 'AMD' | 'INTEL' = 'NVIDIA') {
    return this.client.call(SOCKET.DOCKER, SVC, 'HasAppUsingDiscreteGPU', {
      gpu_vendor: `GPU_VENDOR_${vendor}`,
    })
  }
}
