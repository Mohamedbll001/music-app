import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

const packages = [
  '@fontsource-variable/dm-sans',
  '@fontsource/instrument-serif',
  'idb',
  'jose',
  'lucide-react',
  'react',
  'react-dom',
  'scheduler',
  'tailwindcss',
  'music-metadata',
  'strtok3',
  '@borewit/text-codec',
  '@tokenizer/token',
  'media-typer',
  'obug',
  'token-types',
  'win-guid',
  'ieee754',
]
const notices = packages.map((pkg) => {
  const directory = 'node_modules/' + pkg + '/'
  const license = readdirSync(directory).find((name) => /^LICENSE(\..*)?$/i.test(name))
  if (!license) throw new Error('Missing license for ' + pkg)
  return pkg + '\n\n' + readFileSync(directory + license, 'utf8')
})
writeFileSync('dist/licenses.txt', notices.join('\n\n'))

// Include dynamically imported tag parsers and fonts on the first online load.
const assets = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((file) => file.isFile() && !['_headers', 'sw.js'].includes(file.name))
  .map((f) => (f.parentPath + '/' + f.name).replaceAll('\\', '/').replace(/^dist/, ''))
  .sort()
const template = readFileSync('scripts/worker.js', 'utf8')
const hash = createHash('sha256').update(template)
for (const path of assets) hash.update(path).update(readFileSync('dist' + path))
writeFileSync(
  'dist/sw.js',
  template
    .replace('ASSET_LIST', JSON.stringify(assets))
    .replace('BUILD_ID', hash.digest('hex').slice(0, 16)),
)
