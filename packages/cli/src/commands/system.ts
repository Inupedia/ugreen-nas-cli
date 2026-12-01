import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerSystemCommands(program: Command): void {
  withCommonOptions(
    program.command('doctor').description('Connectivity and capability probe (read-only)'),
  ).action(async (_opts, cmd) => {
    const json = isJson(cmd, program)
    try {
      const client = createClient(deviceId(program))
      const endpoint = await client.connect()
      const checks: Record<string, unknown> = { endpoint, tlsMode: client.tlsMode }
      try {
        checks.osIdentity = await client.ctl.osIdentity()
        checks.osIdentityOk = true
      } catch (e) {
        checks.osIdentityOk = false
        checks.osIdentityError = (e as Error).message
      }
      try {
        checks.overview = await client.task.overview()
        checks.overviewOk = true
      } catch (e) {
        checks.overviewOk = false
        checks.overviewError = (e as Error).message
      }
      try {
        checks.volumes = await client.storage.volumes()
        checks.volumesOk = true
      } catch (e) {
        checks.volumesOk = false
        checks.volumesError = (e as Error).message
      }
      printJson({ success: true, checks }, json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(program.command('ping').description('Resolve endpoint and fetch OS identity')).action(
    async (_opts, cmd) => {
      const json = isJson(cmd, program)
      try {
        const client = createClient(deviceId(program))
        printJson(await client.ping(), json)
      } catch (error) {
        printError(error, json)
      }
    },
  )
}
