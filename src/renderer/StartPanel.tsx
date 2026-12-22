import { useEffect, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { useDocumentStore } from './state/documentStore'
import { useTabsStore } from './state/tabsStore'
import { useProjectStore } from './state/projectStore'
import { starterDoc } from './state/starterDoc'
import { useI18n } from './i18n/I18nContext'
import { Icon } from './ui/icons'

/** Ways to begin, shown on an empty new document until something is written. */
export function StartPanel({
  editor,
  onOpen,
  onOpenPath,
  onProject
}: {
  editor: Editor
  onOpen: () => void
  onOpenPath: (path: string) => void
  onProject: () => void
}): JSX.Element | null {
  const { t, lang } = useI18n()
  const isNew = useDocumentStore((s) => !s.filePath)
  const activeId = useTabsStore((s) => s.activeId)
  const empty = useEditorState({ editor, selector: ({ editor }) => editor.isEmpty })
  const project = useProjectStore((s) => s.project)
  const visible = isNew && empty
  const [recent, setRecent] = useState<string[]>([])
  useEffect(() => {
    if (visible) void window.api.recentList().then((l) => setRecent(l.slice(0, 5)))
  }, [visible, activeId])
  if (!visible) return null

  const useStarter = (): void => {
    const { title, doc } = starterDoc(lang)
    if (!useDocumentStore.getState().title) useDocumentStore.getState().setTitle(title)
    editor.chain().setContent(doc, true).focus('start').run()
  }
  return (
    <section className="start" aria-label={t('startTitle')}>
      <h2>{t('startTitle')}</h2>
      <div className="start-actions">
        <button type="button" onClick={useStarter}>
          <Icon name="table" />
          <span>
            <b>{t('startTemplate')}</b>
            <small>{t('startTemplateHint')}</small>
          </span>
        </button>
        <button type="button" onClick={onOpen}>
          <Icon name="folderOpen" />
          <span>
            <b>{t('startOpen')}</b>
            <small>{t('startOpenHint')}</small>
          </span>
        </button>
        {!project && (
          <button type="button" onClick={onProject}>
            <Icon name="folder" />
            <span>
              <b>{t('projectOpen')}</b>
              <small>{t('startProjectHint')}</small>
            </span>
          </button>
        )}
      </div>
      {recent.length > 0 && (
        <>
          <h3>{t('recentDocs')}</h3>
          <ul className="start-recent">
            {recent.map((path) => (
              <li key={path}>
                <button type="button" title={path} onClick={() => onOpenPath(path)}>
                  <Icon name="file" size={16} />
                  {path.split(/[\\/]/).pop()}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
