import type { RpcMethodName, RpcServiceName } from './generated/catalog-types.js'

type ReadOperations = { [S in RpcServiceName]?: readonly RpcMethodName<S>[] }

// Explicitly reviewed unary reads. Catalog naming and is_dry_run fields do not imply replay safety.
const unaryReads: ReadOperations = {
  'ctlserv.Internal': ['GetOsIdentity', 'GetOsUpdateStatus', 'GetUgreenUserList', 'GetCreatedGroupList', 'GetUpsConfig'],
  'ctlserv.Hardware': [
    'GetCpuConfig', 'GetFanConfig', 'GetBeepConfig', 'GetLedConfig', 'GetPowerConfig', 'GetZramConfig',
  ],
  'ctlserv.Network': ['GetGeneralConfig', 'GetIfaceList'],
  'storage.Storage': ['DiskList', 'PoolList', 'VolumeList', 'AllDiskSmartInfo'],
  'taskserv.TaskManage': [
    'GetRunOverview', 'GetCpuMetric', 'GetGpuMetric', 'GetMemMetric', 'GetNetTraffic', 'GetDiskMetric', 'GetVolumeMetric',
    'GetProcessResource', 'GetServiceResource',
  ],
  'ugidl.filesystem.Filesystem': ['Stat', 'CategoryOrFileDirList', 'ReadFile', 'Md5sum', 'Sha256sum', 'Du', 'Getfattr'],
  'filemgr.Filemgr': ['GetQuota', 'getUserTag', 'GetTag', 'getFileTag', 'filterTag'],
  'app.App': ['GetAppStatus', 'GetAppDetail', 'Search', 'DetailList'],
  'docker.Docker': [
    'ContainerList', 'GetContainerLogs', 'GetComposeProjectList', 'GetComposeProjectLogs', 'ShowLocalImage', 'SearchImage',
    'CheckPortOccupiedByContainer', 'CheckDirUsedByContainer', 'GetAppUsage', 'HasAppUsingDiscreteGPU',
  ],
  'download.DownloadService': ['BatchGetDownloadTask'],
}

const replayable = new Set(Object.entries(unaryReads).flatMap(([service, methods]) =>
  methods.map((method) => `${service}/${method}`),
))

// Transport policy for audited reads. Unknown operations continue to require an explicit opt-in.
export function isReplayableRead(service: string, method: string): boolean {
  return replayable.has(`${service}/${method}`)
}
