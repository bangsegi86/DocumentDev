import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'fs'
import { join } from 'path'

const MAX_BYTES = 512 * 1024

export function logDir(): string {
  return join(app.getPath('userData'), 'logs')
}

/** Append an error to userData/logs/main.log (local only, size-capped). */
export function logError(where: string, err: unknown): void {
  const text = err instanceof Error ? (err.stack ?? err.message) : String(err)
  console.error(`[${where}]`, text)
  try {
    mkdirSync(logDir(), { recursive: true })
    const file = join(logDir(), 'main.log')
    try {
      if (statSync(file).size > MAX_BYTES) renameSync(file, join(logDir(), 'main.old.log'))
    } catch {
      /* no log yet */
    }
    appendFileSync(file, `${new Date().toISOString()} v${app.getVersion()} [${where}] ${text}\n`)
  } catch {
    /* logging must never break the app */
  }
}
