import { ipcMain, app } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import { IPC } from '../../shared/types'
import { allowRecovered } from '../docFiles'
import { atomicWrite } from '../atomicWrite'

/** Directory under userData where per-tab recovery snapshots are kept. */
function recoveryDir(): string {
  return join(app.getPath('userData'), 'recovery')
}

/** Run store operations strictly one after another, so that a delete can't be
 *  overtaken by a write that was still in progress. */
let queue: Promise<unknown> = Promise.resolve()
function inOrder<T>(op: () => Promise<T>): Promise<T> {
  const run = queue.then(op)
  queue = run.catch(() => {})
  return run
}

/** Remove all recovery snapshots (used when the user discards on close). */
export function clearRecovery(): Promise<void> {
  return inOrder(() => fs.rm(recoveryDir(), { recursive: true, force: true }))
}

const safeId = (id: string): string => String(id).replace(/[^a-zA-Z0-9_-]/g, '_')
/** <id>.json is a tab's latest snapshot; <id>.<n>.img are its pictures, which
 *  are large and never change, so each is written only once. */
const fileFor = (id: string): string => join(recoveryDir(), `${safeId(id)}.json`)
const imageFor = (id: string, index: number): string => join(recoveryDir(), `${safeId(id)}.${index}.img`)

export function registerRecoveryHandlers(): void {
  ipcMain.handle(IPC.recoveryWrite, (_e, id: string, json: string) =>
    inOrder(async () => {
      await fs.mkdir(recoveryDir(), { recursive: true })
      await atomicWrite(fileFor(id), json)
    })
  )

  ipcMain.handle(IPC.recoveryDelete, (_e, id: string) =>
    inOrder(async () => {
      const names = await fs.readdir(recoveryDir()).catch(() => [])
      const mine = names.filter((n) => n.startsWith(`${safeId(id)}.`))
      await Promise.all(mine.map((n) => fs.rm(join(recoveryDir(), n), { force: true })))
    })
  )

  ipcMain.handle(IPC.recoveryWriteImage, (_e, id: string, index: number, dataUri: string) =>
    inOrder(async () => {
      if (!Number.isInteger(index) || index < 0) return
      await fs.mkdir(recoveryDir(), { recursive: true })
      await atomicWrite(imageFor(id, index), dataUri)
    })
  )

  ipcMain.handle(IPC.recoveryList, async (): Promise<{ json: string; images: string[] }[]> => {
    try {
      const files = await fs.readdir(recoveryDir())
      const out: { json: string; images: string[] }[] = []
      for (const f of files) {
        if (!f.endsWith('.json')) continue
        const json = await fs.readFile(join(recoveryDir(), f), 'utf8')
        // A recovered tab keeps saving to the file it came from.
        try {
          const { filePath, savedAt } = JSON.parse(json) as { filePath?: unknown; savedAt?: unknown }
          if (typeof filePath === 'string' && /\.html?$/i.test(filePath)) {
            allowRecovered(filePath, typeof savedAt === 'number' ? savedAt : 0)
          }
        } catch {
          /* unreadable snapshot: the renderer skips it too */
        }
        const images: string[] = []
        for (let i = 0; files.includes(`${f.slice(0, -5)}.${i}.img`); i++) {
          images.push(await fs.readFile(join(recoveryDir(), `${f.slice(0, -5)}.${i}.img`), 'utf8'))
        }
        out.push({ json, images })
      }
      return out
    } catch {
      return []
    }
  })

  ipcMain.handle(IPC.recoveryClear, () => clearRecovery())
}
