import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n/I18nContext'
import { Icon } from '../ui/icons'
import type { TocItem } from './toc'

/** Contents list beside the document. Marks the heading being read. */
export function TocSidebar({
  items,
  activeId,
  onSelect,
  collapsed,
  onToggle
}: {
  items: TocItem[]
  activeId?: string
  onSelect: (id: string) => void
  collapsed: boolean
  onToggle: () => void
}): JSX.Element {
  const { t } = useI18n()
  const activeRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeId])
  const toggleLabel = collapsed ? t('showContents') : t('hideContents')

  return (
    <nav className="doc-sidebar" aria-label={t('contents')}>
      <div className="doc-sidebar-head">
        <span className="doc-sidebar-title">{t('contents')}</span>
        <button
          className="doc-sidebar-toggle"
          type="button"
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={!collapsed}
          onClick={onToggle}
        >
          <Icon name="sidebar" />
        </button>
      </div>
      <div className="doc-toc" hidden={collapsed}>
        {items.length === 0 ? (
          <p className="doc-toc-hint">{t('noHeadings')}</p>
        ) : (
          <ul>
            {items.map((item) => {
              const active = item.id === activeId
              return (
                <li key={item.id}>
                  <a
                    ref={active ? activeRef : undefined}
                    href={`#${item.id}`}
                    draggable={false}
                    className={`toc-h${item.level}`}
                    aria-current={active || undefined}
                    onClick={(e) => {
                      e.preventDefault()
                      onSelect(item.id)
                    }}
                  >
                    {item.text || ' '}
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </nav>
  )
}
