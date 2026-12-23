import type { Lang } from '@shared/types'
import type { SectionChange } from './diffDocs'

const SHOWN = 4
const short = (s: string, max = 24): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

/** The changes in one line, for a version note or the revision history:
 *  "ITM_CD 길이 30 → 50, EXP_DT 추가 외 2건". */
export function summarize(sections: SectionChange[], lang: Lang): string {
  const ko = lang === 'ko'
  const word = {
    added: ko ? '추가' : 'added',
    removed: ko ? '삭제' : 'removed',
    changed: ko ? '변경' : 'changed',
    moved: ko ? '위치 이동' : 'moved'
  }
  const column = ko ? '열' : 'column'
  const quote = (s: string): string => `'${short(s)}'`
  const items: string[] = []
  for (const { trail, changes } of sections) {
    const place = trail[trail.length - 1] ?? ''
    // A new or dropped heading speaks for everything under it.
    const head = changes.find((c) => c.kind === 'heading' && c.op !== 'changed' && (c.after || c.before) === place)
    if (head) {
      items.push(`${quote(place)} ${word[head.op]}`)
      continue
    }
    let textEdits = 0
    for (const c of changes) {
      if (c.table) {
        const t = c.table
        const own: string[] = [
          ...t.columnsAdded.map((n) => `${quote(n)} ${column} ${word.added}`),
          ...t.columnsRemoved.map((n) => `${quote(n)} ${column} ${word.removed}`),
          ...t.columnsRenamed.map(([x, y]) => `${column} ${quote(x)} → ${quote(y)}`),
          ...t.rows.map((r) => {
            if (r.op !== 'changed') return `${short(r.name)} ${word[r.op]}`
            if (r.cells.length > 2) return `${short(r.name)} ${word.changed}`
            return `${short(r.name)} ${r.cells
              .map((x) => {
                const values = !x.hidden && x.before.length <= 24 && x.after.length <= 24
                if (!values || (!x.before && !x.after)) return `${short(x.column)} ${word.changed}`
                if (!x.before) return `${short(x.column)} ${quote(x.after)} ${word.added}`
                if (!x.after) return `${short(x.column)} ${quote(x.before)} ${word.removed}`
                return `${short(x.column)} ${short(x.before)} → ${short(x.after)}`
              })
              .join(', ')}`
          })
        ]
        if (own.length > SHOWN && place) {
          const n = (op: string): number => t.rows.filter((r) => r.op === op).length
          const counts = (['added', 'removed', 'changed'] as const).filter((op) => n(op)).map((op) => `${word[op]} ${n(op)}`)
          items.push(`${quote(place)} ${ko ? '표' : 'table'}${counts.length ? ` (${counts.join(', ')})` : ` ${word.changed}`}`)
        } else items.push(...own)
      } else if (c.kind === 'table') items.push(`${place ? `${quote(place)} ` : ''}${ko ? '표' : 'table'} ${word[c.op]}`)
      else if (c.kind === 'heading') items.push(c.op === 'changed' ? `${quote(c.before)} → ${quote(c.after)}` : `${quote(c.after || c.before)} ${word[c.op]}`)
      else textEdits++
    }
    if (textEdits) items.push(place ? `${quote(place)} ${ko ? '내용' : 'text'} ${word.changed}` : ko ? '본문 변경' : 'text changed')
  }
  const unique = [...new Set(items)]
  const rest = unique.length - SHOWN
  const line = unique.slice(0, SHOWN).join(', ')
  return rest > 0 ? `${line} ${ko ? `외 ${rest}건` : `and ${rest} more`}` : line
}
