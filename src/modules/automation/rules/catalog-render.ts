import { digest } from '../../../core/shared/hash.js'
import { inert, relativeLink } from './escape.js'
import type { CatalogManifest, Domain, ResolvedCatalogRule } from './model.js'
import { caseLine, LABELS, NO_REASON, sourceLine } from './render.js'

const NOTICE = '<!-- Gerado por qa automation rules render. Altere o manifesto e gere de novo. -->'
const WARNING =
  'Um caso ligado não é prova nem aceite da regra: faltam a execução, a revisão e o aceite.'
const PLAIN = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/

// Derived from the code only. A rewritten code gets a digest after `_`, which a plain one cannot
// contain, so similar codes never share an anchor.
function ruleAnchor(code: string) {
  const folded = code.toLowerCase()
  if (PLAIN.test(code)) return 'regra-' + folded
  const slug = folded.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return 'regra-' + slug + '_' + digest(folded).slice(0, 8)
}

function codeText(code: string) {
  return /^[\w ./-]+$/.test(code) ? '`' + code + '`' : inert(code)
}

function readableName(name: string) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function expectedLines({ expected }: ResolvedCatalogRule) {
  if (!expected?.length) return []
  const items = expected.map(
    ({ key, value }) => '  - ' + inert(key) + ': ' + inert(JSON.stringify(value)),
  )
  return ['- Esperado:', ...items]
}

function caseLinks({ document, coverage }: CatalogManifest, rule: ResolvedCatalogRule) {
  const count = rule.cases.length
  if (!count) return ['- Casos: nenhum. Motivo: ' + inert(rule.gap ?? NO_REASON)]
  if (count <= 5) return ['- Casos:', ...rule.cases.map((item) => caseLine(document, item))]
  const link = relativeLink(document, coverage) + '#' + ruleAnchor(rule.code)
  return ['- [Consultar os ' + count + ' casos vinculados](' + link + ')']
}

function ruleSection(manifest: CatalogManifest, rule: ResolvedCatalogRule) {
  const { document, references } = manifest
  return [
    '<a id="' + ruleAnchor(rule.code) + '"></a>',
    '',
    '### ' + codeText(rule.code) + ' ' + inert(rule.title ?? readableName(rule.name)),
    '',
    '- Regra: ' + inert(rule.description),
    ...(rule.alias ? ['- Apelido: ' + codeText(rule.alias)] : []),
    ...(references ? ['- Na spec: `' + rule.domain + '.' + rule.name + '.codigo`'] : []),
    sourceLine(document, rule),
    ...expectedLines(rule),
    ...caseLinks(manifest, rule),
    ...(rule.pending ? ['- Pendência: ' + inert(rule.pending)] : []),
    '',
  ]
}

function ruleLink(from: string, document: string, code: string) {
  const target = from === document ? '' : relativeLink(from, document)
  return '[' + codeText(code) + '](' + target + '#' + ruleAnchor(code) + ')'
}

/** Produce the rules page, grouped by domain. The same input gives the same bytes. */
export function renderRules(manifest: CatalogManifest, rules: ResolvedCatalogRule[]) {
  const { title, document, coverage, domains } = manifest
  const sections = domains.flatMap((domain) => {
    const own = rules.filter((rule) => rule.domain === domain.key)
    const index = own.map((rule) => ruleLink(document, document, rule.code)).join(' · ')
    return [
      '## ' + inert(domain.title),
      '',
      index || 'Nenhuma regra neste domínio.',
      '',
      ...own.flatMap((rule) => ruleSection(manifest, rule)),
    ]
  })
  const link = '[cobertura](' + relativeLink(document, coverage) + ')'
  const head = ['# ' + inert(title), '', NOTICE, '', WARNING, 'Veja a ' + link + '.', '']
  return [...head, ...sections].join('\n').trimEnd() + '\n'
}

function domainTable(manifest: CatalogManifest, domain: Domain, rules: ResolvedCatalogRule[]) {
  const { document, coverage } = manifest
  const rows = rules
    .filter((rule) => rule.domain === domain.key)
    .map((rule) => {
      const cases = rule.cases.map((item) => {
        if (item.state === 'unconfirmed') return inert(item.id) + ' (não confirmado)'
        return '[' + inert(item.id) + '](' + relativeLink(coverage, item.spec) + ')'
      })
      const link = ruleLink(coverage, document, rule.code)
      const anchor = '<a id="' + ruleAnchor(rule.code) + '"></a>'
      const code = cases.length > 5 ? anchor + link : link
      return '| ' + [code, cases.join(' · ') || '-', LABELS[rule.mapping]].join(' | ') + ' |'
    })
  const table = ['| Código | Casos | Situação |', '| --- | --- | --- |', ...rows]
  const body = rows.length ? table : ['Nenhuma regra neste domínio.']
  return ['## ' + inert(domain.title), '', ...body, '']
}

function noteList(title: string, empty: string, items: string[]) {
  return ['## ' + title, '', ...(items.length ? items : [empty]), '']
}

function totals(rules: ResolvedCatalogRule[]) {
  const count = (mapping: string) => rules.filter((rule) => rule.mapping === mapping).length
  return [
    'Total de códigos: ' + rules.length,
    'Com caso localizado: ' + count('mapped'),
    'Com citação pendente: ' + count('pending'),
    'Sem caso ligado: ' + count('uncovered'),
  ].join('. ')
}

/** Produce the coverage page: mapping per domain, then declared gaps and open questions. */
export function renderCoverage(manifest: CatalogManifest, rules: ResolvedCatalogRule[]) {
  const { title, document, coverage, domains } = manifest
  const note = (rule: ResolvedCatalogRule, reason: string) =>
    '- ' + ruleLink(coverage, document, rule.code) + ': ' + inert(reason)
  const gaps = rules
    .filter((rule) => rule.gap || rule.mapping === 'uncovered')
    .map((rule) => note(rule, rule.gap ?? NO_REASON))
  const open = rules.flatMap((rule) => (rule.pending ? [note(rule, rule.pending)] : []))
  const lines = [
    '# Cobertura: ' + inert(title),
    '',
    NOTICE,
    '',
    WARNING,
    'Veja as [regras](' + relativeLink(coverage, document) + ').',
    '',
    '## Resumo',
    '',
    totals(rules) + '.',
    '',
    ...domains.flatMap((domain) => domainTable(manifest, domain, rules)),
    ...noteList('Lacunas', 'Nenhuma lacuna declarada ou código sem caso.', gaps),
    ...noteList('Pendências', 'Nenhuma pendência declarada.', open),
  ]
  return lines.join('\n').trimEnd() + '\n'
}
