#!/usr/bin/env node
import { Command } from 'commander'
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
import { registerTaskCommands } from './commands/task.js'

const program = new Command()

program
  .name('ugreen-nas')
  .description('Independent UGREEN NAS CLI (OpenCLI native, no official unc runtime)')
  .version('0.1.0')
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

program.parseAsync(process.argv).catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
