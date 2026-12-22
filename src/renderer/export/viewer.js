// Runs inside every exported .html (inlined by template.ts). Plain browser
// JavaScript, no dependencies. Without it the page is still a complete,
// readable document; this only adds navigation conveniences and speed.
;(function () {
  'use strict'
  var root = document.querySelector('.doc-root')
  var container = document.querySelector('.doc-content')
  var crumbs = document.getElementById('doc-breadcrumb')
  if (!root || !container || !crumbs) return
  var ko = document.documentElement.lang === 'ko'
  function tr(k, e) { return ko ? k : e }
  function all(sel, el) { return [].slice.call((el || document).querySelectorAll(sel)) }
  function make(tag, cls, text) {
    var el = document.createElement(tag)
    if (cls) el.className = cls
    if (text) el.textContent = text
    if (tag === 'button') el.type = 'button'
    return el
  }

  // ---- Structure -------------------------------------------------------
  // The body is a flat list of blocks. Group it into sections (one per H1)
  // and, inside them, chunks (one per heading). Off-screen chunks are skipped
  // by the browser (content-visibility), so very long documents stay fast.
  var sections = []
  var chunk = null
  function startSection(title) {
    var el = make('section', 'doc-section')
    sections.push({ el: el, title: title })
    startChunk()
  }
  function startChunk() {
    chunk = make('div', 'doc-chunk')
    sections[sections.length - 1].el.appendChild(chunk)
  }
  ;[].slice.call(container.childNodes).forEach(function (node) {
    if (node.tagName === 'H1' || !sections.length) startSection(node.tagName === 'H1' ? node.textContent : '')
    else if (node.tagName === 'H2' || node.tagName === 'H3') startChunk()
    chunk.appendChild(node)
  })
  // Whitespace before the first heading is not a section of its own.
  if (sections.length > 1 && !sections[0].el.textContent.trim() && !sections[0].el.querySelector('img, table, hr')) sections.shift()
  sections.forEach(function (s) { container.appendChild(s.el) })

  var headings = all('h1, h2, h3', container)
  var links = {}
  all('.doc-toc a').forEach(function (a) { links[decode(a.getAttribute('href'))] = a })
  function decode(hash) {
    try { return decodeURIComponent(String(hash || '').slice(1)) } catch (e) { return '' }
  }

  // ---- One topic at a time ----------------------------------------------
  var canSplit = sections.length > 1
  var split = canSplit && root.getAttribute('data-view') === 'sections'
  var current = 0
  var pager = make('nav', 'doc-pager')
  var prev = make('button', 'doc-pager-btn')
  var next = make('button', 'doc-pager-btn doc-pager-next')
  pager.appendChild(prev)
  pager.appendChild(next)
  container.appendChild(pager)
  prev.addEventListener('click', function () { show(current - 1); container.scrollTop = 0 })
  next.addEventListener('click', function () { show(current + 1); container.scrollTop = 0 })

  function show(index) {
    current = Math.max(0, Math.min(sections.length - 1, index))
    sections.forEach(function (s, i) {
      // "until-found": hidden, yet the browser's own find (Ctrl+F) still
      // looks inside and reveals it. Older browsers simply hide it.
      if (split && i !== current) s.el.setAttribute('hidden', 'until-found')
      else s.el.removeAttribute('hidden')
    })
    pager.hidden = !split
    label(prev, tr('이전', 'Previous'), sections[current - 1])
    label(next, tr('다음', 'Next'), sections[current + 1])
    update()
  }
  function label(btn, word, section) {
    btn.style.visibility = section ? '' : 'hidden'
    btn.textContent = ''
    if (!section) return
    btn.appendChild(make('small', '', word))
    btn.appendChild(document.createTextNode(section.title || tr('처음', 'Start')))
  }
  function sectionOf(el) {
    for (var i = 0; i < sections.length; i++) if (sections[i].el.contains(el)) return i
    return -1
  }
  sections.forEach(function (s, i) {
    s.el.addEventListener('beforematch', function () { show(i) })
  })
  /** Make the target of an in-page link visible. */
  function reveal(id) {
    var el = id && document.getElementById(id)
    var i = el ? sectionOf(el) : -1
    if (i >= 0 && split && i !== current) { show(i); container.scrollTop = 0 }
    return i >= 0 ? el : null
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]')
    if (!a) return
    reveal(decode(a.getAttribute('href'))) // then the browser scrolls to it
    if (narrow.matches && a.closest('.doc-toc')) root.classList.add('sidebar-collapsed')
  }, true)
  function followHash() {
    var el = reveal(decode(location.hash))
    if (el) el.scrollIntoView()
  }
  window.addEventListener('hashchange', followHash)

  if (canSplit) {
    var bar = document.querySelector('.doc-viewbar')
    var toggle = make('button', 'doc-view-toggle')
    var relabel = function () {
      toggle.textContent = split ? tr('전체 이어 보기', 'Show as one page') : tr('주제별로 보기', 'Show by topic')
    }
    toggle.addEventListener('click', function () {
      var here = headings[active] || sections[current].el
      split = !split
      relabel()
      show(Math.max(0, sectionOf(here)))
      here.scrollIntoView()
    })
    relabel()
    bar.appendChild(toggle)
  }

  // ---- "You are here" -----------------------------------------------------
  var active = -1
  var marked = null
  function topOf(h) {
    // A heading opens its chunk; measuring the chunk avoids forcing layout of
    // skipped content. (Headings nested in quotes/cells are measured as is.)
    var c = h.parentNode
    return (c.className === 'doc-chunk' ? c : h).getBoundingClientRect().top
  }
  function update() {
    var threshold = container.getBoundingClientRect().top + 90
    var trail = [null, null, null]
    active = -1
    for (var i = 0; i < headings.length; i++) {
      var h = headings[i]
      if (split && !sections[current].el.contains(h)) continue
      if (topOf(h) > threshold) break
      var level = Number(h.tagName.charAt(1))
      trail[level - 1] = h
      for (var k = level; k < 3; k++) trail[k] = null
      active = i
    }
    if (marked) { marked.removeAttribute('aria-current'); marked = null }
    if (active >= 0 && links[headings[active].id]) {
      marked = links[headings[active].id]
      marked.setAttribute('aria-current', 'true')
      if (marked.offsetParent) marked.scrollIntoView({ block: 'nearest' })
    }
    crumbs.textContent = ''
    trail.filter(Boolean).forEach(function (el, idx) {
      if (idx > 0) crumbs.appendChild(make('span', 'crumb-sep', '\u203A'))
      var span = make('span', 'crumb')
      var a = make('a', '', el.textContent)
      a.href = '#' + el.id
      span.appendChild(a)
      crumbs.appendChild(span)
    })
  }
  var queued = false
  function schedule() {
    if (queued) return
    queued = true
    requestAnimationFrame(function () { queued = false; update() })
  }
  container.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', schedule)

  // ---- Contents list ------------------------------------------------------
  var filter = document.getElementById('doc-toc-filter')
  var empty = document.getElementById('doc-toc-empty')
  var items = all('.doc-toc li')
  filter.addEventListener('input', function () {
    var q = filter.value.trim().toLowerCase()
    var shown = 0
    items.forEach(function (li) {
      var hit = !q || li.textContent.toLowerCase().indexOf(q) !== -1
      li.style.display = hit ? '' : 'none'
      if (hit) shown++
    })
    empty.hidden = shown !== 0 || !items.length
  })
  var narrow = window.matchMedia('(max-width: 760px)')
  if (narrow.matches) root.classList.add('sidebar-collapsed')
  document.getElementById('doc-sidebar-toggle').addEventListener('click', function () {
    root.classList.toggle('sidebar-collapsed')
  })

  // ---- Copy button on every code block -----------------------------------
  function legacyCopy(text) {
    var ta = make('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy') } catch (e) { /* nothing else to try */ }
    ta.remove()
  }
  all('pre', container).forEach(function (pre) {
    var btn = make('button', 'doc-copy', tr('복사', 'Copy'))
    btn.addEventListener('click', function () {
      var text = (pre.querySelector('code') || pre).textContent
      function done() {
        btn.textContent = tr('복사됨', 'Copied')
        setTimeout(function () { btn.textContent = tr('복사', 'Copy') }, 1500)
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text); done() })
      } else { legacyCopy(text); done() }
    })
    pre.appendChild(btn)
  })

  show(0)
  if (location.hash) followHash()
})()
