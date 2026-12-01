import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, withCommonOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerSearchCommands(program: Command): void {
  const search = program.command('search').description('Universal search (streaming)')

  withCommonOptions(
    search
      .command('title')
      .description('Search by file name within authorized paths')
      .requiredOption('--query <query>', 'Search query')
      .requiredOption('--path <path>', 'Search root path (repeatable via comma-separated)')
      .option('--limit <n>', 'Max results', '20'),
  ).action(async (opts: { query: string; path: string; limit: string }, cmd) => {
    const json = isJson(cmd, program)
    try {
      const paths = opts.path.split(',').map((p) => p.trim()).filter(Boolean)
      const messages = await createClient(deviceId(program)).search.titleStream(
        {
          query: opts.query,
          search_paths: paths,
          include_subdirectories: true,
          max_result_count: Number(opts.limit) || 20,
        },
        60_000,
      )
      const last = messages[messages.length - 1] || {}
      printJson(
        {
          success: true,
          frames: messages.length,
          status: last.status,
          task_id: last.task_id,
          searched_total_count: last.searched_total_count,
          items: last.unordered_items || [],
        },
        json,
      )
    } catch (error) {
      printError(error, json)
    }
  })
}
