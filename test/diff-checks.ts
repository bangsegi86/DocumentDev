// Document comparison, its one-line summary, and revision-date formats.
import type { JSONContent } from '@tiptap/core'
import { diffDocs, type SectionChange } from '../src/renderer/diff/diffDocs'
import { diffText, lcs } from '../src/renderer/diff/align'
import { summarize } from '../src/renderer/diff/summarize'
import { dateLike, isRevisionTable } from '../src/renderer/editor/revisionTable'
// @ts-expect-error plain JS fixture
import { sampleDoc } from './fixtures.mjs'

const text = (t: string): JSONContent => ({ type: 'text', text: t })
const p = (t = ''): JSONContent => (t ? { type: 'paragraph', content: [text(t)] } : { type: 'paragraph' })
const h = (level: number, t: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(t)] })
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })
const table = (...rows: string[][]): JSONContent => ({
  type: 'table',
  content: rows.map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i ? 'tableCell' : 'tableHeader', content: [p(c)] })) }))
})
const HEAD = ['번호', '필드명', '설명', '타입', '길이']
const FIELDS = [
  ['1', 'ITM_CD', '상품 코드', 'V2', '30'],
  ['2', 'ITM_NM', '상품명', 'V2', '100'],
  ['3', 'QTY', '수량', 'N', '10'],
  ['4', 'REG_DT', '등록일', 'D', '']
]

/** Changes as short lines, to compare with what is expected. */
function lines(sections: SectionChange[]): string[] {
  return sections.flatMap((s) =>
    s.changes.flatMap((c) => {
      if (!c.table) return [`${c.op} ${c.kind}${c.note ? ` (${c.note})` : ''}: ${c.op === 'changed' && !c.note ? `${c.before} => ${c.after}` : c.after || c.before}`]
      const t = c.table
      return [
        ...t.columnsAdded.map((x) => `+col ${x}`),
        ...t.columnsRemoved.map((x) => `-col ${x}`),
        ...t.columnsRenamed.map(([a, b]) => `col ${a} => ${b}`),
        ...(t.reordered ? ['reordered'] : []),
        ...t.rows.map((r) => (r.op === 'changed' ? `${r.name}: ${r.cells.map((x) => `${x.column} ${x.before}=>${x.after}`).join('; ')}` : `${r.op} ${r.name}`))
      ]
    })
  )
}

export function diffChecks(assert: (cond: boolean, msg: string) => void): void {
  console.log('== version comparison ==')
  let failed = false
  const is = (name: string, a: JSONContent, b: JSONContent, want: string[]): void => {
    const got = lines(diffDocs(a, b))
    const same = JSON.stringify(got) === JSON.stringify(want)
    if (!same) console.log(`  FAILED ${name}: got ${JSON.stringify(got)}`)
    failed ||= !same
    if (same) assert(true, name)
  }
  const base = table(HEAD, ...FIELDS)
  const edit = (f: (rows: string[][]) => string[][], head = HEAD): JSONContent => table(head, ...f(FIELDS.map((r) => [...r])))
  const renumber = (rows: string[][]): string[][] => rows.map((r, i) => [String(i + 1), ...r.slice(1)])

  is('same document', doc(h(1, '가'), base), doc(h(1, '가'), base), [])
  is('blank lines and default attributes are not changes', doc(p('가'), p()), doc(p(), { type: 'paragraph', attrs: { x: null }, content: [text('가')] }), [])
  is('cell value', doc(base), doc(edit((r) => ((r[0][4] = '50'), r))), ['ITM_CD: 길이 30=>50'])
  is('inserted row: later numbers are not changes', doc(base), doc(edit((r) => renumber([r[0], ['', 'EXP_DT', '유통기한', 'D', ''], ...r.slice(1)]))), ['added EXP_DT'])
  is('removed row', doc(base), doc(edit((r) => renumber([r[0], r[2], r[3]]))), ['removed ITM_NM'])
  is('row moved', doc(base), doc(edit((r) => renumber([r[3], r[0], r[1], r[2]]))), ['reordered'])
  is('field renamed', doc(base), doc(edit((r) => ((r[1][1] = 'ITEM_NAME'), r))), ['ITM_NM: 필드명 ITM_NM=>ITEM_NAME'])
  is('column added', doc(base), doc(table([...HEAD, '필수'], ...FIELDS.map((r) => [...r, 'Y']))), ['+col 필수'])
  is('column removed', doc(base), doc(table(HEAD.slice(0, 4), ...FIELDS.map((r) => r.slice(0, 4)))), ['-col 길이'])
  is('column renamed', doc(base), doc(edit((r) => r, ['번호', '필드명', '설명', '타입', 'Length'])), ['col 길이 => Length'])
  is('columns swapped only', doc(base), doc(table(['번호', '설명', '필드명', '타입', '길이'], ...FIELDS.map((r) => [r[0], r[2], r[1], r[3], r[4]]))), [])
  is('text edit', doc(p('매일 한 번 전송한다.')), doc(p('매일 두 번 전송한다.')), ['changed text: 매일 한 번 전송한다. => 매일 두 번 전송한다.'])
  is('paragraph moved', doc(p('첫째 문단입니다'), p('둘째 문단입니다'), p('셋째 문단입니다')), doc(p('셋째 문단입니다'), p('첫째 문단입니다'), p('둘째 문단입니다')), ['moved text: 셋째 문단입니다'])
  is('heading reworded', doc(h(2, 'A to B'), p('가')), doc(h(2, '창고에서 매장'), p('가')), ['changed heading: A to B => 창고에서 매장'])
  is('section replaced', doc(h(2, '요청'), p('가나다')), doc(h(2, '오류 코드'), p('라마바')), ['removed heading: 요청', 'removed text: 가나다', 'added heading: 오류 코드', 'added text: 라마바'])
  is('heading level', doc(h(2, '요청')), doc(h(3, '요청')), ['changed heading (level): 요청'])
  const img = (src: string): JSONContent => ({ type: 'image', attrs: { src } })
  is('picture replaced', doc(p('가'), img('data:a')), doc(p('가'), img('data:b')), ['changed image (image): '])
  const link = (href: string): JSONContent => doc({ type: 'paragraph', content: [{ type: 'text', text: '여기', marks: [{ type: 'link', attrs: { href } }] }] })
  is('link target', link('https://a.kr'), link('https://b.kr'), ['changed text (link): 여기'])

  const merged = (v: string): JSONContent =>
    doc({
      type: 'table',
      content: [
        { type: 'tableRow', content: ['구분', '필드', '길이'].map((c) => ({ type: 'tableHeader', content: [p(c)] })) },
        { type: 'tableRow', content: [{ type: 'tableCell', attrs: { rowspan: 2 }, content: [p(v)] }, { type: 'tableCell', content: [p('A')] }, { type: 'tableCell', content: [p('1')] }] },
        { type: 'tableRow', content: [{ type: 'tableCell', content: [p('B')] }, { type: 'tableCell', content: [p('2')] }] }
      ]
    })
  is('merged cell reported once', merged('공통'), merged('기본'), ['A: 구분 공통=>기본'])

  const twoTables = (a: JSONContent, b: JSONContent): JSONContent => doc(h(1, '요청'), a, h(1, '응답'), b)
  const secs = diffDocs(twoTables(base, base), twoTables(base, edit((r) => ((r[2][3] = 'V2'), r))))
  assert(secs.length === 1 && secs[0].trail.join() === '응답', 'the change is listed under its own heading')
  assert(diffText('길이 30자', '길이 50자').some((x) => x.op === 'ins') && diffText('a\nb\nc', 'a\nc', 'line').map((x) => x.op).join() === 'same,del,same', 'word and line differences')

  assert(!failed, 'every comparison case')

  console.log('== one-line summary ==')
  const sum = (a: JSONContent, b: JSONContent): string => summarize(diffDocs(a, b), 'ko')
  const s1 = sum(doc(h(1, '요청'), base), doc(h(1, '요청'), edit((r) => renumber([((r[0][4] = '50'), r[0]), ...r.slice(1), ['', 'EXP_DT', '유통기한', 'D', '']]))))
  assert(s1 === 'ITM_CD 길이 30 → 50, EXP_DT 추가', `summary: ${s1}`)
  const s2 = sum(doc(h(1, '개요'), p('가')), doc(h(1, '개요'), p('가'), h(1, '오류 코드'), p('나'), base))
  assert(s2 === "'오류 코드' 추가", `a new section is one item: ${s2}`)
  assert(sum(doc(base), doc(base)) === '', 'nothing changed: empty summary')

  console.log('== large document ==')
  // Deterministic random edits; each must be reported, and nothing else.
  let seed = 7
  const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
  const before = sampleDoc(2).tiptapDoc as JSONContent
  const after = JSON.parse(JSON.stringify(before)) as JSONContent
  const want = new Set<string>()
  const tables = after.content!.filter((n) => n.type === 'table')
  for (let k = 0; k < 40; k++) {
    const t = random(tables.length)
    const row = tables[t].content![1 + random(23)]
    const field = row.content![1].content![0].content![0].text!
    row.content![2].content = [p(`고침 ${k}`)]
    want.add(`${t}/${field}`)
  }
  const began = performance.now()
  const found = diffDocs(before, after)
  const took = performance.now() - began
  const names = found.flatMap((s) => s.changes.flatMap((c) => c.table?.rows.map((r) => r.name) ?? ['?']))
  assert(names.length === want.size && names.every((n) => [...want].some((w) => w.endsWith(`/${n}`))), `all ${want.size} edits in ~8,600 cells found, nothing else (${took.toFixed(0)} ms)`)
  assert(took < 2000, 'comparison is quick')
  // Entirely different long texts must not blow up either.
  const many = (x: string): string[] => Array.from({ length: 6000 }, (_, i) => `${x}${i}`)
  assert(lcs(many('a'), [...many('b'), 'a5']).length === 1, 'long unrelated sequences')

  console.log('== revision history table ==')
  const day = new Date(2026, 2, 5)
  const dates = ['2024-01-02', '2024.01.02', '24/01/02', '2024. 1. 2.', '20240102', ''].map((x) => dateLike(x, day)).join(' | ')
  assert(dates === '2026-03-05 | 2026.03.05 | 26/03/05 | 2026. 3. 5. | 20260305 | 2026-03-05', `dates follow the table: ${dates}`)
  assert(isRevisionTable(table(['일자', '버전', '개정 내역', '작성자'], ['a', '1.0', 'x', ''])) && !isRevisionTable(base), 'revision table recognised by its columns')
}
