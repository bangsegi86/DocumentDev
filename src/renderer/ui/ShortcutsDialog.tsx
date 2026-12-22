import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n/I18nContext'

/** Help > Keyboard shortcuts. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const { t, lang } = useI18n()
  const okRef = useRef<HTMLButtonElement>(null)
  const mod = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'
  const ko = lang === 'ko'
  const rows: [string, string][] = [
    [t('save'), `${mod}+S`],
    [t('saveAs'), `${mod}+Shift+S`],
    [`${t('open')} / ${t('newDoc')}`, `${mod}+O / ${mod}+N`],
    [ko ? 'PDF / 워드로 내보내기' : 'Export as PDF / Word', `${mod}+Shift+E / ${mod}+Shift+W`],
    [ko ? '인쇄' : 'Print', `${mod}+P`],
    [t('find'), `${mod}+F`],
    [`${t('undo')} / ${t('redo')}`, `${mod}+Z / ${mod}+Y`],
    [`${t('h1Short')} / ${t('h2Short')} / ${t('h3Short')}`, `${mod}+Alt+1 / 2 / 3`],
    [t('paragraph'), `${mod}+Alt+0`],
    [`${t('bold')} / ${t('italic')}`, `${mod}+B / ${mod}+I`],
    [`${t('orderedList')} / ${t('bulletList')}`, `${mod}+Shift+7 / 8`],
    [t('codeBlock'), `${mod}+Alt+C`],
    [ko ? '표에서 다음 칸 (마지막 칸이면 행 추가)' : 'Next table cell (adds a row at the end)', 'Tab'],
    [ko ? '다음 탭 / 탭 닫기' : 'Next tab / close tab', `Ctrl+Tab / ${mod}+W`]
  ]
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    okRef.current?.focus()
    return () => before?.focus?.()
  }, [])
  return (
    <div className="modal-overlay" onMouseDown={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={t('shortcutsTitle')} onMouseDown={(e) => e.stopPropagation()}>
        <p className="modal-title">{t('shortcutsTitle')}</p>
        <dl className="shortcuts">
          {rows.map(([what, keys]) => (
            <div key={what} style={{ display: 'contents' }}>
              <dt>{what}</dt>
              <dd>{keys}</dd>
            </div>
          ))}
        </dl>
        <div className="modal-actions">
          <button ref={okRef} type="button" className="modal-btn modal-btn-primary" onClick={onClose}>
            {t('ok')}
          </button>
        </div>
      </div>
    </div>
  )
}
