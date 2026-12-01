import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

export class CtlApi extends ApiBase {
  osIdentity() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Internal', 'GetOsIdentity', {})
  }

  osUpdateStatus() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Internal', 'GetOsUpdateStatus', {})
  }

  users() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Internal', 'GetUgreenUserList', {})
  }

  groups() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Internal', 'GetCreatedGroupList', {})
  }

  cpuConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Hardware', 'GetCpuConfig', {})
  }

  fanConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Hardware', 'GetFanConfig', {})
  }

  beepConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Hardware', 'GetBeepConfig', {})
  }

  ledConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Hardware', 'GetLedConfig', {})
  }

  powerConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Hardware', 'GetPowerConfig', {})
  }

  upsConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Internal', 'GetUpsConfig', {})
  }

  zramConfig() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Hardware', 'GetZramConfig', {})
  }

  networkGeneral() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Network', 'GetGeneralConfig', {})
  }

  interfaces() {
    return this.client.call(SOCKET.CTL, 'ctlserv.Network', 'GetIfaceList', { value: 'all' })
  }
}
