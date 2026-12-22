import documentCss from '../styles/document.css?raw'
import viewerJs from './viewer.js?raw'
import { HIGHLIGHT_CSS } from './highlightCss'
import { PAYLOAD_ELEMENT_ID } from '@shared/constants'

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

interface TemplateParts {
  title: string
  lang: string
  logoDataUrl: string
  themeCss: string
  tocHtml: string
  bodyHtml: string
  payloadJson: string
  viewMode: 'scroll' | 'sections'
  docId?: string
}

/**
 * Assemble the final, self-contained 3-pane documentation HTML.
 * All CSS (layout + theme variables + syntax highlighting) is inlined, and the
 * editable JSON payload is embedded in an inert <script> block for re-opening.
 */
export function renderDocumentHtml(parts: TemplateParts): string {
  const title = escapeHtml(parts.title || (parts.lang === 'ko' ? '제목 없음' : 'Untitled'))
  const logo = parts.logoDataUrl
    ? `<img class="doc-logo" src="${escapeHtml(parts.logoDataUrl)}" alt="logo" />`
    : ''
  return `<!doctype html>
<html lang="${escapeHtml(parts.lang)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="generator" content="DocumentDev" />
${parts.docId ? `<meta name="docdev-id" content="${escapeHtml(parts.docId)}" />\n` : ''}<title>${title}</title>
<style>
html, body { margin: 0; padding: 0; height: 100%; }
${documentCss}
${HIGHLIGHT_CSS}
${parts.themeCss}
</style>
</head>
<body>
<div class="doc-root" data-view="${parts.viewMode}">
  <header class="doc-topbar">${logo}<span class="doc-topbar-title">${title}</span></header>
  <div class="doc-layout">
    <nav class="doc-sidebar">
      <div class="doc-sidebar-head">
        <span class="doc-sidebar-title">${parts.lang === 'ko' ? '목차' : 'Contents'}</span>
        <button class="doc-sidebar-toggle" id="doc-sidebar-toggle" type="button" title="${parts.lang === 'ko' ? '목차 접기/펼치기' : 'Show or hide contents'}" aria-label="${parts.lang === 'ko' ? '목차 접기/펼치기' : 'Show or hide contents'}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M9.5 4v16"/></svg></button>
      </div>
      <div class="doc-toc">
        <input class="doc-toc-filter" id="doc-toc-filter" type="search" placeholder="${parts.lang === 'ko' ? '목차 검색' : 'Filter contents'}" aria-label="${parts.lang === 'ko' ? '목차 검색' : 'Filter contents'}" />
${parts.tocHtml}
        <p class="doc-toc-empty" id="doc-toc-empty" hidden>${parts.lang === 'ko' ? '일치하는 항목이 없습니다.' : 'No matching headings.'}</p>
      </div>
    </nav>
    <div class="doc-main">
      <div class="doc-viewbar"><div class="doc-breadcrumb" id="doc-breadcrumb"></div></div>
      <main class="doc-content">
${parts.bodyHtml}
      </main>
    </div>
  </div>
</div>
<script>${viewerJs}</script>
<script id="${PAYLOAD_ELEMENT_ID}" type="application/json">${parts.payloadJson}</script>
</body>
</html>
`
}
