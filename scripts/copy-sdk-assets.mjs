import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'packages/sdk/data/catalog.json')
const dest = join(root, 'packages/sdk/dist/data/catalog.json')
mkdirSync(dirname(dest), { recursive: true })
copyFileSync(src, dest)
console.log('copied catalog.json -> dist/data/')
