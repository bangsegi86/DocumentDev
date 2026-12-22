import { Fragment, useEffect, useState } from 'react'
import { useDocumentStore } from '../state/documentStore'
import { chooseProject, closeProject, switchProject, useProjectStore } from '../state/projectStore'
import { useI18n } from '../i18n/I18nContext'
import { Icon } from '../ui/icons'
import { ToolbarMenu, type MenuEntry } from '../editor/toolbar/controls'

const lastPart = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/** Documents of the open project folder, with each one's latest version. */
export function ProjectPanel({ onOpenDoc, onClose }: { onOpenDoc: (path: string) => void; onClose: () => void }): JSX.Element {
  const { t } = useI18n()
  const project = useProjectStore((s) => s.project)
  const current = useDocumentStore((s) => s.filePath)
  const dirty = useDocumentStore((s) => s.dirty)
  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => void window.api.projectRecent().then(setRecent), [project?.root])
  const others = recent.filter((p) => p !== project?.root)

  const menu: MenuEntry[] = [
    { label: t('projectOther'), icon: <Icon name="folderOpen" size={16} />, run: () => void chooseProject() },
    ...others.slice(0, 5).map((p) => ({ label: lastPart(p), icon: <Icon name="folder" size={16} />, run: () => void switchProject(p) })),
    { label: t('projectReveal'), icon: <Icon name="link" size={16} />, run: () => void window.api.projectReveal() },
    { label: t('projectClose'), icon: <Icon name="close" size={16} />, run: () => void closeProject() }
  ]

  return (
    <aside className="project-panel" aria-label={t('project')}>
      <header className="side-head">
        {project ? <ToolbarMenu label={project.name} entries={menu} /> : <h2>{t('project')}</h2>}
        <button type="button" className="theme-close" onClick={onClose} title={t('closePanel')} aria-label={t('closePanel')}>
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="side-body">
        {!project ? (
          <div className="side-empty">
            <p>{t('projectNone')}</p>
            <button type="button" className="modal-btn modal-btn-primary" onClick={() => void chooseProject()}>
              {t('projectOpen')}
            </button>
            {others.length > 0 && (
              <ul className="project-docs">
                {others.map((p) => (
                  <li key={p}>
                    <button type="button" title={p} onClick={() => void switchProject(p)}>
                      <Icon name="folder" size={16} />
                      <span className="project-doc-name">{lastPart(p)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : project.docs.length === 0 ? (
          <p className="side-empty">{t('projectEmpty')}</p>
        ) : (
          <ul className="project-docs">
            {project.docs.map((d, i) => {
              const active = d.path === current
              return (
                <Fragment key={d.path}>
                  {d.folder && d.folder !== project.docs[i - 1]?.folder && <li className="project-folder">{d.folder}</li>}
                  <li>
                    <button type="button" title={d.path} aria-current={active || undefined} onClick={() => onOpenDoc(d.path)}>
                      <Icon name="file" size={16} />
                      <span className="project-doc-name">{d.name.replace(/\.html?$/i, '')}</span>
                      {d.latest && (
                        <span className="project-doc-version" title={d.changedSince || (active && dirty) ? t('versionChangedSince').replace('{label}', d.latest) : undefined}>
                          {d.latest}
                          {(d.changedSince || (active && dirty)) && ' +'}
                        </span>
                      )}
                    </button>
                  </li>
                </Fragment>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
