import { useEffect, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { JSONContent } from '@tiptap/core'
import type { DocFile, VersionInfo } from '@shared/types'
import { useDocumentStore } from '../state/documentStore'
import { useTabsStore } from '../state/tabsStore'
import {
  chooseProject, deleteVersion, inProject, makeVersion, readVersion, refreshVersions, restoreVersion, useProjectStore
} from '../state/projectStore'
import { exportHtml } from '../export/exportHtml'
import { useI18n } from '../i18n/I18nContext'
import { defaultTheme } from '../theme/defaultTheme'
import { Icon } from '../ui/icons'
import { CompareView } from './CompareView'

/** Version history of the active document. */
export function VersionPanel({ editor, onClose }: { editor: Editor; onClose: () => void }): JSX.Element {
  const { t, lang } = useI18n()
  const project = useProjectStore((s) => s.project)
  const versions = useProjectStore((s) => s.versions)
  const filePath = useDocumentStore((s) => s.filePath)
  const activeId = useTabsStore((s) => s.activeId)
  const [namedOnly, setNamedOnly] = useState(false)
  const [viewing, setViewing] = useState<{ version: VersionInfo; file: DocFile } | null>(null)
  const [comparing, setComparing] = useState<{ from: string; title: string; doc: JSONContent } | null>(null)
  const compare = (v: VersionInfo): void => {
    setViewing(null)
    setComparing({ from: v.id, title: useDocumentStore.getState().title, doc: editor.getJSON() })
  }
  useEffect(() => {
    setViewing(null)
    setComparing(null)
    void refreshVersions()
  }, [activeId, filePath, project?.root])

  const locale = lang === 'ko' ? 'ko-KR' : 'en-US'
  const day = (ms: number): string => new Date(ms).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
  const time = (ms: number): string => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const nameOf = (v: VersionInfo): string => v.label ?? `${day(v.time)} ${time(v.time)}`

  const shown = versions.filter((v) => v.named || !namedOnly)
  const view = async (v: VersionInfo): Promise<void> => {
    const file = await readVersion(v)
    if (file) setViewing({ version: v, file })
  }
  const restore = async (v: VersionInfo): Promise<void> => {
    if (await restoreVersion(editor, v, nameOf(v))) setViewing(null)
  }

  return (
    <aside className="theme-panel version-panel" aria-label={t('versions')}>
      <header className="theme-panel-head">
        <h2>{t('versions')}</h2>
        <button type="button" className="theme-close" onClick={onClose} title={t('closePanel')} aria-label={t('closePanel')}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {!project || (filePath && !inProject()) ? (
        <div className="side-empty">
          <p>{t(project ? 'versionsOutside' : 'versionsNoProject')}</p>
          {!project && (
            <button type="button" className="modal-btn modal-btn-primary" onClick={() => void chooseProject()}>
              {t('projectOpen')}
            </button>
          )}
        </div>
      ) : !filePath ? (
        <p className="side-empty">{t('versionsUnsaved')}</p>
      ) : (
        <>
          <div className="version-actions">
            <button type="button" className="modal-btn modal-btn-primary" onClick={() => void makeVersion(editor)}>
              {t('versionMake')}
            </button>
            {versions.some((v) => v.named) && (
              <label>
                <input type="checkbox" checked={namedOnly} onChange={(e) => setNamedOnly(e.target.checked)} />
                {t('versionsNamedOnly')}
              </label>
            )}
          </div>
          <div className="side-body">
            {versions.length === 0 && <p className="side-empty">{t('versionsNone')}</p>}
            <ol className="version-list">
              {shown.map((v, i) => (
                <li key={v.id} className={v.named ? 'named' : ''}>
                  {day(v.time) !== (i > 0 ? day(shown[i - 1].time) : '') && <h3>{day(v.time)}</h3>}
                  <div className="version-item">
                    <button type="button" className="version-main" onClick={() => void view(v)}>
                      <b>{v.named ? v.label : time(v.time)}</b>
                      <small>{v.named ? time(v.time) : t('versionAuto')}</small>
                      {v.note && <span>{v.note}</span>}
                    </button>
                    <button type="button" className="version-icon" onClick={() => compare(v)} title={t('compareWithCurrent')} aria-label={`${nameOf(v)} ${t('compareWithCurrent')}`}>
                      <Icon name="compare" size={16} />
                    </button>
                    <button type="button" className="version-icon" onClick={() => void restore(v)} title={t('versionRestore')} aria-label={`${nameOf(v)} ${t('versionRestore')}`}>
                      <Icon name="history" size={16} />
                    </button>
                    <button type="button" className="version-icon" onClick={() => void deleteVersion(v, nameOf(v))} title={t('versionDelete')} aria-label={`${nameOf(v)} ${t('versionDelete')}`}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
      {viewing && (
        <VersionView file={viewing.file} name={nameOf(viewing.version)} onClose={() => setViewing(null)} onRestore={() => void restore(viewing.version)} onCompare={() => compare(viewing.version)} />
      )}
      {comparing && (
        <CompareView versions={versions} initialFrom={comparing.from} current={comparing} nameOf={nameOf} onClose={() => setComparing(null)} />
      )}
    </aside>
  )
}

/** Read-only look at a version, rendered exactly as it would be exported. */
function VersionView({ file, name, onClose, onRestore, onCompare }: {
  file: DocFile
  name: string
  onClose: () => void
  onRestore: () => void
  onCompare: () => void
}): JSX.Element {
  const { t, lang } = useI18n()
  const html = useMemo(
    () =>
      exportHtml({ ...file, version: 1, lang, theme: { ...defaultTheme, ...file.theme } }).replace(
        '</head>',
        // No scripts run in the frame: leave out the controls that need them.
        () => '<base href="about:srcdoc"><style>.doc-toc-filter,.doc-sidebar-toggle,.doc-viewbar{display:none!important}</style></head>'
      ),
    [file, lang]
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('[role="alertdialog"]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="version-view" role="dialog" aria-label={name}>
      <header>
        <b>{name}</b>
        <span>{t('versionViewing')}</span>
        <button type="button" className="modal-btn" onClick={onCompare}>
          {t('compareWithCurrent')}
        </button>
        <button type="button" className="modal-btn" onClick={onRestore}>
          {t('versionRestore')}
        </button>
        <button type="button" className="modal-btn modal-btn-primary" autoFocus onClick={onClose}>
          {t('versionBack')}
        </button>
      </header>
      <iframe title={name} sandbox="" srcDoc={html} />
    </div>
  )
}
