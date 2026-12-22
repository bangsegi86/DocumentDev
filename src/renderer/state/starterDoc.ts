import type { JSONContent } from '@tiptap/core'
import type { Lang } from '@shared/types'

const text = (t: string, bold = false): JSONContent => ({ type: 'text', text: t, ...(bold ? { marks: [{ type: 'bold' }] } : {}) })
const p = (...content: JSONContent[]): JSONContent => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
const h = (level: number, t: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(t)] })
const table = (...rows: string[][]): JSONContent => ({
  type: 'table',
  content: rows.map((cells, r) => ({
    type: 'tableRow',
    content: cells.map((c) => ({ type: r === 0 ? 'tableHeader' : 'tableCell', content: [c ? p(text(c)) : p()] }))
  }))
})

/** A ready-made outline for an interface specification, to fill in. */
export function starterDoc(lang: Lang): { title: string; doc: JSONContent } {
  const ko = lang === 'ko'
  const tr = (k: string, e: string): string => (ko ? k : e)
  const today = new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD
  const fields = [tr('번호', 'No.'), tr('필드명', 'Field'), tr('설명', 'Description'), tr('타입', 'Type'), tr('길이', 'Length'), tr('필수', 'Required'), tr('비고', 'Notes')]
  return {
    title: tr('인터페이스 정의서', 'Interface Specification'),
    doc: {
      type: 'doc',
      content: [
        h(1, tr('개정 이력', 'Revision History')),
        table([tr('일자', 'Date'), tr('버전', 'Version'), tr('개정 내역', 'Changes'), tr('작성자', 'Author')], [today, '1.0', tr('최초 작성', 'First version'), '']),
        h(1, tr('개요', 'Overview')),
        p(text(tr('이 문서가 다루는 시스템과 연계 목적을 적으세요.', 'Describe the systems involved and why they are connected.'))),
        h(1, tr('인터페이스 방식', 'Connection')),
        p(text(tr('연계 방식(REST API, DB 링크, 파일 전송 등)과 주기를 적으세요.', 'Describe the method (REST API, database link, file transfer, …) and how often it runs.'))),
        h(1, tr('인터페이스 목록', 'Interfaces')),
        table([tr('번호', 'No.'), tr('인터페이스 ID', 'Interface ID'), tr('이름', 'Name'), tr('보내는 곳', 'From'), tr('받는 곳', 'To'), tr('주기', 'Schedule')], ['1', 'IF_001', '', '', '', '']),
        h(1, tr('인터페이스 상세', 'Details')),
        h(2, 'IF_001'),
        p(text(tr('설명: ', 'Purpose: '), true)),
        h(3, tr('요청', 'Request')),
        table(fields, ['1', '', '', '', '', '', '']),
        h(3, tr('응답', 'Response')),
        table(fields, ['1', '', '', '', '', '', '']),
        h(3, tr('예시', 'Example')),
        { type: 'codeBlock', attrs: { language: 'json' }, content: [text('{\n  "code": "0000",\n  "message": "OK"\n}')] },
        p()
      ]
    }
  }
}
