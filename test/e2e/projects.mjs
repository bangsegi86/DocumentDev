// Projects (a folder of documents) and document versions.
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { PNG_1PX, answer, check, close, dialogText, docHtml, finish, launch as start, paste, queueOpen, queueSave, suite, text, until, work } from './harness.mjs'

// These documents are tiny: a step that takes longer than this is stuck.
async function launch(...args) {
  const started = await start(...args)
  started.win.setDefaultTimeout(6000)
  return started
}
const folder = () => mkdtempSync(join(work, 'project-'))
const all = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String) : [])
const count = (dir, end) => all(join(dir, '.docdev')).filter((f) => f.endsWith(end)).length
const versions = (win) => win.$$eval('.version-main b', (b) => b.map((x) => x.textContent))
const idOf = (file) => /<meta name="docdev-id" content="([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1]

async function openProject(app, win, dir) {
  await queueOpen(app, dir)
  await win.click('.start-actions button >> nth=2')
  await win.waitForSelector('.project-panel .tb-btn-menu')
}
async function type(win, s) {
  await win.click('.ProseMirror p >> nth=0')
  await win.keyboard.press('Control+Home')
  await win.keyboard.type(s)
}
const save = async (win) => {
  await win.click('.bar-btn-primary')
  await until(async () => (await win.textContent('.app-file')).includes('저장됨'))
}
const waitVersions = (win, n) => until(async () => (await versions(win)).length === n)
const confirm = async (win, label) => {
  const said = await dialogText(win)
  await answer(win, label)
  await win.waitForSelector('.modal[role="alertdialog"]', { state: 'detached' })
  return said
}

await Promise.all([
  suite('프로젝트와 버전 기록', async () => {
    const dir = folder()
    const file = join(dir, '정의서.html')
    writeFileSync(file, docHtml('정의서', '원래 내용'))
    writeFileSync(join(dir, '웹페이지.html'), '<html><body>문서가 아님</body></html>')
    const { app, win, userData } = await launch()
    await openProject(app, win, dir)
    check('문서만 목록에 나옴', (await win.$$('.project-docs li')).length === 1 && (await win.textContent('.project-doc-name')) === '정의서')
    check('폴더를 열기만 해서는 아무것도 만들지 않음', !existsSync(join(dir, '.docdev')))
    await queueOpen(app, file)
    await win.click('.bar-split .bar-icon-btn >> nth=0')
    await until(async () => (await text(win)) === '원래 내용')
    await win.click('.toolbar button[title^="버전 기록"]')

    await type(win, '하나 ')
    await paste(win, { png: PNG_1PX })
    await save(win)
    check('첫 저장: 원래 내용과 저장한 내용이 모두 남음', await waitVersions(win, 2), (await versions(win)).join())
    check('양쪽 패널을 열면 목차를 접어 본문 폭 확보', await win.$eval('.doc-root', (e) => e.classList.contains('sidebar-collapsed') || innerWidth >= 1500))
    check('문서 파일에는 버전이 들어가지 않음', !readFileSync(file, 'utf8').includes('원래 내용</p><script') && all(join(dir, '.docdev')).length > 0)

    await win.click('.version-actions button')
    await win.fill('.modal textarea', '필드 추가')
    check('버전 이름을 제안', (await win.inputValue('.modal input')) === 'v1.0')
    await confirm(win, '남기기')
    check('버전 남기기: 같은 내용의 자동 기록을 대신함', (await until(async () => (await versions(win))[0] === 'v1.0')) && (await versions(win)).length === 2)
    check('메모 표시', (await win.textContent('.version-main >> nth=0')).includes('필드 추가'))
    check('목록과 제목에 버전 표시', (await win.textContent('.project-doc-version')) === 'v1.0' && (await win.textContent('.app-file')).includes('v1.0'))

    await type(win, '둘 ')
    check('고치면 "이후 수정됨"', await until(async () => (await win.textContent('.app-file')).includes('v1.0 이후 수정됨')))
    await save(win)
    await waitVersions(win, 3)
    await save(win)
    await win.waitForTimeout(500)
    check('바뀐 것 없이 저장하면 늘지 않음', (await versions(win)).length === 3)
    check('같은 그림은 한 번만 저장', count(dir, '.png') === 1, String(count(dir, '.png')))

    await win.click('.version-main:has-text("v1.0")')
    const frame = await (await win.waitForSelector('.version-view iframe')).contentFrame()
    const shown = await frame.waitForSelector('.doc-content p').then(() => frame.textContent('.doc-content'))
    check('예전 내용 보기', shown.includes('하나') && !shown.includes('둘'), shown.slice(0, 80))
    check('보기 화면의 그림', await frame.$eval('.doc-content img', (i) => i.src.startsWith('data:image/png')))
    await win.keyboard.press('Escape')
    await win.waitForSelector('.version-view', { state: 'detached' })

    await type(win, '저장 안 한 것 ')
    await win.click('.version-icon[aria-label="v1.0 되돌리기"]')
    await confirm(win, '되돌리기')
    check('되돌리기', await until(async () => !(await text(win)).includes('둘') && (await text(win)).includes('하나')), await text(win))
    check('되돌리기 전의 저장 안 한 내용도 버전으로 남음', await waitVersions(win, 4))
    check('되돌린 그림', (await win.$$('.ProseMirror img')).length === 1)
    await win.click('.ProseMirror')
    await win.keyboard.press('Control+z')
    check('되돌리기를 취소할 수 있음', (await text(win)).includes('저장 안 한 것'))
    await save(win)

    // Named versions stay when only names are shown; deleting is for good.
    await win.click('.version-actions input')
    check('남긴 버전만 보기', (await versions(win)).join() === 'v1.0')
    // Look for what was deleted itself, wherever it may still be: here in v1.0
    // and in a copy made by restoring and saving it.
    const holding = () => all(join(dir, '.docdev')).filter((f) => f.endsWith('.gz') && gunzipSync(readFileSync(join(dir, '.docdev', f))).toString().includes('"text":"하나 "')).length
    const total = () => readdirSync(join(dir, '.docdev', 'history', idOf(file), 'versions')).length
    const earlier = total()
    await win.click('.version-icon[aria-label="v1.0 되돌리기"]')
    await confirm(win, '되돌리기')
    await until(async () => !(await text(win)).includes('둘'))
    await save(win)
    check('되돌려 저장한 버전은 원본과 같은 내용으로 봄', (await until(() => total() === earlier + 1)) && holding() === 1, `${holding()}개`)
    await win.click('.version-icon[aria-label="v1.0 완전히 삭제"]')
    await confirm(win, '완전히 삭제')
    check('완전히 삭제: 똑같은 사본까지 어디에도 남지 않음', await until(() => holding() === 0 && total() === earlier - 1), `${holding()}개, 버전 ${earlier} → ${total()}`)
    await type(win, '저장 안 한 것 ')
    await save(win)
    const left = await versions(win)
    await close(app)

    // Renamed outside the app; the project is open again on the next start.
    const renamed = join(dir, '새 이름.html')
    renameSync(file, renamed)
    const again = await launch([], userData)
    await again.win.waitForSelector('.project-docs button')
    check('다시 켜면 프로젝트가 열려 있음', (await again.win.textContent('.project-doc-name')) === '새 이름')
    await again.win.click('.project-docs button')
    await until(async () => (await text(again.win)).includes('저장 안 한 것'))
    await again.win.click('.toolbar button[title^="버전 기록"]')
    check('파일 이름을 바꿔도 기록이 이어짐', await until(async () => (await versions(again.win)).length >= 3), `${left} → ${await versions(again.win)}`)
    await type(again.win, '이름 바꾼 뒤 ')
    await save(again.win)

    // A copy is a new document from its first save on.
    const copy = join(dir, '사본.html')
    copyFileSync(renamed, copy)
    await again.win.evaluate(() => window.dispatchEvent(new Event('focus')))
    await again.win.click('.project-docs button:has-text("사본")')
    await until(async () => (await again.win.textContent('.app-file')).includes('사본'))
    check('복사한 파일은 기록을 물려받지 않음', await waitVersions(again.win, 0))
    await type(again.win, '사본에서 ')
    await save(again.win)
    check('복사한 파일은 따로 기록', (await waitVersions(again.win, 2)) && idOf(copy) !== idOf(renamed), (await versions(again.win)).join())
    await close(again.app)
  }),

  suite('버전 기록: 새 문서 · 덮어쓰기 · 폴더 밖 · 오류', async () => {
    const dir = folder()
    mkdirSync(join(dir, '하위'))
    const { app, win } = await launch()
    await openProject(app, win, dir)
    await win.click('.toolbar button[title^="버전 기록"]')
    check('저장 전 안내', (await win.textContent('.version-panel')).includes('프로젝트 폴더에 저장하면'))
    await type(win, '새 문서 ')
    const file = join(dir, '하위', '새 문서.html')
    await queueSave(app, file)
    await save(win)
    check('새 문서를 하위 폴더에 저장', (await waitVersions(win, 1)) && (await until(async () => (await win.$('.project-folder')) !== null)))

    // Another program changes the file; the user overwrites it.
    const id = idOf(file)
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('새 문서 ', '남이 고친 글 '))
    const later = new Date(Date.now() + 5000)
    utimesSync(file, later, later)
    await type(win, '내 것 ')
    await win.click('.bar-btn-primary')
    await dialogText(win)
    await win.click('.modal-actions button:has-text("덮어")')
    check('덮어쓴 다른 내용도 버전으로 남음', (await waitVersions(win, 3)) && idOf(file) === id, (await versions(win)).join())
    await win.click('.version-main >> nth=1')
    const frame = await (await win.waitForSelector('.version-view iframe')).contentFrame()
    check('덮어쓴 내용 확인', await until(async () => (await frame.textContent('body')).includes('남이 고친 글')))
    await win.click('.version-view .modal-btn-primary')

    // The history can't be written: the document itself must still be saved.
    writeFileSync(join(dir, '.docdev', 'project.json'), JSON.stringify({ format: 99 }))
    await type(win, '더 새로운 앱 ')
    await win.click('.bar-btn-primary')
    const said = await dialogText(win)
    check('기록에 실패해도 문서는 저장되고 이유를 알림', said?.includes('더 새로운 DocumentDev') && readFileSync(file, 'utf8').includes('더 새로운 앱'), said)
    await answer(win, '확인')

    const outside = join(work, '폴더 밖.html')
    writeFileSync(outside, docHtml('밖', '폴더 밖 문서'))
    await queueOpen(app, outside)
    await win.click('.bar-split .bar-icon-btn >> nth=0')
    check('폴더 밖 문서 안내', await until(async () => (await win.textContent('.version-panel')).includes('폴더 밖에 있어')))
    await type(win, '밖 ')
    await save(win)
    check('폴더 밖에는 기록하지 않음', !existsSync(join(work, '.docdev')))
    const refused = await win.evaluate((p) => window.api.projectOpenDoc(p), outside)
    check('폴더 밖 파일은 프로젝트로 열 수 없음', refused.error === 'ENOTALLOWED')
    check('고른 적 없는 폴더는 열 수 없음', (await win.evaluate((p) => window.api.projectOpen(p), work)) === null)
    await close(app)
  }),

  suite('버전 비교와 개정 이력', async () => {
    const dir = folder()
    const { app, win } = await launch()
    await openProject(app, win, dir)
    await win.click('.start-actions button >> nth=0') // the interface specification starter
    await win.waitForSelector('.ProseMirror table')
    await win.click('.toolbar button[title^="버전 기록"]')
    const file = join(dir, '정의서.html')
    await queueSave(app, file)
    await save(win)
    await waitVersions(win, 1)
    const cell = (table, n) => win.locator(`.ProseMirror table >> nth=${table}`).locator('td').nth(n)
    const put = async (table, n, s) => {
      await cell(table, n).click()
      await win.keyboard.type(s)
    }
    const history = () => win.$$eval('.ProseMirror table >> nth=0', (t) => [...t[0].rows].slice(1).map((r) => [...r.cells].map((c) => c.innerText.trim()).join('|')))
    await put(0, 3, '홍길동')
    await put(2, 1, 'ITM_CD')
    await put(2, 4, '30')
    await win.click('.version-actions button')
    check('이미 있는 버전이면 개정 이력 추가를 꺼 둠', (await win.isChecked('.modal-check input')) === false)
    await confirm(win, '남기기')
    await until(async () => (await versions(win))[0] === 'v1.0')

    await cell(2, 4).click()
    await win.keyboard.press('End')
    await win.keyboard.press('Backspace')
    await win.keyboard.press('Backspace')
    await win.keyboard.type('50')
    await win.click('.version-icon[aria-label="v1.0 지금 문서와 비교"]')
    await win.waitForSelector('.compare-table')
    const row = (await win.innerText('.compare-table tr')).replace(/\s+/g, ' ')
    check('저장하지 않은 변경도 필드 이름으로 비교', /변경 ITM_CD 길이 30 → 50/.test(row), row)
    check('어느 부분인지 표시', (await win.textContent('.compare-body h3')) === '인터페이스 상세 › IF_001 › 요청')
    check('바뀐 것만 표시', (await win.$$('.compare-table tr')).length === 1 && (await win.textContent('.compare-count')).includes('1개'))
    await win.keyboard.press('Escape')
    await win.waitForSelector('.compare-view', { state: 'detached' })

    await win.click('.version-actions button')
    check('변경 내용을 자동으로 채움', (await win.inputValue('.modal textarea')) === 'ITM_CD 길이 30 → 50', await win.inputValue('.modal textarea'))
    check('개정 이력 추가가 켜져 있음', await win.isChecked('.modal-check input'))
    await confirm(win, '남기기')
    await until(async () => (await versions(win))[0] === 'v1.1')
    const rows = await history()
    check('개정 이력 표에 같은 모양으로 한 줄 추가', rows.length === 2 && /^\d{4}-\d\d-\d\d\|1\.1\|ITM_CD 길이 30 → 50\|홍길동$/.test(rows[1]), rows.join(' / '))
    check('추가한 줄까지 파일에 저장', readFileSync(file, 'utf8').includes('ITM_CD 길이 30 → 50</p>'))

    await win.click('.version-icon[aria-label="v1.1 지금 문서와 비교"]')
    check('바뀐 것이 없으면 그렇게 알림', await until(async () => (await win.$('.compare-none')) !== null))
    await win.selectOption('.compare-view select >> nth=0', { label: 'v1.0' })
    await win.selectOption('.compare-view select >> nth=1', { label: 'v1.1' })
    check('두 버전끼리 비교', await until(async () => (await win.$$('.compare-table tr')).length === 2))
    await win.click('.compare-view .modal-btn-primary')

    // The next version doesn't list the history table's own new row.
    await win.click('.version-actions button')
    check('개정 이력에 추가한 줄은 변경으로 세지 않음', (await win.inputValue('.modal textarea')) === '')
    await win.click('.modal-check input')
    await confirm(win, '남기기')
    await until(async () => (await versions(win))[0] === 'v1.2')
    check('끄면 개정 이력에 넣지 않음', (await history()).length === 2)
    await close(app)
  })
])
finish()
