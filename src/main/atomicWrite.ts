import { promises as fs } from 'fs'
import { basename, dirname, join } from 'path'
import { randomBytes } from 'crypto'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const codeOf = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? ''

/**
 * Replace a file's contents so that an interrupted write (crash, power loss,
 * full disk) can never leave a truncated file: write a temporary file next to
 * it, flush it, then rename it over the original.
 */
export async function atomicWrite(path: string, data: string | Uint8Array): Promise<void> {
  // Write through a symlink instead of replacing it with a regular file.
  const target = await fs.realpath(path).catch(() => path)
  const mode = await fs.stat(target).then((s) => s.mode, () => undefined)
  // Renaming over a read-only file would succeed on some systems; respect it.
  if (mode !== undefined) await fs.access(target, fs.constants.W_OK)

  const tmp = join(dirname(target), `.${basename(target).slice(0, 80)}.${randomBytes(4).toString('hex')}.tmp`)
  try {
    const fh = await fs.open(tmp, 'wx', mode)
    try {
      await fh.writeFile(data)
      await fh.sync()
    } finally {
      await fh.close()
    }
    // Windows: antivirus / sync clients can hold the file for a moment.
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, target)
        return
      } catch (e) {
        if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(e))) throw e
        await sleep(60 * (attempt + 1))
      }
    }
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    // The folder may forbid creating/renaming files while the file itself is
    // writable (some network shares). Only then write in place.
    if (mode !== undefined && ['EPERM', 'EACCES'].includes(codeOf(e))) {
      await fs.writeFile(target, data)
      return
    }
    throw e
  }
}
