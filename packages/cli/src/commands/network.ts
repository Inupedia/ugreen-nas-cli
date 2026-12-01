import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerNetworkCommands(program: Command): void {
  const network = program.command('network').description('Network settings (read-only)')

  withCommonOptions(network.command('general').description('Gateway / DNS / proxy')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).ctl.networkGeneral(), json)
    } catch (error) {
      printError(error, json)
    }
  })

  const iface = network.command('iface').description('Network interfaces')
  withCommonOptions(iface.command('ls').description('List interfaces')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).ctl.interfaces(), json)
    } catch (error) {
      printError(error, json)
    }
  })
}
