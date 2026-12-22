/**
 * Clean-up for HTML that Microsoft Office puts on the clipboard.
 *
 * Word doesn't send lists as <ul>/<ol>: each item is a paragraph styled
 * `mso-list:l0 level1 lfo1` with its bullet or number typed out as text.
 * Pictures are links to temporary files the page can't read; their actual
 * bytes are only in the RTF flavour of the clipboard.
 */

export function isOfficeHtml(html: string): boolean {
  return /urn:schemas-microsoft-com:office|mso-|class="?Mso/i.test(html)
}

/** PNG/JPEG pictures embedded in RTF, in document order, as data URIs. */
export function rtfImages(rtf: string): string[] {
  const out: string[] = []
  for (let at = rtf.indexOf('\\pict'); at >= 0; at = rtf.indexOf('\\pict', at + 5)) {
    if (!/[\\{\s]/.test(rtf[at + 5] ?? '')) continue // \picture…, \picw…
    // Text directly in the \pict group; nested property groups are skipped.
    let own = ''
    let depth = 0
    let i = at
    for (let from = at; i < rtf.length; i++) {
      const c = rtf[i]
      if (c === '{') {
        if (depth++ === 0) own += rtf.slice(from, i) + ' '
      } else if (c === '}') {
        if (depth === 0) {
          own += rtf.slice(from, i)
          break
        }
        if (--depth === 0) from = i + 1
      }
    }
    const kind = /\\(png|jpeg)blip/.exec(own)
    const hex = (/(?:^|[\s])([0-9a-fA-F\s]+)$/.exec(own.slice(own.lastIndexOf('\\')))?.[1] ?? '').replace(/\s+/g, '')
    if (!kind || hex.length < 100) continue // e.g. the \wmetafile duplicate
    let bin = ''
    for (let k = 0; k + 1 < hex.length; k += 2) bin += String.fromCharCode(parseInt(hex.slice(k, k + 2), 16))
    out.push(`data:image/${kind[1]};base64,${btoa(bin)}`)
  }
  return out
}

const listLevel = (el: Element): number => {
  const m = /mso-list:\s*l\d+\s+level(\d+)/i.exec(el.getAttribute('style') ?? '')
  return m ? Number(m[1]) : 0
}

/** Remove a list paragraph's typed-out marker and return it. */
function takeMarker(p: Element): string {
  const ignore = p.querySelector('span[style*="mso-list:Ignore" i], span[style*="mso-list: Ignore" i]')
  if (ignore) {
    const text = ignore.textContent ?? ''
    // The marker's font wrapper goes too, if there is nothing else in it.
    let el: Element = ignore
    while (el.parentElement && el.parentElement !== p && el.parentElement.textContent === text) el = el.parentElement
    el.remove()
    return text.trim()
  }
  // Older form: the marker sits between <![if !supportLists]> and <![endif]>,
  // which the parser turns into comments.
  const walker = p.ownerDocument.createTreeWalker(p, NodeFilter.SHOW_COMMENT)
  while (walker.nextNode()) {
    const open = walker.currentNode as Comment
    if (!/if !supportLists/i.test(open.data)) continue
    let text = ''
    for (let n = open.nextSibling; n && !(n.nodeType === 8 && /endif/i.test((n as Comment).data)); ) {
      const next = n.nextSibling
      text += n.textContent ?? ''
      n.remove()
      n = next
    }
    return text.trim()
  }
  return ''
}

function buildLists(doc: Document): void {
  const items = Array.from(doc.querySelectorAll('p, div')).filter((p) => listLevel(p) > 0 && !p.querySelector('p, table'))
  const done = new Set<Element>()
  for (const first of items) {
    if (done.has(first)) continue
    // A run of list paragraphs that follow each other directly.
    const run = [first]
    for (let n = first.nextElementSibling; n && items.includes(n); n = n.nextElementSibling) run.push(n)
    run.forEach((p) => done.add(p))

    const anchor = doc.createComment('')
    first.before(anchor)
    const open: { level: number; tag: string; el: Element }[] = []
    const roots: Element[] = []
    for (const p of run) {
      const level = listLevel(p)
      const marker = takeMarker(p)
      const tag = /^[([]?(\d+|[a-zA-Z가-하]|[ivxIVX]+)[.)\]]/.test(marker) || /^[①-⑳]/.test(marker) ? 'ol' : 'ul'
      while (open.length && (open[open.length - 1].level > level || (open[open.length - 1].level === level && open[open.length - 1].tag !== tag))) open.pop()
      let top = open[open.length - 1]
      if (!top || top.level < level) {
        const el = doc.createElement(tag)
        const parentItem = top?.el.lastElementChild
        if (parentItem) parentItem.appendChild(el)
        else roots.push(el)
        top = { level, tag, el }
        open.push(top)
      }
      const li = doc.createElement('li')
      const body = doc.createElement('p')
      body.append(...Array.from(p.childNodes))
      li.appendChild(body)
      top.el.appendChild(li)
      p.remove()
    }
    anchor.replaceWith(...roots)
  }
}

export interface CleanResult {
  html: string
  /** Pictures that could not be brought along. */
  lostImages: number
}

export function cleanOfficeHtml(html: string, rtf: string): CleanResult {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  buildLists(doc)

  // Pictures: use the bytes from the RTF when they match up one to one.
  const local = Array.from(doc.querySelectorAll('img')).filter((i) => !/^(data:|https?:)/i.test(i.getAttribute('src') ?? ''))
  const pictures = local.length ? rtfImages(rtf) : []
  const matched = pictures.length === local.length
  local.forEach((img, i) => (matched ? img.setAttribute('src', pictures[i]) : img.remove()))

  // Office states "black text" everywhere; that would override the theme.
  doc.querySelectorAll<HTMLElement>('[style*="color" i]').forEach((el) => {
    if (/^(black|windowtext|rgb\(0, 0, 0\)|#000(000)?)$/i.test(el.style.color)) el.style.removeProperty('color')
  })
  return { html: doc.documentElement.outerHTML, lostImages: matched ? 0 : local.length }
}
