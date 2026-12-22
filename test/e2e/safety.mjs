// End-to-end tests: nothing a person wrote may get lost, and problems are
// explained instead of failing silently. Each suite has its own app.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  answer, check, close, dialogText, docHtml, exportMenu, finish, launch, openFile, queueOpen, queueSave, suite, text,
  until, work
} from './harness.mjs'
import { asHtmlFile, sampleDoc } from '../fixtures.mjs'

const P = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })
const typeAtEnd = async (win, s) => {
  await win.click('.ProseMirror')
  await win.keyboard.press('Control+End')
  await win.keyboard.type(s)
}
const dirty = (win) => win.$eval('.app-file-status', (e) => e.classList.contains('is-dirty'))
const closeWindow = (app, choice) =>
  app
    .evaluate(({ BrowserWindow, dialog }, choice) => {
      dialog.showMessageBoxSync = () => choice
      BrowserWindow.getAllWindows()[0].close()
    }, choice)
    .catch(() => {})
const exited = (app) => Promise.race([new Promise((r) => app.process().once('exit', () => r(true))), new Promise((r) => setTimeout(() => r(false), 8000))])

const suites = [
  ['열 수 없는 파일은 이유를 알리고 원본을 건드리지 않음', async () => {
    const { app, win } = await launch()
    const unknown = asHtmlFile({ version: 1, title: 't', lang: 'ko', theme: {}, tiptapDoc: { type: 'doc', content: [P('중요'), { type: 'futureBlock', content: [P('x')] }] } })
    const cases = {
      'unknown.html': [unknown, '최신 버전'],
      'newer.html': [asHtmlFile({ ...sampleDoc(), version: 7 }), '최신 버전'],
      'broken.html': [docHtml('t', 'x').slice(0, 120), '손상'],
      'plain.html': ['<html><body>hi</body></html>', '편집 데이터가 없습니다']
    }
    for (const [name, [html, expected]] of Object.entries(cases)) {
      const f = join(work, name)
      writeFileSync(f, html)
      await openFile(app, win, f)
      const msg = await dialogText(win)
      check(`${name}: 이유 안내`, msg?.includes(expected), String(msg))
      await answer(win, '확인')
    }
    check('빈 문서로 바뀐 탭이 생기지 않음', (await win.$$('.tab')).length === 0)
    await queueOpen(app, join(work, '없는파일.html'))
    await win.click('.bar-split .bar-icon-btn >> nth=0')
    check('사라진 파일: 이유 안내', (await dialogText(win))?.includes('찾을 수 없습니다'))
    await close(app)
  }],

  ['저장 실패 안내와 안전한 저장', async () => {
    const dir = join(work, 'folder')
    mkdirSync(dir)
    const f = join(dir, 'doc.html')
    writeFileSync(f, docHtml('문서', '본문'))
    const { app, win } = await launch([f])
    await win.waitForFunction(() => document.querySelector('.ProseMirror').innerText.includes('본문'))
    await typeAtEnd(win, ' 추가')
    renameSync(dir, `${dir}-moved`)
    await win.click('.bar-btn-primary')
    const msg = await dialogText(win)
    check('폴더가 사라지면 이유와 할 일을 안내', msg?.includes('저장하지 못했습니다') && msg.includes('다른 위치'), String(msg))
    await answer(win, '확인')
    check('저장 안 됨 상태와 내용 유지', (await dirty(win)) && (await text(win)) === '본문 추가')
    renameSync(`${dir}-moved`, dir)
    await win.click('.bar-btn-primary')
    check('다시 저장하면 성공', await until(async () => !(await dirty(win))))
    check('임시 파일이 남지 않음', readdirSync(dir).join() === 'doc.html', readdirSync(dir).join())
    check('파일 내용이 온전함', readFileSync(f, 'utf8').trimEnd().endsWith('</html>') && readFileSync(f, 'utf8').includes('본문 추가'))
    await close(app)
  }],

  ['탭 닫기: 저장 / 저장 안 함 / 취소', async () => {
    const { app, win } = await launch()
    await win.click('.bar-icon-btn[aria-label="새 문서"]')
    await typeAtEnd(win, '메모')
    const closeActive = () => win.click('.tab.active .tab-close')
    await closeActive()
    check('저장할지 물음', (await dialogText(win))?.includes('저장할까요'))
    await answer(win, '취소')
    check('취소하면 그대로', (await win.$$('.tab')).length === 2 && (await text(win)) === '메모')
    const f = join(work, 'tab.html')
    await queueSave(app, f)
    await closeActive()
    await dialogText(win)
    await answer(win, '저장')
    check('저장하고 닫힘', (await until(() => existsSync(f))) && readFileSync(f, 'utf8').includes('메모') && (await until(async () => (await win.$$('.tab')).length === 0)))
    await typeAtEnd(win, '버릴 글')
    await win.click('.bar-icon-btn[aria-label="새 문서"]')
    await win.click('.tab >> nth=0')
    await closeActive()
    await dialogText(win)
    await answer(win, '저장 안 함')
    check('저장 안 함이면 바로 닫힘', await until(async () => (await win.$$('.tab')).length === 0 && (await text(win)) === ''))
    await close(app)
  }],

  ['비정상 종료 후 복구', async () => {
    const f = join(work, 'crash.html')
    writeFileSync(f, docHtml('사고문서', '저장된 내용'))
    const a = await launch([f])
    await a.win.waitForFunction(() => document.querySelector('.ProseMirror').innerText.includes('저장된'))
    await typeAtEnd(a.win, ' 저장 못한 글')
    const rec = join(a.userData, 'recovery')
    await until(() => existsSync(rec) && readdirSync(rec).some((n) => n.endsWith('.json')))
    // The app's own pid: on Windows app.process() is only the shell around it.
    process.kill(await a.app.evaluate(() => process.pid), 'SIGKILL')
    await exited(a.app)
    await new Promise((r) => setTimeout(r, 1500))

    const b = await launch([], a.userData)
    const asked = await dialogText(b.win)
    check('다시 켜면 복구를 물음 (문서 이름 표시)', asked?.includes('사고문서'), String(asked))
    await answer(b.win, '복구')
    check('저장 못한 글까지 돌아옴', await until(async () => (await text(b.win)) === '저장된 내용 저장 못한 글'), await text(b.win))
    await b.win.click('.bar-btn-primary')
    check('원래 파일에 저장됨', await until(() => readFileSync(f, 'utf8').includes('저장 못한 글')))
    await typeAtEnd(b.win, ' 버릴 글')
    await until(() => readdirSync(rec).some((n) => n.endsWith('.json')))
    void closeWindow(b.app, 1) // Don't save
    check("'저장 안 함'으로 닫으면 종료", await exited(b.app))
    check('버린 글은 다음에 복구를 묻지 않음', !existsSync(rec) || readdirSync(rec).length === 0)
  }],

  ['창 닫기: 저장', async () => {
    const f = join(work, 'close.html')
    writeFileSync(f, docHtml('닫기', '처음'))
    const { app, win } = await launch([f])
    await win.waitForFunction(() => document.querySelector('.ProseMirror').innerText.includes('처음'))
    await typeAtEnd(win, ' 나중')
    void closeWindow(app, 0) // Save
    check('저장 후 종료', (await exited(app)) && readFileSync(f, 'utf8').includes('처음 나중'))
  }],

  ['편집기 프로세스가 죽어도 다시 열리고 복구를 제안', async () => {
    const { app, win } = await launch()
    await typeAtEnd(win, '살아남을 글')
    await win.waitForTimeout(4500)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      dialog.showMessageBoxSync = () => 0
      BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer()
    })
    // Playwright can't follow a crashed page: look from the main process.
    const page = (js) => app.evaluate(({ BrowserWindow }, js) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(js), js).catch(() => null)
    check('복구 질문이 나타남', await until(async () => (await page(`document.querySelector('.modal')?.innerText ?? ''`))?.includes('복구'), 15000))
    await page(`[...document.querySelectorAll('.modal button')].find((b) => b.textContent === '복구').click()`)
    check('내용 복구', await until(async () => (await page(`document.querySelector('.ProseMirror').innerText.trim()`)) === '살아남을 글'))
    await close(app)
  }],

  ['링크 · 웹 그림 · 언어 기억', async () => {
    const { app, win, userData } = await launch()
    const link = () => win.click('.toolbar button[title="링크"]')
    const fill = async (v) => {
      await win.fill('.modal-field input', v)
      await win.keyboard.press('Enter')
    }
    await typeAtEnd(win, '홈페이지')
    await win.keyboard.press('Control+a')
    await link()
    await fill('javascript:alert(1)')
    check('위험한 주소는 거절하고 이유 표시', (await win.textContent('.modal-error'))?.includes('주소'))
    await fill('example.com')
    const href = () => win.$eval('.ProseMirror a', (a) => a.getAttribute('href')).catch(() => null)
    check('선택한 글에 링크', (await href()) === 'https://example.com', String(await href()))
    await link()
    check('다시 누르면 기존 주소가 보임', (await win.inputValue('.modal-field input')) === 'https://example.com')
    await fill('')
    check('비우면 링크 해제', (await href()) === null && (await text(win)) === '홈페이지')
    await win.keyboard.press('Control+End')
    await win.click('.toolbar button[title="이미지"]')
    await win.click('.tb-menu-item >> nth=1')
    await fill('https://example.com/a.png')
    check('주소로 그림 넣기', !!(await win.$('.ProseMirror img[src="https://example.com/a.png"]')))

    await win.keyboard.press('Control+z')
    await app.evaluate(({ Menu }) => {
      const view = Menu.getApplicationMenu().items.find((i) => i.label === '보기')
      view.submenu.items.find((i) => i.label.startsWith('언어')).click()
    })
    await win.waitForSelector('button[title^="Save"]')
    const packagedSafe = await app.evaluate(({ Menu, app }) => {
      const roles = Menu.getApplicationMenu().items.flatMap((i) => i.submenu.items.map((s) => s.role))
      return !app.isPackaged || !roles.includes('reload')
    })
    check('배포본에는 새로고침 메뉴가 없음', packagedSafe)
    await until(() => existsSync(join(userData, 'settings.json')) && readFileSync(join(userData, 'settings.json'), 'utf8').includes('"en"'))
    await close(app)
    const again = await launch([], userData)
    check('다음 실행에도 영어', !!(await again.win.$('button[title^="Save"]')))
    await answer(again.win, 'Delete').catch(() => {})
    await close(again.app)
  }],

  ['시작 화면과 메뉴가 창 안에 보임', async () => {
    const { app, win } = await launch()
    await win.click('.start-actions button >> nth=0')
    await win.waitForSelector('.ProseMirror table')
    check('서식으로 시작하면 제목·목차·표가 채워짐', (await win.inputValue('.doc-title-input')) === '인터페이스 정의서' && (await until(async () => (await win.$$('.doc-toc li')).length >= 9)) && !(await win.$('.start')))
    const inside = (sel) => win.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })
    await win.click('.bar-split-caret')
    check('최근 문서 메뉴', await inside('.bar-menu'))
    await win.keyboard.press('Escape')
    const box = await win.locator('.ProseMirror td').last().boundingBox()
    await win.evaluate(() => [...document.querySelectorAll('.ProseMirror td')].pop().scrollIntoView({ block: 'end' }))
    await win.waitForTimeout(300) // the menu closes on scroll
    const cell = await win.locator('.ProseMirror td').last().boundingBox()
    await win.mouse.click((cell ?? box).x + 10, (cell ?? box).y + 10, { button: 'right' })
    check('화면 아래쪽 칸의 오른쪽 클릭 메뉴', await inside('.ctx-menu'))
    await win.click('.ctx-tool >> nth=0')
    check('색상표', await inside('.ctx-palette'))
    await win.keyboard.press('Escape')
    await win.click('.tb-btn-menu:has-text("행")')
    const rows = await win.$$eval('.ProseMirror table:last-of-type tr, .ProseMirror tr', (r) => r.length)
    await win.click('.tb-menu-item:has-text("아래에 행 추가")')
    check('행 메뉴로 행 추가', (await win.$$('.ProseMirror tr')).length === rows + 1)
    await close(app)
  }],

  ['내보낸 문서: 주제별로 보기', async () => {
    const f = join(work, 'sections-src.html')
    writeFileSync(f, asHtmlFile({ ...sampleDoc(), theme: { viewMode: 'sections' } }))
    const { app, win } = await launch([f])
    await win.waitForFunction(() => document.querySelectorAll('.ProseMirror td').length > 1000, null, { timeout: 20000 })
    const out = join(work, 'sections.html')
    await queueSave(app, out)
    await exportMenu(win, '다른 이름으로 저장')
    await until(() => existsSync(out))
    await app.evaluate(async ({ BrowserWindow }, file) => {
      const w = new BrowserWindow({ show: false, width: 1200, height: 800 })
      await w.loadFile(file)
    }, out)
    const page = app.windows().find((w) => w.url().endsWith('sections.html'))
    const shown = () => page.$$eval('.doc-section', (s) => s.map((x, i) => (x.hidden ? -1 : i)).filter((i) => i >= 0).join())
    check('처음에는 첫 주제만', (await shown()) === '0', await shown())
    await page.click('.doc-toc a:text-is("전송 정보 3-2") >> nth=0')
    await page.waitForTimeout(200)
    const at = await page.evaluate(() => {
      const h = [...document.querySelectorAll('.doc-section:not([hidden]) h3')].find((x) => x.textContent === '전송 정보 3-2')
      return h.getBoundingClientRect().top - document.querySelector('.doc-content').getBoundingClientRect().top
    })
    check('목차를 누르면 그 주제를 불러와 위치로 이동', (await shown()) === '3' && Math.abs(at) < 60, `${await shown()} @${at}`)
    check('목차에 현재 위치 표시', (await page.textContent('.doc-toc a[aria-current]')) === '전송 정보 3-2')
    await page.click('.doc-pager-next')
    check('다음 주제', (await shown()) === '4')
    await page.click('.doc-view-toggle')
    check('전체 이어 보기로 전환', (await shown()) === '0,1,2,3,4')
    const long = readFileSync(out, 'utf8')
    check('파일 하나에 모든 내용 포함', !/src="(?!data:)|<link /.test(long.slice(0, long.indexOf('id="docdev-data"'))) && long.includes('4장 시스템 연계'))
    await close(app)
  }]
]

// Two at a time: enough to be quick without starving the timing-sensitive ones.
mkdtempSync(join(work, 'x-'))
const queue = [...suites]
await Promise.all([0, 1].map(async () => {
  for (let s; (s = queue.shift()); ) await suite(...s)
}))
finish()
