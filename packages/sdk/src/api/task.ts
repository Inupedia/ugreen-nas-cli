import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

const SVC = 'taskserv.TaskManage'

export class TaskApi extends ApiBase {
  overview() {
    return this.client.call(SOCKET.TASK, SVC, 'GetRunOverview', {})
  }

  cpu() {
    return this.client.call(SOCKET.TASK, SVC, 'GetCpuMetric', {})
  }

  gpu() {
    return this.client.call(SOCKET.TASK, SVC, 'GetGpuMetric', {})
  }

  memory() {
    return this.client.call(SOCKET.TASK, SVC, 'GetMemMetric', {})
  }

  network() {
    return this.client.call(SOCKET.TASK, SVC, 'GetNetTraffic', {})
  }

  disk() {
    return this.client.call(SOCKET.TASK, SVC, 'GetDiskMetric', {})
  }

  volume() {
    return this.client.call(SOCKET.TASK, SVC, 'GetVolumeMetric', {})
  }

  processes() {
    return this.client.call(SOCKET.TASK, SVC, 'GetProcessResource', {})
  }

  services() {
    return this.client.call(SOCKET.TASK, SVC, 'GetServiceResource', {})
  }
}
