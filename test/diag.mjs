import { spawn, execSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import exe from 'electron'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const ps = () => execSync('powershell -c "Get-CimInstance Win32_Process -Filter \\"name=\'electron.exe\'\\" | % { \\"$($_.ProcessId) parent=$($_.ParentProcessId) $($_.CommandLine.Substring(0,[Math]::Min(260,$_.CommandLine.Length)))\\" }"').toString()
for (const extra of [[], ['--inspect=0', '--remote-debugging-port=0']]) {
  const ud = mkdtempSync(join(tmpdir(), 'dg-'))
  const run = () => { const p = spawn(exe, [...extra, 'out/main/index.js', '--no-sandbox', `--user-data-dir=${ud}`], { stdio: 'ignore' }); p.t = Date.now(); p.on('exit', (c) => { p.code = c; p.after = Date.now() - p.t }); return p }
  console.log('== extra', extra.join(' '))
  const a = run(); await wait(6000); console.log('first alive', a.code === undefined)
  a.kill('SIGKILL'); await wait(1500)
  console.log('left after kill:\n' + ps(), readdirSync(ud).filter((f) => /lock/i.test(f)))
  for (let i = 0; i < 4; i++) { const b = run(); await wait(4000); console.log(`try ${i}: exited=${b.code} after=${b.after}`); if (b.code === undefined) { b.kill('SIGKILL'); await wait(1500); } }
  try { execSync('taskkill /F /IM electron.exe') } catch {}
}
