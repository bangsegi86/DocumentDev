// Synthetic documents for tests — no real customer data. The shape mimics a
// large interface spec: chapters (H1) > H2 > H3, each with a wide field table.

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) })
const p = (...content) => ({ type: 'paragraph', content })
const h = (level, t) => ({ type: 'heading', attrs: { level, id: null }, content: [text(t)] })
// Default-valued attributes are spelled out, as in files saved by early versions.
const cellAttrs = () => ({ colspan: 1, rowspan: 1, colwidth: null, backgroundColor: null })
const cell = (type, t) => ({ type, attrs: cellAttrs(), content: [t ? p(text(t)) : { type: 'paragraph' }] })
const row = (type, cells) => ({ type: 'tableRow', content: cells.map((c) => cell(type, c)) })

const COLUMNS = ['번호', 'Field Name', 'Description', 'Type', 'Len/Dec', 'NULL', '초기값', 'KEY', '변환 및 매핑 설명']

function fieldTable(rows, seed) {
  return {
    type: 'table',
    content: [
      row('tableHeader', COLUMNS),
      ...Array.from({ length: rows }, (_, i) =>
        row('tableCell', [
          String(i + 1),
          `FIELD_${seed}_${i + 1}_CD`,
          `예시 항목 ${i + 1}`,
          i % 3 ? 'V2' : 'N',
          String(10 + (i % 4) * 10),
          '',
          '',
          i < 2 ? 'PK' : '',
          i % 4 ? '' : '예시 전송번호를 기준으로 한 순서 값'
        ])
      )
    ]
  }
}

/** ~4,300 table cells, 31 headings at scale 1 (5 chapters). */
export function sampleDoc(scale = 1) {
  const content = [h(1, '개정이력'), p(text('예시 문서입니다.'))]
  for (let c = 1; c <= 4 * scale; c++) {
    content.push(h(1, `${c}장 시스템 연계`))
    for (const dir of ['A to B', 'B to A']) {
      content.push(h(2, dir))
      for (let k = 1; k <= 2 + (dir === 'A to B' ? 1 : 0); k++) {
        content.push(
          h(3, `전송 정보 ${c}-${k}`),
          { type: 'blockquote', content: [p(text('기본정보'))] },
          p(text('TableName: ', [{ type: 'bold' }]), text(`IF_SAMPLE_${c}_${k}`)),
          fieldTable(23, `${c}${k}`)
        )
      }
    }
  }
  return { version: 1, title: '예시 인터페이스 정의서', lang: 'ko', theme: {}, tiptapDoc: { type: 'doc', content } }
}

/** Wrap a document payload the way a saved .html file carries it. */
export function asHtmlFile(docFile) {
  const json = JSON.stringify(docFile).replace(/</g, '\\u003c')
  return `<!doctype html><html><body><script id="docdev-data" type="application/json">${json}</script></body></html>`
}
