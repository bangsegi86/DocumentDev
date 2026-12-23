import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useI18n } from '../i18n/I18nContext'

/**
 * In-app alert / confirm / prompt dialogs, awaited like the browser ones:
 *
 *   if ((await askChoice({ title, message, buttons })) === 'save') …
 *
 * The browser's own are unusable here: Electron has no window.prompt(), and
 * alert()/confirm() block the whole app and can leave the editor without
 * keyboard focus on Windows. Dialogs are queued and shown one at a time.
 */

export interface DialogButton {
  value: string
  label: string
  kind?: 'primary' | 'danger'
}

interface Result {
  button: string | null
  value: string
  second: string
  checked: boolean
}

interface Request {
  id: number
  title: string
  message?: string
  /** First button is the default (Enter). Esc resolves to null. */
  buttons: DialogButton[]
  input?: {
    label: string
    hint?: string
    initial: string
    placeholder?: string
    /** Error text for an unusable value, or null when it is fine. */
    validate?: (value: string) => string | null
    /** An optional second, multi-line field. */
    second?: { label: string; placeholder?: string; initial?: string }
    /** An optional checkbox under the fields. */
    check?: { label: string; initial: boolean }
  }
  resolve: (r: Result) => void
}

const useDialogs = create<{ queue: Request[] }>(() => ({ queue: [] }))
let seq = 0

function push(req: Omit<Request, 'id' | 'resolve'>): Promise<Result> {
  return new Promise((resolve) => {
    seq += 1
    useDialogs.setState((s) => ({ queue: [...s.queue, { ...req, id: seq, resolve }] }))
  })
}

export function isDialogOpen(): boolean {
  return useDialogs.getState().queue.length > 0
}

/** Ask with custom buttons; resolves to the chosen value, or null for Esc. */
export async function askChoice(o: { title: string; message?: string; buttons: DialogButton[] }): Promise<string | null> {
  return (await push(o)).button
}

export async function showAlert(o: { title: string; message?: string; ok: string }): Promise<void> {
  await push({ title: o.title, message: o.message, buttons: [{ value: 'ok', label: o.ok, kind: 'primary' }] })
}

interface AskOptions {
  title: string
  label: string
  hint?: string
  initial?: string
  placeholder?: string
  ok: string
  cancel: string
  validate?: (value: string) => string | null
  second?: { label: string; placeholder?: string; initial?: string }
  check?: { label: string; initial: boolean }
}

/** Ask for a line of text; resolves to null when cancelled. */
export async function askText(o: AskOptions): Promise<string | null> {
  return (await askFields(o))?.value ?? null
}

/** The same with an optional longer second field. */
export async function askFields(o: AskOptions): Promise<Omit<Result, 'button'> | null> {
  const r = await push({
    title: o.title,
    buttons: [
      { value: 'ok', label: o.ok, kind: 'primary' },
      { value: 'cancel', label: o.cancel }
    ],
    input: { label: o.label, hint: o.hint, initial: o.initial ?? '', placeholder: o.placeholder, validate: o.validate, second: o.second, check: o.check }
  })
  return r.button === 'ok' ? { value: r.value, second: r.second, checked: r.checked } : null
}

/** Renders the current dialog. Mounted once, at the app root. */
export function DialogHost(): JSX.Element | null {
  const req = useDialogs((s) => s.queue[0])
  return req ? <DialogView key={req.id} req={req} /> : null
}

function DialogView({ req }: { req: Request }): JSX.Element {
  const { t } = useI18n()
  const [value, setValue] = useState(req.input?.initial ?? '')
  const [second, setSecond] = useState(req.input?.second?.initial ?? '')
  const [checked, setChecked] = useState(req.input?.check?.initial ?? false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const defaultRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (inputRef.current) inputRef.current.select()
    else defaultRef.current?.focus()
    return () => before?.focus?.()
  }, [])

  const finish = (button: string | null): void => {
    if (button === req.buttons[0].value && req.input?.validate) {
      const problem = req.input.validate(value)
      if (problem) {
        setError(problem)
        inputRef.current?.focus()
        return
      }
    }
    useDialogs.setState((s) => ({ queue: s.queue.filter((r) => r.id !== req.id) }))
    req.resolve({ button, value, second, checked })
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      finish(null)
    } else if (e.key === 'Enter' && e.target === inputRef.current && !e.nativeEvent.isComposing) {
      e.preventDefault()
      finish(req.buttons[0].value)
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const items = Array.from(boxRef.current?.querySelectorAll<HTMLElement>('input, textarea, button') ?? [])
      const i = items.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus()
    }
  }

  return (
    <div className="modal-overlay" onKeyDown={onKeyDown}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-msg" ref={boxRef}>
        <p className="modal-title" id="dlg-title">
          {req.title}
        </p>
        {req.message && (
          <p className="modal-message" id="dlg-msg">
            {req.message}
          </p>
        )}
        {req.input && (
          <label className="modal-field">
            <span>{req.input.label}</span>
            <input
              ref={inputRef}
              autoFocus
              type="text"
              spellCheck={false}
              value={value}
              placeholder={req.input.placeholder}
              aria-invalid={error !== null}
              onChange={(e) => {
                setValue(e.target.value)
                setError(null)
              }}
            />
            {error ? (
              <span className="modal-error" role="alert">
                {error}
              </span>
            ) : (
              req.input.hint && <span className="modal-hint">{req.input.hint}</span>
            )}
          </label>
        )}
        {req.input?.second && (
          <label className="modal-field">
            <span>{req.input.second.label}</span>
            <textarea rows={3} value={second} placeholder={req.input.second.placeholder} onChange={(e) => setSecond(e.target.value)} />
          </label>
        )}
        {req.input?.check && (
          <label className="modal-check">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            {req.input.check.label}
          </label>
        )}
        <div className="modal-actions">
          {[...req.buttons].reverse().map((b) => (
            <button
              key={b.value}
              ref={b === req.buttons[0] ? defaultRef : undefined}
              type="button"
              className={`modal-btn ${b.kind ? `modal-btn-${b.kind}` : ''}`}
              onClick={() => finish(b.value)}
            >
              {b.label || t('cancel')}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
