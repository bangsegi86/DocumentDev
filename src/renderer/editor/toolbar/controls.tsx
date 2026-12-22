import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../../ui/icons'

interface BtnProps {
  onClick: () => void
  active?: boolean
  disabled?: boolean
  title: string
  className?: string
  children: React.ReactNode
}

/** Toolbar button. Keeps editor focus (mousedown is swallowed) and exposes its
 *  toggle state to assistive tech via aria-pressed. */
export function Btn({ onClick, active, disabled, title, className, children }: BtnProps): JSX.Element {
  return (
    <button
      type="button"
      className={`tb-btn ${active ? 'active' : ''} ${className ?? ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/**
 * Position a popover under its toolbar button with `position: fixed`, so it is
 * never clipped by the toolbar (which scrolls horizontally on narrow windows).
 */
export function useAnchoredStyle(
  open: boolean,
  hostRef: React.RefObject<HTMLDivElement>,
  width = 220
): React.CSSProperties | undefined {
  const [style, setStyle] = useState<React.CSSProperties>()
  useLayoutEffect(() => {
    if (!open || !hostRef.current) return
    const r = hostRef.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    setStyle({ position: 'fixed', top: r.bottom + 6, left })
  }, [open, hostRef, width])
  return style
}

/** Close a popover when clicking anywhere outside `ref`. */
export function useOutsideClose(open: boolean, setOpen: (v: boolean) => void): React.RefObject<HTMLDivElement> {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, setOpen])
  return ref
}

export interface MenuEntry {
  label: string
  icon: React.ReactNode
  run: () => void
  disabled?: boolean
  /** Tooltip explaining why it is disabled. */
  hint?: string
  danger?: boolean
}

/** A named toolbar button that opens a list of commands. */
export function ToolbarMenu({ label, entries }: { label: string; entries: MenuEntry[] | (() => MenuEntry[]) }): JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useOutsideClose(open, setOpen)
  const pos = useAnchoredStyle(open, ref, 220)
  // Up/Down move through the items, as in any menu.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'))
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }
  return (
    <div className="tb-popover-host" ref={ref} onKeyDown={onKeyDown}>
      <button
        type="button"
        className={`tb-btn tb-btn-menu ${open ? 'active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        {label}
        <Icon name="chevronDown" size={14} />
      </button>
      {open && (
        <div className="tb-popover tb-menu" role="menu" aria-label={label} style={pos}>
          {(typeof entries === 'function' ? entries() : entries).map((m) => (
            <button
              key={m.label}
              type="button"
              role="menuitem"
              className={`tb-menu-item ${m.danger ? 'danger' : ''}`}
              disabled={m.disabled}
              title={m.disabled ? m.hint : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false)
                m.run()
              }}
            >
              <span className="tb-menu-ico">{m.icon}</span>
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
