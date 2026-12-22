import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { useI18n } from '../../i18n/I18nContext'
import type { Transaction } from '@tiptap/pm/state'
import { getSearchState } from '../extensions/SearchReplace'
import { Icon } from '../../ui/icons'
import { prefersReducedMotion } from '../../lib/motion'
import { TAB_SWITCH_META } from '../../state/tabsActions'

/** Floating Find & Replace bar (toggled with Ctrl+F, closed with Esc). */
export function FindReplaceBar({
  editor,
  onClose
}: {
  editor: Editor
  onClose: () => void
}): JSX.Element {
  const { t } = useI18n()
  const [find, setFind] = useState('')
  const [replace, setReplace] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [info, setInfo] = useState({ total: 0, current: 0 })
  const findRef = useRef<HTMLInputElement>(null)

  // Focus the find field when the bar opens; seed from the current selection.
  useEffect(() => {
    const { from, to } = editor.state.selection
    const selected = from !== to ? editor.state.doc.textBetween(from, to) : ''
    if (selected) {
      setFind(selected)
      editor.commands.setSearchTerm(selected)
    }
    findRef.current?.focus()
    findRef.current?.select()
    return () => {
      editor.commands.clearSearch()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Mirror match count / current index from the plugin on every transaction.
  // Each tab has its own editor state (and search state), so after a tab
  // switch re-apply the current term to the newly shown document.
  const findRef2 = useRef(find)
  findRef2.current = find
  const caseRef = useRef(caseSensitive)
  caseRef.current = caseSensitive
  useEffect(() => {
    const update = ({ transaction }: { transaction?: Transaction } = {}): void => {
      if (transaction?.getMeta(TAB_SWITCH_META)) {
        editor.commands.setSearchCaseSensitive(caseRef.current)
        editor.commands.setSearchTerm(findRef2.current)
        return // the commands above dispatch again and land back here
      }
      const s = getSearchState(editor.state)
      setInfo({ total: s.matches.length, current: s.matches.length ? s.current + 1 : 0 })
    }
    update()
    editor.on('transaction', update)
    return () => {
      editor.off('transaction', update)
    }
  }, [editor])

  // Scroll the current (orange) match into view. PM's scrollIntoView doesn't
  // always fire while the find input holds focus, so scroll the DOM node directly.
  const scrollToCurrent = (): void => {
    requestAnimationFrame(() => {
      editor.view.dom
        .querySelector('.search-match-current')
        ?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    })
  }

  const goNext = (): void => {
    editor.commands.findNext()
    scrollToCurrent()
  }
  const goPrev = (): void => {
    editor.commands.findPrevious()
    scrollToCurrent()
  }

  const onFindChange = (value: string): void => {
    setFind(value)
    editor.commands.setSearchTerm(value)
    scrollToCurrent()
  }

  const toggleCase = (): void => {
    const next = !caseSensitive
    setCaseSensitive(next)
    editor.commands.setSearchCaseSensitive(next)
  }

  return (
    <div className="find-bar" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="find-row">
        <input
          ref={findRef}
          aria-label={t('findPlaceholder')}
          className="find-input"
          placeholder={t('findPlaceholder')}
          value={find}
          onChange={(e) => onFindChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (e.shiftKey) goPrev()
              else goNext()
            }
          }}
        />
        <span className="find-count">
          {info.total > 0 ? `${info.current} / ${info.total}` : t('noMatches')}
        </span>
        <button className="find-btn" title={`${t('prevMatch')} (Shift+Enter)`} aria-label={t('prevMatch')} onClick={goPrev}>
          <Icon name="chevronUp" size={16} />
        </button>
        <button className="find-btn" title={`${t('nextMatch')} (Enter)`} aria-label={t('nextMatch')} onClick={goNext}>
          <Icon name="chevronDown" size={16} />
        </button>
        <button
          className={`find-btn ${caseSensitive ? 'active' : ''}`}
          title={t('matchCase')}
          aria-label={t('matchCase')}
          aria-pressed={caseSensitive}
          onClick={toggleCase}
        >
          <Icon name="matchCase" size={18} />
        </button>
        <button className="find-btn" title={`${t('closeFind')} (Esc)`} aria-label={t('closeFind')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="find-row">
        <input
          className="find-input"
          aria-label={t('replacePlaceholder')}
          placeholder={t('replacePlaceholder')}
          value={replace}
          onChange={(e) => setReplace(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              editor.commands.replaceCurrent(replace)
            }
          }}
        />
        <button className="find-btn find-btn-wide" onClick={() => editor.commands.replaceCurrent(replace)}>
          {t('replaceOne')}
        </button>
        <button className="find-btn find-btn-wide" onClick={() => editor.commands.replaceAll(replace)}>
          {t('replaceAll')}
        </button>
      </div>
    </div>
  )
}
