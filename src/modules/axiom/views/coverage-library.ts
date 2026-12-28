/** Biblioteca do mapa: every rule in use, the passage it came from and the contract of the API. */
import { fold, type Rule, type RuleOrigin } from '../coverage/model.js'
import { plain } from '../coverage/rule-cases.js'
import { backLink, esc, href, lucide, type LucideName, v2Link } from '../design/components.js'
import { plural } from '../format.js'
import { missingItem } from './coverage-area.js'
import {
  areaHref,
  areaOf,
  callout,
  caseHref,
  casesIn,
  caseTag,
  type CoverageProps,
  covRow,
  factBlock,
  findIn,
  group,
  heading,
  list,
  text,
} from './coverage-parts.js'

const shelves: readonly (readonly [RuleOrigin, string, LucideName])[] = [
  ['document', 'Documentos', 'file-text'],
  ['contract', 'Contrato da API', 'braces'],
  ['knowledge', 'Regras aprovadas da Biblioteca', 'badge-check'],
  ['person', 'Confirmadas neste mapa', 'check'],
  ['ticket', 'Chamados', 'inbox'],
  ['code', 'Código', 'code-xml'],
]
const shown = 80

const ruleHref = (rule: Rule) => href('coverage-rule', { id: rule.id })
const placeText = (rule: Rule) =>
  [rule.title, rule.section, rule.line && `linha ${rule.line}`].filter(Boolean).join(' · ')

function results({ map }: CoverageProps, words: string) {
  const wanted = fold(words)
  const found = map.rules.filter((rule) =>
    fold(`${rule.text} ${rule.title} ${rule.section}`).includes(wanted),
  )
  if (!found.length)
    return callout({
      icon: 'search',
      html: '<b role="status">Nenhum resultado para esta busca.</b>',
      actionHtml: v2Link({
        ...{ href: href('coverage-library'), label: 'Limpar busca', kind: 'link' },
      }),
    })
  return shelves
    .map(([origin, title, icon]) => {
      const own = found.filter((rule) => rule.origin === origin)
      if (!own.length) return ''
      const rows = own
        .slice(0, shown)
        .map((rule) =>
          covRow({ href: ruleHref(rule), icon, title: rule.text, detail: placeText(rule) }),
        )
      const rest =
        own.length > shown
          ? `<p class="v2-fine">Mostrando ${shown}. Use a busca para ver as outras.</p>`
          : ''
      return group(title, list(rows) + rest, own.length)
    })
    .join('')
}

/** Biblioteca do mapa. */
export function coverageLibrary(props: CoverageProps) {
  const words = (props.params.get('q') ?? '').slice(0, 100)
  const search = `<form class="v2-cov-tools" method="get" action="./" role="search" ${findIn('v2-cov-results', props)}><input type="hidden" name="view" value="coverage-library"><label class="v2-cov-query">${lucide('search', 18)}<input type="search" name="q" maxlength="100" value="${esc(words)}" aria-label="Buscar nas regras do mapa" placeholder="Buscar regra ou documento"></label><noscript><button class="v2-btn v2-outline" type="submit">Buscar</button></noscript></form>`
  const full = v2Link({
    ...{ href: href('knowledge'), label: 'Biblioteca do produto', icon: 'library-big' },
  })
  const subtitle = `${plural(props.map.rules.length, 'regra em uso', 'regras em uso')} · Versão ${props.map.version}`
  return `<div class="v2-cov v2-cov-reader">${backLink(href('coverage'), 'Mapa de cobertura')}${heading('Biblioteca do mapa', subtitle, full)}${search}<div id="v2-cov-results">${results(props, words)}</div></div>`
}

/** The lines around the rule in the current file, when the sentence is still there. */
function passage({ coverage }: CoverageProps, rule: Rule) {
  const file = coverage.material?.files.find((item) => item.key === rule.file)
  if (!file || rule.origin !== 'document' || !rule.line) return ''
  const lines = file.content.split(/\r?\n/)
  const first = Math.max(0, rule.line - 5)
  const around = lines.slice(first, rule.line + 5)
  if (!fold(plain(around.join('\n'))).includes(fold(rule.text)))
    return callout({
      ...{ icon: 'git-compare', warn: true },
      html: '<b>O arquivo mudou depois desta leitura.</b> O texto acima é o que o mapa leu.',
    })
  const rows = around
    .map((line, index) => {
      const number = first + index + 1
      const now = number === rule.line ? ' class="v2-cov-now"' : ''
      return `<span${now}><i>${number}</i>${esc(line) || ' '}</span>`
    })
    .join('')
  return factBlock(
    'file-text',
    'Trecho do arquivo',
    `<pre class="v2-cov-source" tabindex="0">${rows}</pre>`,
  )
}

/** Fonte: one rule, where it is written and the cases that use it. */
export function coverageRule(props: CoverageProps) {
  const { map, id } = props
  const rule = map.rules.find((item) => item.id === id)
  if (!rule) return missingItem()
  const cases = map.cases.filter((item) => item.rule === rule.id)
  const rows = cases.map((item) =>
    covRow({
      ...{ href: caseHref(item.id), title: item.title, detail: areaOf(props, item)?.name ?? '' },
      asideHtml: caseTag(props, item),
    }),
  )
  const kind = shelves.find(([origin]) => origin === rule.origin)?.[1] ?? 'Fonte'
  const words = factBlock('book-marked', kind, text(rule.text))
  return `<div class="v2-cov v2-cov-reader">${backLink(href('coverage-library'), 'Biblioteca do mapa')}${heading(rule.title, placeText(rule))}<div class="v2-cov-list">${words}${passage(props, rule)}</div>${rows.length ? group('Casos que usam esta regra', list(rows), rows.length) : ''}</div>`
}

/** Contrato da API: the fields and limits read for one operation. */
export function coverageContract(props: CoverageProps) {
  const { map, id } = props
  const area = map.areas.find((item) => item.id === id && item.layer === 'backend')
  if (!area) return missingItem()
  const ids = new Set(casesIn(map, area).map((item) => item.rule))
  const rules = map.rules.filter((rule) => ids.has(rule.id) && rule.origin === 'contract')
  const rows = rules.map((rule) =>
    covRow({ href: ruleHref(rule), icon: 'braces', title: rule.text, detail: placeText(rule) }),
  )
  const body = rows.length
    ? group('Regras lidas do contrato', list(rows), rows.length)
    : callout({
        icon: 'file-question',
        html: '<b>O contrato não define regra para esta operação.</b><p>Sem limite, obrigatoriedade ou resposta declarada, o AXIOM não deriva casos.</p>',
      })
  const file = area.file.split(':').slice(1).join(':')
  return `<div class="v2-cov v2-cov-reader">${backLink(areaHref(area.id), area.name)}${heading('Contrato da API', area.detail)}<div class="v2-cov-file">${lucide('file-code', 18)}<span><b>${esc(file)}</b><small>Arquivo do contrato no repositório do produto</small></span></div>${body}</div>`
}
