import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

const SVC = 'storage.Storage'

export class StorageApi extends ApiBase {
  disks() {
    return this.client.call(SOCKET.STORAGE, SVC, 'DiskList', {})
  }

  pools() {
    return this.client.call(SOCKET.STORAGE, SVC, 'PoolList', {})
  }

  volumes() {
    return this.client.call(SOCKET.STORAGE, SVC, 'VolumeList', {})
  }

  smart() {
    return this.client.call(SOCKET.STORAGE, SVC, 'AllDiskSmartInfo', {})
  }
}
