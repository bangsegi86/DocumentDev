// Shared helpers for the end-to-end tests: launch the real app (Electron)
// under Playwright and drive it.
//
// DOCDEV_EXE=path/to/DocumentDev.exe tests a packaged app instead of out/.
//
// File dialogs are answered by the test (queued paths); everything else —
// IPC, saving, menus, PDF/Word export — is the real app.

import { _electron as electron } from 'playwright-core'
import electronPath from 'electron'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asHtmlFile, sampleDoc } from '../fixtures.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const mainJs = join(root, 'out/main/index.js')
const packagedExe = process.env.DOCDEV_EXE && resolve(root, process.env.DOCDEV_EXE)
export const exePath = packagedExe || electronPath
export const exeArgs = [...(packagedExe ? [] : [mainJs]), '--no-sandbox', '--lang=ko']
if (!packagedExe && !existsSync(mainJs)) {
  console.error('out/main/index.js is missing — run "npm run build" first (npm run test:e2e does it for you).')
  process.exit(1)
}

export const work = mkdtempSync(join(tmpdir(), 'docdev-e2e-'))
export const samplePath = join(work, '예시 인터페이스 정의서.html')
writeFileSync(samplePath, asHtmlFile(sampleDoc()))
export const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

export function docHtml(title, text) {
  const payload = { version: 1, title, lang: 'ko', theme: {}, tiptapDoc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }
  return `<html><body><p>${text}</p><script id="docdev-data" type="application/json">${JSON.stringify(payload)}</script></body></html>`
}

// ---- tiny test runner -------------------------------------------------------
const results = []
const running = new AsyncLocalStorage()

export function check(name, cond, detail = '') {
  const suite = running.getStore()
  results.push({ name: `${suite.name} › ${name}`, ok: !!cond, detail })
  suite.log.push(`  ${cond ? '✔' : '✘'} ${name}${cond || !detail ? '' : `  (${detail})`}`)
}
export function note(line) {
  running.getStore().log.push(`  · ${line}`)
}
/** Suites may run side by side; each prints as one block when done. */
export async function suite(name, fn) {
  const ctx = { name, log: [] }
  await running.run(ctx, async () => {
    try {
      await fn()
    } catch (e) {
      check('no unexpected error', false, e instanceof Error ? e.stack : String(e))
    }
  })
  console.log(`\n${name}\n${ctx.log.join('\n')}`)
}
export function finish() {
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} passed`)
  for (const f of failed) console.log(`  ✘ ${f.name}${f.detail ? `\n    ${f.detail}` : ''}`)
  try {
    // Electron may still be flushing its profile right after exit.
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch {
    console.log(`(temp folder left behind: ${work})`)
  }
  process.exit(failed.length ? 1 : 0)
}

// ---- app helpers --------------------------------------------------------------
export async function launch(extraArgs = [], userData = mkdtempSync(join(work, 'ud-'))) {
  const app = await electron.launch({
    executablePath: exePath,
    args: [...exeArgs, `--user-data-dir=${userData}`, ...extraArgs],
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' }
  })
  const win = await app.firstWindow()
  await win.waitForSelector('.ProseMirror')
  // File dialogs answer from queues the test fills; empty queue = Cancel.
  await app.evaluate(({ dialog, shell }) => {
    globalThis.__open = []
    globalThis.__save = []
    globalThis.__opened = []
    dialog.showOpenDialog = async () => {
      const p = globalThis.__open.shift()
      return p ? { canceled: false, filePaths: [p] } : { canceled: true, filePaths: [] }
    }
    dialog.showSaveDialog = async () => {
      const p = globalThis.__save.shift()
      return p ? { canceled: false, filePath: p } : { canceled: true }
    }
    shell.openExternal = async (u) => {
      globalThis.__opened.push(u)
    }
  })
  return { app, win, userData }
}
export const queueOpen = (app, p) => app.evaluate((_e, p) => globalThis.__open.push(p), p)
export const queueSave = (app, p) => app.evaluate((_e, p) => globalThis.__save.push(p), p)
export const text = (win) => win.evaluate(() => document.querySelector('.ProseMirror').innerText.trim())
export const close = (app) => app.evaluate(({ app }) => app.exit(0)).catch(() => {})

export async function openFile(app, win, path) {
  await queueOpen(app, path)
  await win.click('.bar-split .bar-icon-btn >> nth=0')
}
export async function openSample(app, win) {
  await openFile(app, win, samplePath)
  await win.waitForFunction(() => document.querySelectorAll('.ProseMirror td').length > 1000, null, { timeout: 20000 })
}
export async function exportMenu(win, label) {
  await win.click('.app-actions .bar-menu-host:not(.bar-split) .bar-btn')
  await win.click(`.bar-menu-item:has-text("${label}")`)
}
export async function waitForFile(path, ms = 30000) {
  for (let t = 0; t < ms && !existsSync(path); t += 200) await new Promise((r) => setTimeout(r, 200))
  await new Promise((r) => setTimeout(r, 300))
  return existsSync(path)
}
export async function insertTable(win) {
  await win.click('.toolbar button[title="표 삽입"]')
  await win.click('.grid-cell >> nth=18') // 3 × 3
}
export async function paste(win, { html, text: plain, png }) {
  return win.evaluate(
    async ({ html, plain, png }) => {
      const dt = new DataTransfer()
      if (html) dt.setData('text/html', html)
      if (plain) dt.setData('text/plain', plain)
      if (png) dt.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], 'a.png', { type: 'image/png' }))
      document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      await new Promise((r) => setTimeout(r, 400))
    },
    { html, plain, png }
  )
}


/** The in-app dialog: its text once open, and answering it. */
export async function dialogText(win, ms = 5000) {
  return win.waitForSelector('.modal[role="alertdialog"]', { timeout: ms }).then((d) => d.innerText(), () => null)
}
export const answer = (win, label) => win.click(`.modal[role="alertdialog"] button:text-is("${label}")`)
export async function until(fn, ms = 8000) {
  for (let t = 0; t < ms; t += 100) {
    if (await fn()) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}
