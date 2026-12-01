import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerStorageCommands(program: Command): void {
  const storage = program.command('storage').description('Storage manager (read-only)')
  for (const [name, method] of [
    ['disks', 'disks'], ['pools', 'pools'], ['volumes', 'volumes'], ['smart', 'smart'],
  ] as const) {
    withCommonOptions(storage.command(name).description(`List ${name}`)).action(async (_o, cmd) => {
      const json = isJson(cmd, program)
      try { printJson(await createClient(deviceId(program)).storage[method](), json) }
      catch (error) { printError(error, json) }
    })
  }
}
