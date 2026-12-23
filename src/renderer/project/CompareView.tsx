import { useEffect, useMemo, useState } from 'react'
import type { JSONContent } from '@tiptap/core'
import type { DocFile, VersionInfo } from '@shared/types'
import { diffText } from '../diff/align'
import { diffDocs, type BlockChange, type SectionChange } from '../diff/diffDocs'
import type { RowChange } from '../diff/diffTables'
import { readVersion } from '../state/projectStore'
import { useI18n } from '../i18n/I18nContext'
import type { ko } from '../i18n/ko'

type Key = keyof typeof ko

/** The document as it is now, unsaved edits included. */
export const CURRENT = 'current'

interface Side {
  title: string
  doc: JSONContent
}

/** What changed between two versions, or a version and the document now. */
export function CompareView({
  versions,
  initialFrom,
  current,
  nameOf,
  onClose
}: {
  versions: VersionInfo[]
  initialFrom: string
  current: Side
  nameOf: (v: VersionInfo) => string
  onClose: () => void
}): JSX.Element {
  const { t } = useI18n()
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(CURRENT)
  const [sides, setSides] = useState<{ from: Side; to: Side } | null>(null)

  useEffect(() => {
    let live = true
    const load = async (id: string): Promise<Side | null> => {
      if (id === CURRENT) return current
      const v = versions.find((x) => x.id === id)
      const file: DocFile | null = v ? await readVersion(v) : null
      return file && { title: file.title, doc: file.tiptapDoc }
    }
    setSides(null)
    void Promise.all([load(from), load(to)]).then(([a, b]) => {
      if (!live) return
      if (a && b) setSides({ from: a, to: b })
      else onClose()
    })
    return () => {
      live = false
    }
  }, [from, to])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !document.querySelector('[role="alertdialog"]')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const sections = useMemo(() => sides && diffDocs(sides.from.doc, sides.to.doc), [sides])
  const total = sections?.reduce((n, s) => n + s.changes.reduce((m, c) => m + (c.table ? Math.max(1, c.table.rows.length) : 1), 0), 0) ?? 0
  const retitled = sides && sides.from.title !== sides.to.title

  const pick = (label: string, value: string, set: (id: string) => void, withCurrent: boolean): JSX.Element => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {withCurrent && <option value={CURRENT}>{t('compareCurrent')}</option>}
        {versions.map((v) => (
          <option key={v.id} value={v.id}>
            {nameOf(v)}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="version-view compare-view" role="dialog" aria-label={t('compare')}>
      <header>
        <b>{t('compare')}</b>
        {pick(t('compareFrom'), from, setFrom, false)}
        <span className="compare-arrow" aria-hidden="true">
          →
        </span>
        {pick(t('compareTo'), to, setTo, true)}
        <span className="compare-count" role="status">
          {sections && (total || retitled ? t('compareCount').replace('{n}', String(total + (retitled ? 1 : 0))) : '')}
        </span>
        <button type="button" className="modal-btn modal-btn-primary" autoFocus onClick={onClose}>
          {t('versionBack')}
        </button>
      </header>
      <div className="compare-body">
        {sections && !total && !retitled && <p className="compare-none">{t('compareNone')}</p>}
        {retitled && (
          <section>
            <h3>{t('compareTitle')}</h3>
            <Words before={sides.from.title} after={sides.to.title} />
          </section>
        )}
        {sections?.map((s, i) => <Section key={i} section={s} />)}
        {total > 0 && <p className="compare-foot">{t('compareStyling')}</p>}
      </div>
    </div>
  )
}

function Section({ section }: { section: SectionChange }): JSX.Element {
  const { t } = useI18n()
  return (
    <section>
      <h3>{section.trail.length ? section.trail.join(' › ') : t('compareTop')}</h3>
      {section.changes.map((c, i) => (
        <Change key={i} change={c} />
      ))}
    </section>
  )
}

const OP: Record<BlockChange['op'], Key> = {
  added: 'opAdded',
  removed: 'opRemoved',
  changed: 'opChanged',
  moved: 'opMoved'
}
const KIND: Record<BlockChange['kind'], Key> = {
  heading: 'kindHeading',
  text: 'kindText',
  code: 'kindCode',
  image: 'kindImage',
  divider: 'kindDivider',
  table: 'kindTable'
}
const NOTE: Record<NonNullable<BlockChange['note']>, Key> = {
  level: 'noteLevel',
  link: 'noteLink',
  image: 'noteImage',
  form: 'noteForm'
}

function Tag({ op }: { op: BlockChange['op'] }): JSX.Element {
  const { t } = useI18n()
  return <span className={`compare-tag ${op}`}>{t(OP[op])}</span>
}

function Change({ change: c }: { change: BlockChange }): JSX.Element {
  const { t } = useI18n()
  const text = c.after || c.before
  return (
    <div className="compare-change">
      <div className="compare-what">
        <Tag op={c.op} />
        {t(KIND[c.kind])}
        {c.note && <em>{t(NOTE[c.note])}</em>}
        {c.size && (
          <em>
            {t('compareRows').replace('{n}', String(c.size.rows))}
            {c.size.columns.length > 0 && ` · ${c.size.columns.join(', ')}`}
          </em>
        )}
      </div>
      {c.table ? (
        <TableDiff change={c} />
      ) : c.kind === 'table' || !text ? null : c.kind === 'code' && c.op === 'changed' && !c.note ? (
        <Lines before={c.before} after={c.after} />
      ) : c.op === 'changed' && !c.note ? (
        <Words before={c.before} after={c.after} />
      ) : (
        <p className={`compare-text ${c.kind === 'code' ? 'code' : ''}`}>{c.op === 'removed' ? <del>{text}</del> : c.op === 'added' ? <ins>{text}</ins> : text}</p>
      )}
    </div>
  )
}

function Words({ before, after }: { before: string; after: string }): JSX.Element {
  return (
    <p className="compare-text">
      {diffText(before, after).map((p, i) => (p.op === 'del' ? <del key={i}>{p.text}</del> : p.op === 'ins' ? <ins key={i}>{p.text}</ins> : p.text))}
    </p>
  )
}

/** Code: changed lines with one line of context around them. */
function Lines({ before, after }: { before: string; after: string }): JSX.Element {
  const pieces = diffText(before, after, 'line')
  return (
    <pre className="compare-text code">
      {pieces.map((p, i) => {
        const lines = p.text.split('\n')
        if (p.op !== 'same') {
          const El = p.op
          return lines.map((l, k) => <El key={`${i}.${k}`}>{l || ' '}</El>)
        }
        const head = i > 0 ? 1 : 0
        const tail = i < pieces.length - 1 ? 1 : 0
        const shown = lines.length <= head + tail + 1 ? lines : [...lines.slice(0, head), '⋯', ...lines.slice(lines.length - tail)]
        return shown.map((l, k) => <span key={`${i}.${k}`}>{l || ' '}</span>)
      })}
    </pre>
  )
}

function TableDiff({ change }: { change: BlockChange }): JSX.Element {
  const { t } = useI18n()
  const d = change.table!
  return (
    <>
      <ul className="compare-columns">
        {d.columnsAdded.map((c) => (
          <li key={`a${c}`}>
            <Tag op="added" /> {t('compareColumn')} <ins>{c}</ins>
          </li>
        ))}
        {d.columnsRemoved.map((c) => (
          <li key={`r${c}`}>
            <Tag op="removed" /> {t('compareColumn')} <del>{c}</del>
          </li>
        ))}
        {d.columnsRenamed.map(([a, b]) => (
          <li key={`n${b}`}>
            <Tag op="changed" /> {t('compareColumn')} <del>{a}</del> → <ins>{b}</ins>
          </li>
        ))}
        {d.reordered && (
          <li>
            <Tag op="moved" /> {t('compareReordered')}
          </li>
        )}
      </ul>
      {d.rows.length > 0 && (
        <table className="compare-table">
          <tbody>
            {d.rows.map((r, i) => (
              <Row key={i} row={r} />
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}

function Row({ row }: { row: RowChange }): JSX.Element {
  const { t } = useI18n()
  return (
    <tr>
      <td>
        <Tag op={row.op} />
      </td>
      <th scope="row">{row.name}</th>
      <td>
        {row.cells
          .filter((c) => row.op === 'changed' || (c.before || c.after) !== row.name)
          .map((c, i) => (
            <div key={i} className="compare-cell">
              <span>{c.column}</span>
              <div>
                {c.hidden ? (
                  <em>{t('noteHidden')}</em>
                ) : row.op !== 'changed' ? (
                  c.before || c.after
                ) : (
                  <>
                    {c.before ? <del>{c.before}</del> : <em>{t('compareEmpty')}</em>} → {c.after ? <ins>{c.after}</ins> : <em>{t('compareEmpty')}</em>}
                  </>
                )}
              </div>
            </div>
          ))}
      </td>
    </tr>
  )
}
