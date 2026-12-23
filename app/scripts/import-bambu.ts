// Refresh the bundled Bambu Lab catalogue (src/data/bambu-catalog.json).
//
//   npm run import:bambu                       # straight from GitHub
//   npm run import:bambu -- ../BambuStudio     # from a local clone of bambulab/BambuStudio
//
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { GITHUB_DIR, GITHUB_REPO, importCatalog, importFromGitHub } from '../src/data/bambuImport.ts'

const local = process.argv[2]
const out = new URL('../src/data/bambu-catalog.json', import.meta.url)

const catalog = local
  ? await importCatalog({
      source: `github.com/${GITHUB_REPO} (local clone)`,
      fetchText: async (f) => readFileSync(join(local, GITHUB_DIR, f), 'utf8'),
      listFiles: async () => readdirSync(join(local, GITHUB_DIR)),
    })
  : await importFromGitHub()

writeFileSync(out, JSON.stringify(catalog) + '\n')
const withTemps = catalog.materials.filter((m) => m.nozzle).length
console.log(`${catalog.colors.length} colours, ${catalog.materials.length} materials (${withTemps} with temperatures) → ${out.pathname}`)
