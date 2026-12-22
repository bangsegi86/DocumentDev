// Runs the end-to-end test files side by side and fails if any of them fails.
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import 'electron' // downloads the binary on first use; do it once, before the parallel runs

const here = dirname(fileURLToPath(import.meta.url))
const codes = await Promise.all(
  ['features.mjs', 'safety.mjs', 'paste.mjs', 'projects.mjs'].map(
    (file) =>
      new Promise((done) => {
        const p = spawn(process.execPath, [join(here, file)], { stdio: ['ignore', 'pipe', 'inherit'] })
        let out = ''
        p.stdout.on('data', (d) => (out += d))
        p.on('exit', (code) => {
          console.log(`\n######## ${file}\n${out}`)
          done(code ?? 1)
        })
      })
  )
)
process.exit(codes.every((c) => c === 0) ? 0 : 1)
