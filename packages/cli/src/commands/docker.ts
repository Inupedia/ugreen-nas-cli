import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, mutationFrom, withCommonOptions, withMutationOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerDockerCommands(program: Command): void {
  const docker = program.command('docker').description('Docker (read-only by default)')

  withCommonOptions(docker.command('ps').description('List containers')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.containers(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(docker.command('images').description('List local images')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.images(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(docker.command('compose').description('List compose projects')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.composeProjects(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(
    docker.command('search').argument('<query>', 'Image query').description('Search image registry'),
  ).action(async (query: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.searchImages(query), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(
    docker.command('port-check').argument('<port>', 'Port number').option('--protocol <proto>', 'tcp|udp', 'tcp'),
  ).action(async (port: string, opts: { protocol?: string }, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(
        await createClient(deviceId(program)).docker.portCheck(Number(port), (opts.protocol as 'tcp'|'udp') || 'tcp'),
        json,
      )
    } catch (error) { printError(error, json) }
  })

  withCommonOptions(docker.command('dir-check').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.dirCheck(path), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(
    docker.command('stats').description('App resource usage').option('--app-id <id>', 'App id (repeatable comma-separated)'),
  ).action(async (opts: { appId?: string }, cmd) => {
    const json = isJson(cmd, program)
    try {
      const ids = (opts.appId || '').split(',').map((s) => s.trim()).filter(Boolean)
      printJson(await createClient(deviceId(program)).docker.stats(ids), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(
    docker
      .command('gpu-check')
      .description('Discrete GPU usage')
      .option('--vendor <vendor>', 'NVIDIA|AMD|INTEL', 'NVIDIA'),
  ).action(async (opts: { vendor?: string }, cmd) => {
    const json = isJson(cmd, program)
    try {
      const vendor = (opts.vendor || 'NVIDIA').toUpperCase() as 'NVIDIA' | 'AMD' | 'INTEL'
      printJson(await createClient(deviceId(program)).docker.gpuCheck(vendor), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(docker.command('logs').argument('<container>', 'Container id')).action(async (container: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.logs(container), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(docker.command('start').argument('<container>', 'Container id')).action(async (container: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.start(container), json) }
    catch (error) { printError(error, json) }
  })

  for (const name of ['stop', 'restart'] as const) {
    withMutationOptions(withCommonOptions(docker.command(name).argument('<container>', 'Container id'))).action(async (container: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
      const json = isJson(cmd, program)
      try { printJson(await createClient(deviceId(program)).docker[name](container, mutationFrom(opts)), json) }
      catch (error) { printError(error, json) }
    })
  }

  withCommonOptions(docker.command('pull').argument('<image>', 'Image')).action(async (image: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.pullImage(image), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(docker.command('compose-logs').argument('<project>', 'Project')).action(async (project: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.composeLogs(project), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(docker.command('compose-start').argument('<project>', 'Project')).action(async (project: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).docker.composeStart(project), json) }
    catch (error) { printError(error, json) }
  })

  for (const [cliName, method] of [
    ['compose-stop', 'composeStop'],
    ['compose-restart', 'composeRestart'],
    ['compose-delete', 'composeDelete'],
  ] as const) {
    withMutationOptions(withCommonOptions(docker.command(cliName).argument('<project>', 'Project'))).action(async (project: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
      const json = isJson(cmd, program)
      try { printJson(await createClient(deviceId(program)).docker[method](project, mutationFrom(opts)), json) }
      catch (error) { printError(error, json) }
    })
  }

}
