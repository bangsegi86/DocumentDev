/**
 * Turn what a person types into a usable link target: "example.com" becomes
 * https://example.com, "me@example.com" becomes a mailto:, "#제목" stays an
 * in-document anchor. Returns null for anything that isn't a web, mail,
 * phone or anchor link (javascript:, file:, …).
 */
export function normalizeLink(input: string): string | null {
  const s = input.trim()
  if (!s || /\s/.test(s)) return null
  if (s.startsWith('#')) return s.length > 1 ? s : null
  if (/^(mailto|tel):.+/i.test(s)) return s
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(s)) return `mailto:${s}`
  const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})(?=[:/]|$)/i.test(s) // rarely served over https
  const url = /^https?:\/\//i.test(s)
    ? s
    : /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)
      ? null
      : `${local ? 'http' : 'https'}://${s}`
  if (!url) return null
  try {
    return new URL(url).hostname ? url : null
  } catch {
    return null
  }
}

/** Same, limited to web addresses (for images). */
export function normalizeWebUrl(input: string): string | null {
  const url = normalizeLink(input)
  return url && /^https?:/i.test(url) ? url : null
}
