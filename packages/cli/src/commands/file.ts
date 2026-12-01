import type { Command } from 'commander'
import { createClient } from '../lib/client.js'
import { deviceId, isJson, mutationFrom, withCommonOptions, withMutationOptions } from '../lib/opts.js'
import { printError, printJson } from '../lib/output.js'

export function registerFileCommands(program: Command): void {
  const file = program.command('file').description('File manager operations')

  withCommonOptions(file.command('stat').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.stat(path), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(
    file
      .command('ls')
      .argument('[path]', 'NAS path (optional when --root is set)')
      .option(
        '--root <type>',
        'Root folder type: personal|shared|user|favorites|network|tag',
      ),
  ).action(async (path: string | undefined, opts: { root?: string }, cmd) => {
    const json = isJson(cmd, program)
    const rootMap: Record<string, string> = {
      personal: 'ROOT_FOLDER_TYPE_PERSONAL_FOLDER',
      shared: 'ROOT_FOLDER_TYPE_SHARED_FOLDER',
      user: 'ROOT_FOLDER_TYPE_USER_FOLDER',
      favorites: 'ROOT_FOLDER_TYPE_FAVORITES',
      network: 'ROOT_FOLDER_TYPE_NETWORK_FOLDER',
      tag: 'ROOT_FOLDER_TYPE_TAG',
    }
    try {
      const options: Record<string, unknown> = {}
      if (opts.root) {
        const mapped = rootMap[opts.root]
        if (!mapped) throw new Error(`Unknown --root ${opts.root}`)
        options.root_type = mapped
      }
      printJson(await createClient(deviceId(program)).file.list(path, options), json)
    } catch (error) {
      printError(error, json)
    }
  })

  withCommonOptions(
    file.command('cat').argument('<path>', 'NAS path').option('--offset <n>', 'Byte offset').option('--length <n>', 'Byte length'),
  ).action(async (path: string, opts: { offset?: string; length?: string }, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).file.read(path, { offset: opts.offset, length: opts.length }), json)
    } catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('mkdir').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.mkdir(path), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(
    file.command('rm').argument('<path>', 'NAS path').option('--forever', 'Permanent delete (R3). Recycle delete is R2', false),
  )).action(async (path: string, opts: { forever?: boolean; yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.remove(path, { forever: Boolean(opts.forever), ...mutationFrom(opts) }), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(
    file.command('tee').argument('<path>', 'NAS path').argument('<content>', 'UTF-8 content'),
  )).action(async (path: string, content: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.writeOrCreate(path, content, mutationFrom(opts)), json) }
    catch (error) { printError(error, json) }
  })


  withCommonOptions(file.command('md5sum').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.md5sum(path), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('sha256sum').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.sha256sum(path), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('du').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.du(path), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(
    file.command('find').argument('<path>', 'Root path').argument('<pattern>', 'Name pattern').option('--limit <n>', 'Limit', '100'),
  ).action(async (path: string, pattern: string, opts: { limit?: string }, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(await createClient(deviceId(program)).file.find(path, pattern, { limit: Number(opts.limit) || 100 }), json)
    } catch (error) { printError(error, json) }
  })


  withCommonOptions(file.command('ls-root').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.list(path, { page: 1, limit: 100 }), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('touch').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.createFile(path), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(file.command('cp').argument('<source>', 'Source').argument('<destination>', 'Destination'))).action(async (source: string, destination: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.copyOrMove(source, destination, false, mutationFrom(opts)), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(file.command('mv').argument('<source>', 'Source').argument('<destination>', 'Destination'))).action(async (source: string, destination: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.copyOrMove(source, destination, true, mutationFrom(opts)), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('getfattr').argument('<path>', 'NAS path').option('--name <attr>', 'Attribute name')).action(async (path: string, opts: { name?: string }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.getfattr(path, opts.name), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('quota-get').argument('[path]', 'NAS path')).action(async (path: string | undefined, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.getQuota(path), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(file.command('quota-set').argument('<path>', 'NAS path').argument('<quotaMb>', 'Quota MB'))).action(async (path: string, quotaMb: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.setQuota(path, Number(quotaMb), mutationFrom(opts)), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('tag-list')).action(async (_o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.listTags(), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('tag-get').option('--id <tagId>', 'Tag id').option('--name <name>', 'Tag name')).action(async (opts: { id?: string; name?: string }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.getTag({ tagId: opts.id, name: opts.name }), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('tag-add').argument('<name>', 'Tag name').argument('<color>', 'Color #RRGGBB')).action(async (name: string, color: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.addTag(name, color), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(file.command('tag-delete').argument('<tagId>', 'Tag id'))).action(async (tagId: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.deleteTag(tagId, mutationFrom(opts)), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('tag-file-get').argument('<path>', 'NAS path')).action(async (path: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.getFileTags(path), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('tag-filter').argument('<path>', 'NAS path').argument('<tagId>', 'Tag id')).action(async (path: string, tagId: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.filterByTag(path, tagId), json) }
    catch (error) { printError(error, json) }
  })

  withCommonOptions(file.command('tag-file-add').argument('<path>', 'NAS path').argument('<tagId>', 'Tag id')).action(async (path: string, tagId: string, _o, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.addFileTag(path, tagId), json) }
    catch (error) { printError(error, json) }
  })

  withMutationOptions(withCommonOptions(file.command('tag-file-delete').argument('<path>', 'NAS path').argument('<tagId>', 'Tag id'))).action(async (path: string, tagId: string, opts: { yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try { printJson(await createClient(deviceId(program)).file.deleteFileTag(path, tagId, mutationFrom(opts)), json) }
    catch (error) { printError(error, json) }
  })


  withMutationOptions(
    withCommonOptions(
      file
        .command('upload')
        .argument('<local>', 'Local file path')
        .argument('<remote>', 'Remote NAS path')
        .option('--on-conflict <mode>', 'rename|skip|replace', 'rename'),
    ),
  ).action(async (local: string, remote: string, opts: { onConflict?: string; yes?: boolean; dryRun?: boolean }, cmd) => {
    const json = isJson(cmd, program)
    try {
      printJson(
        await createClient(deviceId(program)).file.uploadFrom(remote, local, {
          onConflict: (opts.onConflict as 'rename' | 'skip' | 'replace') || 'rename',
          ...mutationFrom(opts),
        }),
        json,
      )
    } catch (error) { printError(error, json) }
  })

}
