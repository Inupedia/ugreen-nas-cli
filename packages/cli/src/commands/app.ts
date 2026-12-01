import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, mutationFrom, withCommonOptions, withMutationOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerAppCommands(program: Command): void {
  const app = program.command('app').description('App Center')

  withCommonOptions(
    app.command('ls').description('List apps').option('--installed', 'Installed only', false),
  ).action(async (opts: { installed?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).app.list({ inst_only: Boolean(opts.installed) }), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(app.command('search').argument('<query>', 'Keyword')).action(async (query: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).app.search(query), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(app.command('get').argument('<appId>', 'App id')).action(async (appId: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).app.get(appId), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(
    app.command('status').description('Get app status').argument('[appId]', 'App id', 'com.ugreen.appmgr'),
  ).action(async (appId: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).app.status([appId]), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(app.command('start').argument('<appId>', 'App id')).action(async (appId: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).app.start(appId), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withMutationOptions(withCommonOptions(app.command('stop').argument('<appId>', 'App id'))).action(async (appId: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).app.stop(appId, mutationFrom(opts)), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withMutationOptions(
    withCommonOptions(
      app
        .command('install')
        .argument('<appId>', 'App id')
        .requiredOption('--volume <volume>', 'Install volume e.g. /volume1'),
    ),
  ).action(async (appId: string, opts: { volume: string; yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try {
      const frames = await createClient(deviceId(program)).app.installStream({
        app_id: appId,
        path: opts.volume,
        no_start: true,
        ...mutationFrom(opts),
      })
      printJson({ success: true, frames }, json)
    } catch (error) {
      printError(error, json)
    }
  })

  withMutationOptions(withCommonOptions(app.command('update').argument('<appId>', 'App id'))).action(async (appId: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try {
      const frames = await createClient(deviceId(program)).app.updateStream({ app_id: appId, ...mutationFrom(opts) })
      printJson({ success: true, frames }, json)
    } catch (error) {
      printError(error, json)
    }
  })

  withMutationOptions(withCommonOptions(app.command('uninstall').argument('<appId>', 'App id'))).action(async (appId: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try {
      const frames = await createClient(deviceId(program)).app.uninstallStream({ app_id: appId, ...mutationFrom(opts) })
      printJson({ success: true, frames }, json)
    } catch (error) {
      printError(error, json)
    }
  })
}
