import type { Command } from 'commander'
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'
import { loadConfig, saveConfig } from '../lib/config.js'
import { isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerAuthCommands(program: Command): void {
  const auth = program.command('auth').description('Authentication and device profiles')

  withCommonOptions(
    auth.command('login')
      .description('Verify credentials and optionally save a device profile')
      .requiredOption('--endpoint <endpoint>', 'NAS URL, IP, or UGREENlink ID')
      .requiredOption('--token <token>', 'OpenCLI access token (ugpoa_v1...)')
      .option('--id <id>', 'Device profile id', 'default')
      .option('--save', 'Persist endpoint (token only if --save-token)', false)
      .option('--save-token', 'Also persist token to config (0600). Prefer env vars.', false)
      .option('--tls <mode>', 'TLS mode: strict | tofu | insecure', 'strict'),
  ).action(async (opts, cmd) => {
    const json = isJson(cmd, program)
    try {
      const client = new UgreenNasClient({ endpoint: opts.endpoint, token: opts.token, tls: { mode: opts.tls } })
      const result = await client.ping()
      if (opts.save) {
        const cfg = loadConfig()
        cfg.devices[opts.id] = {
          id: opts.id,
          endpoint: opts.endpoint,
          tlsMode: opts.tls,
          ...(opts.saveToken ? { token: opts.token } : {}),
        }
        cfg.defaultDevice = opts.id
        saveConfig(cfg)
      }
      printJson({ success: true, authenticated: true, endpoint: result.endpoint, identity: result.identity, overview: result.overview, probe: result.probe, saved: Boolean(opts.save) }, json)
    } catch (error) { printError(error, json) }
  })

  withCommonOptions(auth.command('status').description('Check current credentials / connectivity')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try {
      const { createClient } = await import('../lib/client.js')
      const client = createClient(program.opts().device)
      const result = await client.ping()
      printJson({ success: true, authenticated: true, ...result }, json)
    } catch (error) { printError(error, json) }
  })
}
