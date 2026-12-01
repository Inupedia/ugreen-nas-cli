import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerTaskCommands(program: Command): void {
  const task = program.command('task').description('Task / resource manager')
  const entries = [
    ['overview', 'overview', 'Runtime overview'],
    ['cpu', 'cpu', 'CPU metrics'],
    ['gpu', 'gpu', 'GPU metrics'],
    ['mem', 'memory', 'Memory metrics'],
    ['net', 'network', 'Network traffic'],
    ['disk', 'disk', 'Disk metrics'],
    ['volume', 'volume', 'Volume metrics'],
    ['process', 'processes', 'Process resources'],
    ['service', 'services', 'Service resources'],
  ] as const

  for (const [name, method, desc] of entries) {
    withCommonOptions(task.command(name).description(desc)).action(async (_o, cmd) => {
      const json = isJson(cmd, program)
      try {
        printJson(await createClient(deviceId(program)).task[method](), json)
      } catch (error) {
        printError(error, json)
      }
    })
  }
}
