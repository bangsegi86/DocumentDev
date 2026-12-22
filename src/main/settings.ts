import { app, type Rectangle } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import { atomicWrite } from './atomicWrite'
import { logError } from './log'
import type { Lang } from '../shared/types'

/** App preferences remembered between runs (userData/settings.json). */
interface Settings {
  lang?: Lang
  bounds?: Rectangle
  maximized?: boolean
  /** Open project folder, and the ones used before (newest first). */
  project?: string
  recentProjects?: string[]
}

let settings: Settings | null = null
let writing: Promise<void> = Promise.resolve()

const file = (): string => join(app.getPath('userData'), 'settings.json')

export function getSettings(): Settings {
  if (settings) return settings
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8'))
    settings = raw && typeof raw === 'object' ? (raw as Settings) : {}
  } catch {
    settings = {}
  }
  return settings
}

export function updateSettings(patch: Settings): void {
  settings = { ...getSettings(), ...patch }
  const json = JSON.stringify(settings, null, 2)
  writing = writing.then(() => atomicWrite(file(), json)).catch((e) => logError('settings', e))
}

/** Resolves when pending preference writes are on disk. */
export function settingsSaved(): Promise<void> {
  return writing
}

/** The chosen UI language, or the OS language on first run. */
export function currentLang(): Lang {
  const saved = getSettings().lang
  if (saved === 'ko' || saved === 'en') return saved
  return app.getLocale().toLowerCase().startsWith('ko') ? 'ko' : 'en'
}
