import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerDownloadCommands(program: Command): void {
  const download = program.command('download').description('Download Center')

  withCommonOptions(download.command('ls').description('List download tasks')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).download.list(), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(download.command('status').argument('<taskId>', 'Task id')).action(async (taskId: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).download.status([taskId]), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(
    download.command('create').argument('<url>', 'HTTPS URL').argument('<path>', 'Destination dir'),
  ).action(async (url: string, path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).download.create(url, path), json)
    } catch (error) {
      printError(error, json)
    }
  })

  for (const [name, method] of [
    ['pause', 'pause'],
    ['resume', 'resume'],
    ['retry', 'retry'],
    ['rm', 'remove'],
  ] as const) {
    withCommonOptions(download.command(name).argument('<taskId>', 'Task id')).action(async (taskId: string, _o, cmd) => {
      const json = isJson(cmd, program)
      try {
        printJson(await createClient(deviceId(program)).download[method]([taskId]), json)
      } catch (error) {
        printError(error, json)
      }
    })
  }
}
