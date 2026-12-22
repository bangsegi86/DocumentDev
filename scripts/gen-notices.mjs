// Collect the license texts of every library bundled into the app into
// build/THIRD-PARTY-NOTICES.txt (shipped with it; Help > Open Source Licenses).
// Electron and Chromium notices are added by electron-builder itself.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = JSON.parse(readFileSync('package.json', 'utf8'))
// Everything the renderer imports; the rest of devDependencies is tooling.
const bundled = Object.keys(root.devDependencies).filter((n) =>
  /^(@tiptap\/|docx$|highlight\.js$|lowlight$|react$|react-dom$|zustand$)/.test(n)
)

const find = (name, from) => {
  for (let dir = from; ; dir = dirname(dir)) {
    const p = join(dir, 'node_modules', name)
    if (existsSync(join(p, 'package.json'))) return p
    if (dir === dirname(dir)) return null
  }
}

const seen = new Map()
const visit = (name, from) => {
  const dir = find(name, from)
  if (!dir || seen.has(dir) || name.startsWith('@types/')) return
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f))
  seen.set(dir, {
    title: `${pkg.name} ${pkg.version}`,
    license: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type ?? 'see text'),
    text: file ? readFileSync(join(dir, file), 'utf8').trim() : `License: ${pkg.license} (no license file in the package)`
  })
  for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir)
}
bundled.forEach((n) => visit(n, process.cwd()))

const list = [...seen.values()].sort((a, b) => a.title.localeCompare(b.title))
const line = '='.repeat(78)
mkdirSync('build', { recursive: true })
writeFileSync(
  'build/THIRD-PARTY-NOTICES.txt',
  `${root.productName ?? 'DocumentDev'} includes the following open source software.\n\n` +
    list.map((p) => `${line}\n${p.title} (${p.license})\n${line}\n${p.text}\n`).join('\n')
)
console.log(`notices: ${list.length} packages; licenses: ${[...new Set(list.map((p) => p.license))].join(', ')}`)
