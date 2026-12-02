import { Option, type Command } from 'commander'
import { OpenCLIError, UgreenNasClient } from '@inupedia/ugreen-nas-sdk'
import { loadConfig, sameEndpoint, saveConfig, type DeviceConfig } from '../lib/config.js'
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

function validateId(id: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id)) throw new Error('Device ID must be 1–40 letters, digits, underscores or hyphens.')
}

function deleteProfileSecrets(profile: DeviceConfig): void {
  keychainDelete(credentialAccount(profile.id, profile.endpoint))
  if (profile.credentialEndpoint && profile.credentialEndpoint !== profile.endpoint) {
    keychainDelete(credentialAccount(profile.id, profile.credentialEndpoint))
  }
  keychainDelete(profile.id)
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
      .addOption(new Option('--tls <mode>', 'TLS certificate policy').choices(['strict', 'tofu', 'insecure']).default('strict')),
  ).action(async (opts, cmd) => {
    const json = isJson(cmd, program)
    try {
      validateId(opts.id)
      if (opts.token && opts.tokenStdin) throw new Error('Use only one of --token or --token-stdin.')
      const shouldSave = opts.save || opts.saveToken
      if (shouldSave) loadConfig()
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
      const result = await client.ping().finally(() => client.close())
      let tokenStored: 'keychain' | 'config' | 'none' = 'none'
      if (shouldSave) {
        const cfg = loadConfig()
        const previous = cfg.devices[opts.id]
        const endpointChanged = Boolean(previous && !sameEndpoint(previous.endpoint, opts.endpoint))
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
        } else if (!endpointChanged && previous) {
          device.token = previous.token
          device.credentialEndpoint = previous.credentialEndpoint
        }
        cfg.devices[opts.id] = device
        cfg.defaultDevice = opts.id
        saveConfig(cfg)
        if (endpointChanged && previous) deleteProfileSecrets(previous)
      }
      printJson({ success: true, authenticated: true, endpoint: result.endpoint, identity: result.identity, overview: result.overview, probe: result.probe, saved: Boolean(shouldSave), tokenStored }, json)
    } catch (error) { printError(error, json) }
  })

  withCommonOptions(auth.command('list').description('List saved devices without credentials')).action((_opts, cmd) => {
    const json = isJson(cmd, program)
    try {
      const { devices, defaultDevice } = loadConfig()
      printJson({ success: true, defaultDevice, devices: Object.values(devices).map(({ id, endpoint, tlsMode }) =>
        ({ id, endpoint, tlsMode })) }, json)
    } catch (error) { printError(error, json) }
  })

  for (const action of ['use', 'forget'] as const) {
    const description = action === 'use' ? 'Set the default device profile' : 'Remove a local profile and its stored credentials'
    withCommonOptions(auth.command(action).description(description).argument('<id>')).action((id, _opts, cmd) => {
      const json = isJson(cmd, program)
      try {
        const cfg = loadConfig()
        const device = cfg.devices[id]
        if (!device) throw new OpenCLIError(`Device "${id}" is not in the config.`, { code: 'device_not_found' })
        if (action === 'use') cfg.defaultDevice = id
        else {
          delete cfg.devices[id]
          if (cfg.defaultDevice === id) cfg.defaultDevice = Object.keys(cfg.devices)[0]
        }
        saveConfig(cfg)
        if (action === 'forget') deleteProfileSecrets(device)
        printJson({ success: true, id, defaultDevice: cfg.defaultDevice }, json)
      } catch (error) { printError(error, json) }
    })
  }

  withCommonOptions(auth.command('status').description('Check current credentials / connectivity')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try {
      const { createClient } = await import('../lib/client.js')
      const client = createClient(program.opts().device)
      const result = await client.ping().finally(() => client.close())
      printJson({ success: true, authenticated: true, ...result }, json)
    } catch (error) { printError(error, json) }
  })
}
