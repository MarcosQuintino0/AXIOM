/** Tables of rules and sources. */
import { asset, code, esc, href, rowArrow, table, tile } from '../design/components.js'
import { plural } from '../format.js'
import type { KnowledgeModel, Rule, Source } from '../knowledge-rules.js'
import { reviewDate, staleMark, stateMark } from './knowledge-parts.js'
import { mark } from './setup-parts.js'
import { sheet } from './tests-parts.js'

const arrow = { label: 'Abrir', quiet: true }

function ruleCells(rule: Rule, withArea: boolean) {
  const link = `<a href="${esc(href('rule', { id: rule.id }))}">${esc(rule.title)}</a>`
  return [
    `<span class="core-rule">${code(rule.id)}${link}</span>`,
    ...(withArea ? [esc(rule.area ?? 'Sem área')] : []),
    `<span class="core-state">${stateMark(rule.state)}${staleMark(rule.stale)}</span>`,
    esc(rule.reviewed ? reviewDate(rule.reviewed) : 'Sem revisão'),
    rowArrow(),
  ]
}

/** The area column exists only when the data has areas. */
export function ruleTable(rules: Rule[], withArea: boolean) {
  const columns = [
    { label: 'Regra' },
    ...(withArea ? [{ label: 'Área', optional: true }] : []),
    { label: 'Estado' },
    { label: 'Última revisão', optional: true },
    arrow,
  ]
  const rowsHtml = rules.map((rule) => ruleCells(rule, withArea))
  return sheet(table({ label: 'Regras', columns, rowsHtml }))
}

function sourceCells(source: Source, model: KnowledgeModel) {
  const link = `<a href="${esc(href('knowledge', { source: source.id }))}">${esc(source.name)}</a>`
  const linked = model.rules.filter((rule) => rule.sources.includes(source.id)).length
  return [
    asset(tile(source.icon, source.tone), link, source.detail),
    esc(source.kind),
    esc(plural(linked, 'regra', 'regras')),
    source.read ? mark('pass', 'check', source.reading) : mark('warn', 'warn', source.reading),
    rowArrow(),
  ]
}

/** Each source opens the rules that rely on it, within the current product. */
export function sourceTable(sources: Source[], model: KnowledgeModel) {
  const columns = [
    { label: 'Origem' },
    { label: 'Tipo', optional: true },
    { label: 'Regras vinculadas', optional: true },
    { label: 'Leitura' },
    arrow,
  ]
  const rowsHtml = sources.map((source) => sourceCells(source, model))
  return sheet(table({ label: 'Fontes', columns, rowsHtml }))
}
