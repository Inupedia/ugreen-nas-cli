import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerCtlCommands(program: Command): void {
  const ctl = program.command('ctl').description('Control panel (read-only by default)')

  withCommonOptions(ctl.command('os-identity').description('Get OS identity')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).ctl.osIdentity(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(ctl.command('os-update-status').description('OS update status')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).ctl.osUpdateStatus(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(ctl.command('users').description('List users')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).ctl.users(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(ctl.command('groups').description('List groups')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).ctl.groups(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(ctl.command('network').description('Network general config')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).ctl.networkGeneral(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(ctl.command('ifaces').description('List network interfaces')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).ctl.interfaces(), json) }
    catch (error) { printError(error, json) }
  })

  const hw = ctl.command('hardware').description('Hardware settings (read-only)')
  for (const [name, method] of [
    ['fan', 'fanConfig'], ['beep', 'beepConfig'], ['cpu', 'cpuConfig'],
    ['led', 'ledConfig'], ['power', 'powerConfig'], ['ups', 'upsConfig'], ['zram', 'zramConfig'],
  ] as const) {
    withCommonOptions(hw.command(name).description(`Read ${name} config`)).action(async (_o, cmd) => {
      const json = isJson(cmd, program)
      try { printJson(await createClient(deviceId(program)).ctl[method](), json) }
      catch (error) { printError(error, json) }
    })
  }
}
