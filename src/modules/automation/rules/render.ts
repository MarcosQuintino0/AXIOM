import { inert, relativeLink } from './escape.js'
import type { Manifest, Mapping, ResolvedCase, ResolvedRule } from './model.js'

/** Reader wording for each mapping state. */
export const LABELS: Record<Mapping, string> = {
  mapped: 'Caso localizado',
  pending: 'Citação pendente',
  uncovered: 'Sem caso ligado',
}
/** Text used when a rule without cases gives no reason. */
export const NO_REASON = 'Motivo não informado no manifesto'

interface Entry {
  rule: ResolvedRule
  anchor: string
}

function codeLink({ rule, anchor }: Entry) {
  return '[' + inert(rule.code) + '](#' + anchor + ')'
}

function caseLink(document: string, { id, spec, state }: ResolvedCase) {
  return state === 'unconfirmed'
    ? inert(id) + ' (não confirmado)'
    : '[' + inert(id) + '](' + relativeLink(document, spec) + ')'
}

function summary(document: string, entries: Entry[]) {
  const count = (mapping: Mapping) => entries.filter((item) => item.rule.mapping === mapping).length
  const totals = [
    'Total de códigos: ' + entries.length,
    'Com caso localizado: ' + count('mapped'),
    'Com citação pendente: ' + count('pending'),
    'Sem caso ligado: ' + count('uncovered'),
  ]
  return [
    '## Resumo',
    '',
    totals.join('. ') + '.',
    '',
    '| Código | Regra | Casos | Situação |',
    '| --- | --- | --- | --- |',
    ...entries.map((entry) => {
      const { description, mapping, cases } = entry.rule
      const links = cases.map((item) => caseLink(document, item)).join('<br>') || '-'
      return '| ' + [codeLink(entry), inert(description), links, LABELS[mapping]].join(' | ') + ' |'
    }),
    '',
  ]
}

function uncoveredList(entries: Entry[]) {
  const items = entries
    .filter((item) => item.rule.mapping === 'uncovered')
    .map((entry) => '- ' + codeLink(entry) + ': ' + inert(entry.rule.gap ?? NO_REASON))
  return [
    '## Códigos sem caso ligado',
    '',
    ...(items.length ? items : ['Nenhum código do manifesto está sem caso ligado.']),
    '',
  ]
}

/** Describe the source of a rule, linking it from `document` only when the file was found. */
export function sourceLine(document: string, { source, sourceFound }: ResolvedRule) {
  const title = inert(source.title)
  const revision = ', revisão ' + inert(source.revision)
  if (!source.path) return '- Fonte: ' + title + revision
  if (!sourceFound) {
    const pending = ' (arquivo pendente, sem link: ' + inert(source.path) + ')'
    return '- Fonte: ' + title + revision + pending
  }
  const link = relativeLink(document, source.path, source.anchor)
  return '- Fonte: [' + title + '](' + link + ')' + revision
}

/** Describe one cited case, linking it from `document` only when it was located. */
export function caseLine(document: string, { id, spec, state }: ResolvedCase) {
  if (state === 'unconfirmed')
    return '  - ' + inert(id) + ' em ' + inert(spec) + ' (não confirmado, sem link)'
  const link = '[' + inert(id) + '](' + relativeLink(document, spec) + ')'
  const note = state === 'excluded' ? exclusionNote(spec) : ''
  return '  - ' + link + ' em ' + inert(spec) + note
}

function exclusionNote(spec: string) {
  return /\.cy\.[cm]?[jt]sx?$/i.test(spec)
    ? ' (caso Cypress pendente ou desativado)'
    : ' (pode ser excluído da execução com skip ou fixme)'
}

function detail(document: string, { rule, anchor }: Entry, level: string) {
  const cases = rule.cases.length
    ? ['- Casos citados:', ...rule.cases.map((item) => caseLine(document, item))]
    : ['- Sem caso ligado. Motivo: ' + inert(rule.gap ?? NO_REASON)]
  return [
    '<a id="' + anchor + '"></a>',
    '',
    level + ' ' + inert(rule.code),
    '',
    '- Descrição: ' + inert(rule.description),
    sourceLine(document, rule),
    '- Situação: ' + LABELS[rule.mapping],
    ...cases,
    '',
  ]
}

function details(document: string, entries: Entry[]) {
  if (entries.every((item) => item.rule.area === undefined))
    return entries.flatMap((entry) => detail(document, entry, '###'))
  const areas = new Map<string | undefined, Entry[]>()
  for (const entry of entries) {
    const group = areas.get(entry.rule.area)
    if (group) group.push(entry)
    else areas.set(entry.rule.area, [entry])
  }
  return [...areas].flatMap(([area, group]) => [
    '### ' + (area === undefined ? 'Sem área' : inert(area)),
    '',
    ...group.flatMap((entry) => detail(document, entry, '####')),
  ])
}

/** Produce the catalog page. The same manifest and project state give the same bytes. */
export function renderCatalog({ title, document }: Manifest, rules: ResolvedRule[]) {
  const entries = rules.map((rule, index) => ({ rule, anchor: 'regra-' + (index + 1) }))
  const lines = [
    '# ' + inert(title),
    '',
    '<!-- Gerado por qa automation rules render. Altere o manifesto e gere de novo. -->',
    '',
    'Esta página mostra quais casos citam cada código. Um caso ligado não é prova nem aceite da',
    'regra: faltam a execução, a revisão da comparação e o aceite do responsável.',
    '',
    ...summary(document, entries),
    ...uncoveredList(entries),
    '## Regras',
    '',
    ...details(document, entries),
  ]
  return lines.join('\n').trimEnd() + '\n'
}
