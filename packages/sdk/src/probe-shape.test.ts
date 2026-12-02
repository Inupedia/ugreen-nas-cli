import { describe, expect, it } from 'vitest'
import { assessProbe } from './probe-shape.js'

describe('compatibility probe shape', () => {
  it('rejects an empty object', () => {
    expect(assessProbe('storage.volumes', {})).toEqual({ state: 'unknown', code: 'unexpected_response' })
    expect(assessProbe('ctl.users', {})).toEqual({ state: 'unknown', code: 'unexpected_response' })
  })

  it('checks storage capacity and volume structure', () => {
    expect(assessProbe('storage.volumes', { volumes: [] })).toEqual({ state: 'unknown', code: 'empty_volumes' })
    expect(assessProbe('storage.volumes', {
      volumes: [{ info: { name: 'volume1', total: 100, used: 40 } }],
    })).toEqual({ state: 'supported' })
    expect(assessProbe('storage.volumes', {
      volumes: [{ info: { name: 'volume1', total: 10, used: 40 } }],
    }).state).toBe('unknown')
  })

  it('checks file list, docker, metrics, and interfaces', () => {
    expect(assessProbe('file.list', {
      data: { file_list: { total: 1, files: [{ path: '/volume1/share', name: 'share', file_type: 1 }] } },
    })).toEqual({ state: 'supported' })
    expect(assessProbe('docker.containers', { result: [] })).toEqual({ state: 'supported', checked: 'empty' })
    expect(assessProbe('docker.containers', {
      result: [{ container_id: 'abc', name: 'photos', status: 'CONTAINER_DETAIL_STATUS_RUNNING' }],
    })).toEqual({ state: 'supported' })
    expect(assessProbe('docker.containers', { result: [{ name: 'photos' }] }).state).toBe('unknown')
    expect(assessProbe('task.cpu', { used_percent: 12.5 })).toEqual({ state: 'supported' })
    expect(assessProbe('task.cpu', { used_percent: 140 }).state).toBe('unknown')
    expect(assessProbe('task.memory', { used_percent: 40, total: 8000, available: 4800 })).toEqual({ state: 'supported' })
    expect(assessProbe('ctl.interfaces', {
      ifaces: [{ interface: 'eth0', status: 'ENABLE_STATUS_ENABLED', connection: 'CONNECT_STATUS_CONNECTED', ipv4: { ip_addr: '192.168.1.2' } }],
    })).toEqual({ state: 'supported' })
    expect(assessProbe('ctl.interfaces', {
      ifaces: [{ interface: 'eth0', status: 'ENABLE_STATUS_ENABLED' }],
    }).state).toBe('unknown')
  })
})
