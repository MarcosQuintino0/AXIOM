/** Full pages of the library: a source or document, and a rule of the fictional product. */
import {
  backLink,
  blank,
  blockTitle,
  esc,
  href,
  mark,
  pageTitle,
  sheet,
  sheetEntry,
  trail,
  v2Link,
} from '../design/components.js'
import { readProductKnowledge } from '../knowledge-link.js'
import type { KnowledgeModel, Source } from '../knowledge-rules.js'
import { sampleNotice, unreadBase } from './knowledge-parts.js'
import { type DeskEntry, deskItems, deskRules, ruleMarks } from './library-items.js'
import type { MissionProps } from './mission-shared.js'
import type { Props } from './props.js'

const back = () => trail(backLink(href('knowledge'), 'Biblioteca'))
const reader = (html: string) => `<div class="v2-reader">${back()}${html}</div>`

const missing = () =>
  reader(
    pageTitle({ title: 'Página não encontrada' }) +
      blank({
        icon: 'file-question',
        title: 'Esse item não está na biblioteca deste produto.',
        actionHtml: v2Link({ href: href('knowledge'), label: 'Abrir Biblioteca' }),
      }),
  )

const related = (title: string, rowsHtml: string[]) =>
  rowsHtml.length
    ? `<section class="v2-related">${blockTitle('link', title)}${sheet(rowsHtml)}</section>`
    : ''

function sourcePage(source: Source, model: KnowledgeModel) {
  const rules = model.rules
    .filter((rule) => rule.sources.includes(source.id))
    .map((rule) =>
      sheetEntry({
        href: href('rule', { id: rule.id }),
        title: rule.title,
        detail: [rule.id, rule.area].filter(Boolean).join(' · '),
        icon: 'scroll-text',
        asideHtml: ruleMarks[rule.state](),
      }),
    )
  const reading = source.read
    ? mark('pass', 'circle-check', source.reading)
    : mark('warn', 'triangle-alert', source.reading)
  const none = '<p>Nenhuma regra desta base usa esta fonte.</p>'
  return reader(
    pageTitle({
      title: source.name,
      subtitle: [source.kind, source.detail].filter(Boolean).join(' · '),
      actionsHtml: reading,
    }) +
      sampleNotice(model) +
      (related('Regras que usam esta fonte', rules) || none),
  )
}

/** One source of the knowledge base. The identifier only looks up what was already read. */
export function documentPage(props: Props) {
  const reading = readProductKnowledge(props.space, props.center?.registry.list())
  if (reading.state !== 'ready')
    return reader(pageTitle({ title: 'Documento' }) + unreadBase(reading.state))
  const found = reading.model.sources.find((source) => source.id === props.id)
  return found ? sourcePage(found, reading.model) : missing()
}

const ruleEntry = ({ rule }: DeskEntry) =>
  sheetEntry({
    href: href('rule', { id: rule.id }),
    title: rule.title,
    detail: `${rule.id} · ${rule.text}`,
    icon: 'scroll-text',
    asideHtml: ruleMarks[rule.state](),
  })

/** A document or commit of the synthetic catalog. */
export function deskDocument({ desk, id }: MissionProps) {
  const found = deskItems(desk).find(
    (item) => item.id === id && (item.shelf === 'documents' || item.shelf === 'code'),
  )
  if (!found) return missing()
  if (found.shelf === 'code')
    return reader(
      pageTitle({ title: found.title, subtitle: found.detail }) +
        `<article class="v2-surface v2-reading"><p>${esc(found.text)}</p><p class="v2-origin">Do manifesto fictício da versão. Não é um commit de um repositório real.</p></article>`,
    )
  const rules = deskRules(desk).filter(({ rule }) => rule.source === id)
  const body = rules
    .map(({ rule }) => `<h2>${esc(rule.id)} · ${esc(rule.title)}</h2><p>${esc(rule.text)}</p>`)
    .join('')
  return reader(
    pageTitle({ title: found.title, subtitle: 'Documento fictício do Mercado Demo' }) +
      `<article class="v2-surface v2-reading">${body}</article>` +
      related('Regras deste documento', rules.map(ruleEntry)),
  )
}

const ruleUse = {
  approved: 'Vale como resultado esperado nos testes.',
  divergent: 'As fontes discordam. Ela não vira resultado esperado até uma pessoa decidir.',
}

/** One rule of the fictional product: its text, where it comes from and what uses it. */
export function deskRule({ desk, id }: MissionProps) {
  const entry = deskRules(desk).find((item) => item.rule.id === id)
  if (!entry) return missing()
  const { rule, tickets } = entry
  const arrivals = desk.tickets()
  const linked = tickets.flatMap((spec) => {
    const received = arrivals.find((ticket) => ticket.spec.number === spec.number)
    if (!received) return []
    return sheetEntry({
      href: href('ticket', { id: received.id }),
      title: spec.title,
      detail: `Chamado #${spec.number} · ${spec.area}`,
      icon: 'message-square-text',
    })
  })
  return reader(
    pageTitle({
      title: rule.title,
      subtitle: `${rule.id} · ${[...new Set(tickets.map((ticket) => ticket.area))].join(', ')}`,
      actionsHtml: ruleMarks[rule.state](),
    }) +
      `<article class="v2-surface v2-reading"><p>${esc(rule.text)}</p><p class="v2-origin">Fonte: ${esc(rule.source)}</p><div class="v2-rulebox">${esc(ruleUse[rule.state])}</div></article>` +
      related('Chamados que usam esta regra', linked) +
      `<div class="v2-actions">${v2Link({ href: href('document', { id: rule.source }), label: 'Abrir documento de origem', icon: 'file-text' })}</div>`,
  )
}
