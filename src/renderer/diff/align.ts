// Sequence alignment shared by every level of the document comparison.

/** Index pairs of a longest common subsequence of `a` and `b`. */
export function lcs(a: string[], b: string[]): [number, number][] {
  const out: [number, number][] = []
  align(a, b, 0, a.length, 0, b.length, out)
  return out
}

/** Above this many cells the exact table would be slow; split first. */
const MAX_CELLS = 4_000_000

function align(a: string[], b: string[], a0: number, a1: number, b0: number, b1: number, out: [number, number][]): void {
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++])
  const tail: [number, number][] = []
  while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.push([--a1, --b1])
  const n = a1 - a0
  const m = b1 - b0
  if (n && m) {
    if (n * m <= MAX_CELLS) {
      const w = m + 1
      const len = new Uint32Array((n + 1) * w)
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          len[i * w + j] =
            a[a0 + i] === b[b0 + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])
        }
      }
      for (let i = 0, j = 0; i < n && j < m; ) {
        if (a[a0 + i] === b[b0 + j]) out.push([a0 + i++, b0 + j++])
        else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++
        else j++
      }
    } else {
      // Split at items that occur exactly once on both sides.
      let i = a0
      let j = b0
      for (const [x, y] of uniqueAnchors(a, b, a0, a1, b0, b1)) {
        align(a, b, i, x, j, y, out)
        out.push([x, y])
        i = x + 1
        j = y + 1
      }
      if (i > a0) align(a, b, i, a1, j, b1, out)
    }
  }
  out.push(...tail.reverse())
}

function uniqueAnchors(a: string[], b: string[], a0: number, a1: number, b0: number, b1: number): [number, number][] {
  const once = (s: string[], from: number, to: number): Map<string, number> => {
    const at = new Map<string, number>()
    for (let i = from; i < to; i++) at.set(s[i], at.has(s[i]) ? -1 : i)
    return at
  }
  const inB = once(b, b0, b1)
  const pairs = [...once(a, a0, a1)]
    .filter(([k, i]) => i >= 0 && (inB.get(k) ?? -1) >= 0)
    .map(([k, i]) => [i, inB.get(k)!] as [number, number])
  // Longest increasing run of the b positions.
  const ends: number[] = []
  const prev: number[] = []
  pairs.forEach(([, y], k) => {
    let lo = 0
    let hi = ends.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[ends[mid]][1] < y) lo = mid + 1
      else hi = mid
    }
    prev[k] = lo ? ends[lo - 1] : -1
    ends[lo] = k
  })
  const run: [number, number][] = []
  for (let k = ends.length ? ends[ends.length - 1] : -1; k >= 0; k = prev[k]) run.push(pairs[k])
  return run.reverse()
}

/** Pair similar items of two short lists, keeping their order, so that the
 *  total similarity is highest. Items scoring below `min` stay unpaired. */
export function pairSimilar(n: number, m: number, score: (i: number, j: number) => number, min: number): [number, number][] {
  if (!n || !m || n * m > 40_000) return []
  const w = m + 1
  const best = new Float64Array((n + 1) * w)
  const s = new Float64Array(n * m)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const v = score(i, j)
      s[i * m + j] = v >= min ? v : 0
      const pair = v >= min ? v + best[(i + 1) * w + j + 1] : 0
      best[i * w + j] = Math.max(pair, best[(i + 1) * w + j], best[i * w + j + 1])
    }
  }
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m; ) {
    const v = s[i * m + j]
    if (v && best[i * w + j] === v + best[(i + 1) * w + j + 1]) out.push([i++, j++])
    else if (best[i * w + j] === best[(i + 1) * w + j]) i++
    else j++
  }
  return out
}

/** The stretches between matched pairs: [a from, a to, b from, b to]. */
export function gaps(pairs: [number, number][], n: number, m: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  let i = 0
  let j = 0
  for (const [x, y] of [...pairs, [n, m] as [number, number]]) {
    if (x > i || y > j) out.push([i, x, j, y])
    i = x + 1
    j = y + 1
  }
  return out
}

export const words = (s: string): string[] => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? []

/** Share of words two texts have in common, 0–1. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  const x = words(a).filter((w) => w.trim())
  const y = words(b).filter((w) => w.trim())
  if (!x.length || !y.length) return 0
  const left = new Map<string, number>()
  for (const w of x) left.set(w, (left.get(w) ?? 0) + 1)
  let same = 0
  for (const w of y) {
    const n = left.get(w) ?? 0
    if (n) {
      same++
      left.set(w, n - 1)
    }
  }
  return (2 * same) / (x.length + y.length)
}

export interface Piece {
  op: 'same' | 'del' | 'ins'
  text: string
}

/** Differences between two texts, by word or by line. */
export function diffText(before: string, after: string, by: 'word' | 'line' = 'word'): Piece[] {
  const split = by === 'word' ? words : (s: string): string[] => s.split('\n')
  const glue = by === 'word' ? '' : '\n'
  const a = split(before)
  const b = split(after)
  const out: Piece[] = []
  const push = (op: Piece['op'], parts: string[]): void => {
    if (!parts.length) return
    const last = out[out.length - 1]
    if (last?.op === op) last.text += glue + parts.join(glue)
    else out.push({ op, text: parts.join(glue) })
  }
  let i = 0
  let j = 0
  for (const [x, y] of [...lcs(a, b), [a.length, b.length] as [number, number]]) {
    push('del', a.slice(i, x))
    push('ins', b.slice(j, y))
    if (x < a.length) push('same', [a[x]])
    i = x + 1
    j = y + 1
  }
  return out
}
