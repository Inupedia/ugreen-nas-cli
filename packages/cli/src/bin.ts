#!/usr/bin/env node
import { redactSecrets } from '@inupedia/ugreen-nas-sdk'
import { Command } from 'commander'
import { CLI_VERSION } from './lib/version.js'
import { registerAppCommands } from './commands/app.js'
import { registerAuthCommands } from './commands/auth.js'
import { registerCtlCommands } from './commands/ctl.js'
import { registerDockerCommands } from './commands/docker.js'
import { registerDownloadCommands } from './commands/download.js'
import { registerFileCommands } from './commands/file.js'
import { registerNetworkCommands } from './commands/network.js'
import { registerSearchCommands } from './commands/search.js'
import { registerStorageCommands } from './commands/storage.js'
import { registerSystemCommands } from './commands/system.js'
import { registerMcpCommand } from './commands/mcp.js'
import { registerTaskCommands } from './commands/task.js'
import { isUncCompatArgv } from './unc-compat/args.js'
import { runUncCompat } from './unc-compat/run.js'

const program = new Command()

program
  .name('ugreen-nas')
  .description('Independent UGREEN NAS CLI (OpenCLI native, no official unc runtime)')
  .version(CLI_VERSION)
  .option('-j, --json', 'JSON output', false)
  .option('-d, --device <id>', 'Device id from config')

registerAuthCommands(program)
registerSystemCommands(program)
registerCtlCommands(program)
registerFileCommands(program)
registerSearchCommands(program)
registerStorageCommands(program)
registerTaskCommands(program)
registerDockerCommands(program)
registerAppCommands(program)
registerDownloadCommands(program)
registerNetworkCommands(program)
registerMcpCommand(program)

const args = process.argv.slice(2)
const pending = isUncCompatArgv(args) ? runUncCompat(args) : program.parseAsync(process.argv)
pending.catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(redactSecrets(message))
  process.exit(1)
})
