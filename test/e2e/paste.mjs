// End-to-end tests: pasting from other programs, tables with merged cells, and
// staying fast in long documents full of tables and pictures.

import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import {
  PNG_1PX, answer, check, close, dialogText, finish, insertTable, launch, note, suite, until, work
} from './harness.mjs'
import { asHtmlFile, sampleDoc } from '../fixtures.mjs'

// ---- clipboard contents as the real programs produce them -------------------
const td = (x) => (x.startsWith('<td') ? x : `<td height=22 width=72 style='height:16.5pt;width:54pt'>${x}</td>`)
const tr = (...cells) => `<tr height=22 style='height:16.5pt'>${cells.map(td).join('\n  ')}</tr>\n`
const excel = (rows) => `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=Generator content="Microsoft Excel 15"><style><!--table{mso-displayed-decimal-separator:"\\.";} td{padding-top:1px;color:black;font-size:11.0pt;} .xl65{background:#FFFF00;font-weight:700;}--></style></head><body link="#0563C1"><table border=0 cellpadding=0 cellspacing=0 style='border-collapse:collapse'><!--StartFragment-->${rows}<!--EndFragment--></table></body></html>`
const listItem = (marker, text, level = 1) =>
  `<p class=MsoListParagraph style='margin-left:38pt;text-indent:-18pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Wingdings'><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;</span></span></span><![endif]>${text}<o:p></o:p></p>`
const word = (body) => `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><style>p.MsoNormal{margin:0cm}</style></head><body lang=KO><!--StartFragment-->${body}<!--EndFragment--></body></html>`
const wordPicture = '<p class=MsoNormal><img width=100 height=50 src="file:///C:/Users/x/AppData/Local/Temp/msohtmlclip1/01/clip_image002.png"></p>'
const rtfPicture = `{\\rtf1\\ansi {\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn shapeType}{\\sv 75}}}\\picscalex100\\picw10\\pngblip\\bliptag1{\\*\\blipuid 00ab}\n${Buffer.from(PNG_1PX, 'base64').toString('hex')}${'00'.repeat(60)}}}{\\nonshppict{\\pict\\wmetafile8 ${'ab'.repeat(300)}}}}`

const fresh = async (win) => {
  if (await win.$('.modal-overlay')) await win.keyboard.press('Escape') // left by a failed check
  await win.click('.bar-icon-btn[aria-label="새 문서"]')
  await win.click('.ProseMirror')
}
const paste = (win, clip) =>
  win.evaluate(async (c) => {
    const dt = new DataTransfer()
    for (const [type, key] of [['text/html', 'html'], ['text/plain', 'text'], ['text/rtf', 'rtf']]) if (c[key]) dt.setData(type, c[key])
    if (c.png) dt.items.add(new File([Uint8Array.from(atob(c.png), (x) => x.charCodeAt(0))], 'a.png', { type: 'image/png' }))
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    await new Promise((r) => setTimeout(r, 200))
  }, clip)
const inCell = async (win, n) => {
  await win.click(`.ProseMirror td >> nth=${n}`)
  await win.waitForTimeout(250) // the editor picks up the caret asynchronously
}
/** The document as a compact line: {cells|… / next row}, • items, [그림]. */
const shape = (win) =>
  win.evaluate(() => {
    const f = (n) =>
      [...n.childNodes]
        .map((c) => {
          if (c.nodeType === 3) return c.data
          const t = c.tagName
          if (t === 'IMG') return c.src.startsWith('data:') ? '[그림]' : '[깨진 그림]'
          if (t === 'TABLE')
            return `{${[...c.rows].map((r) => [...r.cells].map((x) => (x.colSpan > 1 ? `c${x.colSpan}:` : '') + (x.rowSpan > 1 ? `r${x.rowSpan}:` : '') + f(x).replace(/¶$/, '')).join('|')).join(' / ')}}`
          if (t === 'P' || t === 'PRE') return `${f(c)}¶`
          if (/^H\d$/.test(t)) return `${t}:${f(c)}¶`
          if (t === 'UL') return `<${[...c.children].map((li) => `•${f(li)}`).join('')}>`
          if (t === 'OL') return `<${[...c.children].map((li) => `#${f(li)}`).join('')}>`
          if (t === 'BR') return c.className ? '' : '⏎'
          return ['COLGROUP', 'BUTTON'].includes(t) ? '' : f(c)
        })
        .join('')
    return f(document.querySelector('.ProseMirror')).replace(/¶+$/, '')
  })
const expectShape = async (win, name, want) => {
  const got = await shape(win)
  check(name, got === want, got)
}

function png(w, h) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const line = w * 3 + 1
  const raw = Buffer.alloc(line * h)
  for (let y = 0; y < h; y++) {
    const noise = randomBytes(120)
    for (let x = 1; x < line; x++) raw[y * line + x] = noise[(x >> 5) % 120]
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}

await Promise.all([
  (async () => {
    const { app, win } = await launch()
    const twoByTwo = { html: excel(tr('<td class=xl65>이름</td>', '수량') + tr('사과', '3')), text: '이름\t수량\r\n사과\t3\r\n', png: PNG_1PX }
    const oneCell = { html: excel(tr('한칸')), text: '한칸\r\n', png: PNG_1PX }

    await suite('엑셀에서 붙여넣기', async () => {
      await paste(win, twoByTwo)
      await expectShape(win, '빈 문서에 표로', '{이름|수량 / 사과|3}')
      await fresh(win)
      await insertTable(win)
      await inCell(win, 5)
      await paste(win, twoByTwo)
      await expectShape(win, '표 끝 칸에 붙이면 행·열이 늘어남', '{||| / ||| / ||이름|수량 / ||사과|3}')
      await fresh(win)
      await paste(win, { ...twoByTwo, html: excel(tr('<td colspan=2 class=xl65>합친 칸</td>') + tr('a', 'b')) })
      await expectShape(win, '병합 셀 유지', '{c2:합친 칸 / a|b}')
      await fresh(win)
      await insertTable(win)
      await inCell(win, 1)
      await paste(win, oneCell)
      await expectShape(win, '한 칸을 표 안에', '{|| / |한칸| / ||}')
      await fresh(win)
      await win.keyboard.type('앞글 ')
      await win.waitForTimeout(150)
      await paste(win, oneCell)
      await expectShape(win, '한 칸을 문장 중간에 (1칸짜리 표가 아니라 글로)', '앞글 한칸')
    })

    await suite('메모장 · DB 툴에서 붙여넣기 (탭으로 나뉜 글)', async () => {
      const tsv = { text: '가\t나\r\n다\t라\r\n' }
      await fresh(win)
      await insertTable(win)
      await inCell(win, 0)
      await paste(win, tsv)
      await expectShape(win, '표의 각 칸으로', '{|| / 가|나| / 다|라|}')
      await fresh(win)
      await paste(win, tsv)
      await expectShape(win, '빈 문서에는 표로', '{가|나 / 다|라}')
      await fresh(win)
      await paste(win, { text: '이름\t설명\r\nA\t"두\n줄, ""인용"""\r\n' })
      await expectShape(win, '줄바꿈·따옴표가 든 칸', '{이름|설명 / A|두⏎줄, "인용"}')
      await fresh(win)
      await paste(win, { text: '\tif (a) {\r\n\t\tb()\r\n\t}' })
      check('들여쓴 코드는 표로 바꾸지 않음', !(await shape(win)).includes('{|'), await shape(win))
    })

    await suite('워드에서 붙여넣기', async () => {
      await fresh(win)
      await paste(win, {
        html: word(`<h1>개요</h1>${listItem('l', '하나')}${listItem('n', '속 하나', 2)}${listItem('l', '둘')}<p class=MsoNormal>사이글</p>${listItem('1.', '첫째')}${listItem('2.', '둘째')}<table class=MsoTableGrid border=1><tr><td valign=top><p class=MsoNormal>셀1<o:p></o:p></p></td><td><p class=MsoNormal>셀2</p></td></tr></table>`),
        text: 'x'
      })
      await expectShape(win, '제목 · 여러 단계 목록 · 번호 목록 · 표', 'H1:개요¶<•하나¶<•속 하나¶>•둘¶>사이글¶<#첫째¶#둘째¶>{셀1|셀2}')
      await fresh(win)
      await paste(win, { html: word(`<p class=MsoNormal>앞</p>${wordPicture}`), text: '앞', rtf: rtfPicture })
      check('그림까지 함께', /앞¶.*\[그림\]/.test(await shape(win)), await shape(win))
      await fresh(win)
      await paste(win, { html: word(`<p class=MsoNormal>앞</p>${wordPicture}`), text: '앞' })
      const msg = await dialogText(win)
      check('가져올 수 없는 그림은 깨진 채 넣지 않고 알려 줌', msg?.includes('그림') && !(await shape(win)).includes('깨진'), String(msg))
      await answer(win, '확인')
    })

    await suite('그림 · 앱 안에서 복사', async () => {
      await fresh(win)
      await insertTable(win)
      await inCell(win, 1)
      await paste(win, { png: PNG_1PX })
      await expectShape(win, '스크린샷을 표 칸에', '{|| / |[그림]| / ||}')
      await fresh(win)
      await paste(win, { html: '<img src="https://example.com/a.png">', png: PNG_1PX })
      await expectShape(win, '브라우저에서 복사한 그림은 문서 안에 저장', '[그림]')
      await fresh(win)
      await paste(win, { ...twoByTwo })
      await win.keyboard.press('Control+a')
      await win.waitForTimeout(150)
      await win.keyboard.press('Control+c')
      await win.waitForTimeout(150)
      await fresh(win)
      await win.keyboard.press('Control+v')
      await win.waitForTimeout(300)
      await expectShape(win, '표 전체를 다른 탭으로', '{이름|수량 / 사과|3}')
    })

    await suite('병합된 표에서 자동 맞춤 · 번호 열', async () => {
      await fresh(win)
      await paste(win, { html: excel(tr('<td colspan=3>제목</td>') + tr('<td rowspan=2>묶음</td>', '길고 긴 내용이 들어 있는 칸입니다', 'c1') + tr('b2', 'c2')), text: 'x' })
      await inCell(win, 2)
      await win.click('.toolbar button[title="표 크기 자동 맞춤"]')
      await win.waitForTimeout(50)
      const [a, b, c] = await win.$$eval('.ProseMirror tr:nth-child(2) td', (cells) => cells.map((x) => x.offsetWidth))
      check('긴 글이 든 열이 가장 넓어짐', b > a * 2 && b > c * 2, `${a}/${b}/${c}`)
      await win.click('.toolbar .tb-btn-menu:has-text("열")')
      await win.click('.tb-menu-item:has-text("맨 앞에 번호 열 추가")')
      await win.waitForTimeout(50)
      await expectShape(win, '번호 열을 넣어도 병합이 유지됨', '{1|c3:제목 / 2|r2:묶음|길고 긴 내용이 들어 있는 칸입니다|c1 / 3|b2|c2}')
      // Commands in quick succession are still separate undo steps.
      for (let i = 0; i < 2; i++) await win.click('.toolbar button[title="실행 취소"]')
      await win.waitForTimeout(150)
      await expectShape(win, '실행 취소로 되돌아감', '{c3:제목 / r2:묶음|길고 긴 내용이 들어 있는 칸입니다|c1 / b2|c2}')

      // Auto-fit right after pasting: within the editor's 500 ms window, in
      // which adjacent edits are otherwise merged into one undo step.
      await fresh(win)
      const left = await win.evaluate(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const dt = new DataTransfer()
        dt.setData('text/html', '<table><tr><td>가</td><td>나</td></tr><tr><td>다</td><td>라</td></tr></table>')
        document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
        await wait(60)
        document.querySelector('.toolbar button[title="표 크기 자동 맞춤"]').click()
        await wait(60)
        document.querySelector('.toolbar button[title="실행 취소"]').click()
        await wait(60)
        return document.querySelectorAll('.ProseMirror td').length
      })
      check('붙여넣은 직후 자동 맞춤을 취소해도 표는 남음', left === 4, `칸 ${left}개`)
    })
    await close(app)
  })()
])

await suite('그림 60장이 든 긴 문서의 속도', async () => {
  const doc = sampleDoc(2)
  const blocks = doc.tiptapDoc.content
  for (let i = 0; i < 60; i++) {
    blocks.splice(Math.floor(((i + 1) * blocks.length) / 61), 0, { type: 'image', attrs: { src: `data:image/png;base64,${png(1200, 700 + i)}` } })
  }
  const file = join(work, 'heavy.html')
  writeFileSync(file, asHtmlFile(doc))
  const { app, win, userData } = await launch([file])
  await win.waitForFunction(() => document.querySelectorAll('.ProseMirror td').length > 5000, null, { timeout: 40000 })
  const r = await win.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const cell = document.querySelectorAll('.ProseMirror td p')[300]
    cell.scrollIntoView({ block: 'center' })
    document.querySelector('.ProseMirror').focus()
    const range = document.createRange()
    range.selectNodeContents(cell)
    range.collapse(false)
    getSelection().removeAllRanges()
    getSelection().addRange(range)
    await wait(600)
    const times = []
    const type = async () => {
      const t = performance.now()
      document.execCommand('insertText', false, 'x')
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
      times.push(performance.now() - t)
    }
    for (let i = 0; i < 25; i++) await type()
    await wait(5000) // first recovery snapshot, pictures included
    const stalls = []
    new PerformanceObserver((l) => l.getEntries().forEach((e) => stalls.push(Math.round(e.duration)))).observe({ type: 'longtask' })
    await type()
    await wait(4500) // the next one
    times.sort((a, b) => a - b)
    return { median: times[12], stalls }
  })
  const worst = Math.max(0, ...r.stalls)
  note(`글자 입력 중간값 ${r.median.toFixed(1)}ms, 자동 보관 때 가장 긴 멈춤 ${worst}ms`)
  check('글자 입력 40ms 미만', r.median < 40, r.median.toFixed(1))
  check('자동 보관이 화면을 멈추지 않음 (200ms 미만)', worst < 200, `${worst}ms`)
  const rec = join(userData, 'recovery')
  await until(() => existsSync(rec) && readdirSync(rec).some((n) => n.endsWith('.json')))
  const names = readdirSync(rec)
  const json = names.find((n) => n.endsWith('.json'))
  check('그림은 한 번만 따로 보관', names.filter((n) => n.endsWith('.img')).length === 60 && statSync(join(rec, json)).size < 5e6, names.length)

  process.kill(await app.evaluate(() => process.pid), 'SIGKILL')
  await new Promise((r) => setTimeout(r, 2000))
  const again = await launch([], userData)
  await dialogText(again.win)
  await answer(again.win, '복구')
  const back = await until(() => again.win.evaluate(() => document.querySelectorAll('.ProseMirror img[src^="data:image/png"]').length === 60), 15000)
  check('비정상 종료 후 그림 60장까지 모두 복구', back)
  await close(again.app)
})
finish()
