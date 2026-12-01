import type { Command } from 'commander'
import { UgreenNasClient } from '@inupedia/ugreen-nas-sdk'
import { loadConfig, saveConfig } from '../lib/config.js'
import { credentialAccount, credentialStoreWarning, keychainDelete, keychainSet, promptHidden, readTokenStdin } from '../lib/credentials.js'
import { isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'
import { CLI_USER_AGENT } from '../lib/version.js'

async function resolveLoginToken(opts: { token?: string; tokenStdin?: boolean }): Promise<string> {
  if (opts.tokenStdin) return readTokenStdin()
  if (opts.token) return opts.token
  const fromEnv = process.env.UGREEN_NAS_TOKEN?.trim()
  if (fromEnv) return fromEnv
  return promptHidden('Access token: ')
}

export function registerAuthCommands(program: Command): void {
  const auth = program.command('auth').description('Authentication and device profiles')

  withCommonOptions(
    auth.command('login')
      .description('Verify credentials and optionally save a device profile')
      .requiredOption('--endpoint <endpoint>', 'NAS URL, IP, or UGREENlink ID')
      .option('--token <token>', 'Access token. Visible in the process list; prefer stdin, env, or the keychain')
      .option('--token-stdin', 'Read the access token from stdin', false)
      .option('--id <id>', 'Device profile id', 'default')
      .option('--save', 'Persist endpoint (token only if --save-token)', false)
      .option('--save-token', 'Store the token in the OS keychain, or a 0600 config file if that is unavailable', false)
      .option('--tls <mode>', 'TLS mode: strict | tofu | insecure', 'strict'),
  ).action(async (opts, cmd) => {
    const json = isJson(cmd, program)
    try {
      if (opts.token) {
        process.stderr.write('Warning: --token is visible in the process list. Prefer --token-stdin, UGREEN_NAS_TOKEN, or the keychain.\n')
      }
      const token = await resolveLoginToken(opts)
      const client = new UgreenNasClient({
        endpoint: opts.endpoint,
        token,
        tls: { mode: opts.tls },
        userAgent: CLI_USER_AGENT,
      })
      const result = await client.ping()
      let tokenStored: 'keychain' | 'config' | 'none' = 'none'
      if (opts.save) {
        const cfg = loadConfig()
        const previous = cfg.devices[opts.id]
        const endpointChanged = Boolean(previous && previous.endpoint.trim().toLowerCase() !== String(opts.endpoint).trim().toLowerCase())
        if (endpointChanged && previous) {
          keychainDelete(credentialAccount(opts.id, previous.endpoint))
          keychainDelete(credentialAccount(opts.id, previous.credentialEndpoint || previous.endpoint))
          keychainDelete(opts.id)
        }
        const device: {
          id: string
          endpoint: string
          tlsMode: typeof opts.tls
          token?: string
          credentialEndpoint?: string
        } = {
          id: opts.id,
          endpoint: opts.endpoint,
          tlsMode: opts.tls,
        }
        if (opts.saveToken) {
          device.credentialEndpoint = opts.endpoint
          if (keychainSet(credentialAccount(opts.id, opts.endpoint), token)) tokenStored = 'keychain'
          else {
            device.token = token
            tokenStored = 'config'
            process.stderr.write(`Warning: ${credentialStoreWarning()}\n`)
          }
        } else if (!endpointChanged && previous?.token) {
          device.token = previous.token
          device.credentialEndpoint = previous.credentialEndpoint
        }
        cfg.devices[opts.id] = device
        cfg.defaultDevice = opts.id
        saveConfig(cfg)
      }
      printJson({ success: true, authenticated: true, endpoint: result.endpoint, identity: result.identity, overview: result.overview, probe: result.probe, saved: Boolean(opts.save), tokenStored }, json)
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
