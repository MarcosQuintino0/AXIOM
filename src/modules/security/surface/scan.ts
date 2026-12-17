import { maskSecrets } from '../mask.js'
import type { SinkRule } from './rules.js'
import { allRules } from './rules-logic.js'
import type { SinkHit, SourceFile } from './types.js'

const MAX_LINE = 400
const PER_KIND_PER_FILE = 6
const COMMENT = /^\s*(?:\/\/|#|\*|\/\*|--|<!--)/
const READ =
  /\b(?:findOne|findById|findByPk|find_one|findUnique|fetchone|fetch_one|objects\.get|get_object\w*|SELECT|first)\b|\.get\(/i
const COUNTER =
  /\b(?:balance|stock|credit|quantity|remaining|uses|used|points|inventory|count|redeemed|limit)\w*/i
const WRITE =
  /(?:\.save\(|\.update\w*\(|\bUPDATE\b|\.set\(|-=|\+=|\.decrement|\.increment|\.insert|\.create\()/
const GUARD =
  /(?:FOR\s+UPDATE|select_for_update|\$inc|\bF\(['"]|transaction|\block\b|mutex|atomic|with_lock|version)/i

function snippet(line: string) {
  const text = maskSecrets(line.trim())
  return text.length > 110 ? text.slice(0, 107) + '...' : text
}

function raceHits(file: SourceFile): SinkHit[] {
  const hits: SinkHit[] = []
  const { lines } = file
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? ''
    if (line.length > MAX_LINE || !READ.test(line) || COMMENT.test(line)) continue
    const window = lines.slice(Math.max(0, index - 8), index + 16)
    const ahead = lines.slice(index, index + 16)
    const writes =
      ahead.some((next) => WRITE.test(next)) && ahead.some((next) => COUNTER.test(next))
    if (writes && !window.some((next) => GUARD.test(next)))
      hits.push({
        kind: 'race',
        label: 'leitura, decisão e escrita sem trava (corrida ou gasto duplo)',
        file: file.path,
        line: index + 1,
        weight: 4,
        snippet: snippet(line),
      })
  }
  return hits.slice(0, PER_KIND_PER_FILE)
}

interface ScanState {
  hits: SinkHit[]
  perKind: Map<string, number>
  seen: Set<string>
  controls: Record<string, number>
}

function applyRule(rule: SinkRule, file: SourceFile, index: number, state: ScanState) {
  const line = file.lines[index] ?? ''
  if (!rule.rx.test(line) || rule.not?.test(line)) return
  if (rule.kind === 'control') {
    state.controls[rule.label] = (state.controls[rule.label] ?? 0) + 1
    return
  }
  const count = state.perKind.get(rule.kind) ?? 0
  const key = rule.kind + index
  if (count >= PER_KIND_PER_FILE || state.seen.has(key)) return
  state.seen.add(key)
  state.perKind.set(rule.kind, count + 1)
  const weight = rule.weight + (rule.boost?.test(line) ? 2 : 0)
  state.hits.push({
    kind: rule.kind,
    label: rule.label,
    file: file.path,
    line: index + 1,
    weight,
    snippet: snippet(line),
  })
}

/** Apply every line rule that targets the file language. Counts are capped per kind and file. */
export function scanFile(file: SourceFile, controls: Record<string, number>): SinkHit[] {
  const state: ScanState = { hits: [], perKind: new Map(), seen: new Set(), controls }
  const rules = allRules.filter((rule) => !rule.langs || rule.langs.includes(file.lang))
  file.lines.forEach((line, index) => {
    if (line.length > MAX_LINE || (file.lang !== 'config' && COMMENT.test(line))) return
    for (const rule of rules) applyRule(rule, file, index, state)
  })
  return file.lang === 'config' ? state.hits : [...state.hits, ...raceHits(file)]
}
