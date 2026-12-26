/** Knowledge Core: the rules of the product and where each one comes from. */
import {
  empty,
  esc,
  href,
  icon,
  notice,
  pageHeader,
  panel,
  searchForm,
  tabs,
  textLink,
} from '../design/components.js'
import { plural } from '../format.js'
import { readProductKnowledge } from '../knowledge-link.js'
import type { KnowledgeModel } from '../knowledge-rules.js'
import { ruleTable, sourceTable } from './knowledge-lists.js'
import { reviewDate, sampleNotice, unreadBase } from './knowledge-parts.js'
import type { Props } from './props.js'

/** What the address chooses. It only filters what was already read. */
interface Choice {
  tab: 'rules' | 'sources'
  q: string
  source: string
}

function choiceOf({ params }: Props): Choice {
  const source = params.get('source') ?? ''
  return {
    tab: !source && params.get('tab') === 'sources' ? 'sources' : 'rules',
    q: (params.get('q') ?? '').slice(0, 100),
    source,
  }
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()

const matching = <T>(items: T[], q: string, words: (item: T) => (string | undefined)[]) =>
  items.filter((item) => fold(words(item).join('\n')).includes(fold(q.trim())))

/** Query that keeps the person on the same list. */
function address({ tab, source }: Choice) {
  const query: Record<string, string> = {}
  if (tab === 'sources') query.tab = tab
  if (source) query.source = source
  return query
}

function bar(choice: Choice, model: KnowledgeModel) {
  const rules = choice.tab === 'rules'
  const items = [
    { label: 'Regras', count: model.rules.length, href: href('knowledge'), current: rules },
    {
      label: 'Fontes',
      count: model.sources.length,
      href: href('knowledge', { tab: 'sources' }),
      current: !rules,
    },
  ]
  const search = searchForm({
    label: rules ? 'Buscar regra ou área' : 'Buscar fonte',
    placeholder: rules ? 'Buscar regra ou área' : 'Buscar fonte',
    value: choice.q,
    keep: { view: 'knowledge', ...address(choice) },
  })
  return `<div class="tabs-bar">${tabs('Conteúdo da base', items)}${search}</div>`
}

function sourceFilter({ source }: Choice, model: KnowledgeModel) {
  if (!source) return ''
  const found = model.sources.find((item) => item.id === source)
  const text = found
    ? `Mostrando as regras da fonte ${found.name}.`
    : 'Essa fonte não faz parte desta base.'
  const actionHtml = textLink({ href: href('knowledge'), label: 'Limpar filtro' })
  return notice('idle', text, { icon: 'doc', actionHtml })
}

/** The matching items, their count after a search and a way out when nothing is left. */
function results(choice: Choice, count: number, tableHtml: () => string) {
  const found = choice.q
    ? `<p role="status">${esc(plural(count, 'resultado', 'resultados'))}</p>`
    : ''
  if (count) return found + tableHtml()
  const actionHtml = choice.q
    ? textLink({ href: href('knowledge', address(choice)), label: 'Limpar busca' })
    : ''
  const title = choice.q ? 'Nenhum resultado.' : 'Nenhum item nesta lista.'
  return found + panel('Resultados', empty({ title, icon: 'search', actionHtml }))
}

function ruleList(choice: Choice, model: KnowledgeModel) {
  const { source } = choice
  const scoped = source ? model.rules.filter((rule) => rule.sources.includes(source)) : model.rules
  const rules = matching(scoped, choice.q, (rule) => [
    rule.id,
    rule.title,
    rule.area,
    rule.approved?.text,
    rule.hypothesis?.text,
  ])
  const withArea = model.rules.some((rule) => rule.area)
  return results(choice, rules.length, () => ruleTable(rules, withArea))
}

function sourceList(choice: Choice, model: KnowledgeModel) {
  const sources = matching(model.sources, choice.q, (item) => [item.name, item.kind, item.detail])
  return results(choice, sources.length, () => sourceTable(sources, model))
}

const note = (symbol: 'shield' | 'clock', text: string) =>
  `<p class="core-note">${icon(symbol)}<span>${esc(text)}</span></p>`

function footer(choice: Choice, model: KnowledgeModel) {
  const base = `Base na revisão ${model.revision}, versão ${model.version}, consultada com a data ${reviewDate(model.asOf)}.`
  const lead =
    choice.tab === 'rules'
      ? note('shield', 'Os agentes usam apenas regras aprovadas como resultado esperado.')
      : ''
  const extra = choice.tab === 'sources' ? ' Uma regra pode ter mais de uma fonte.' : ''
  return lead + note('clock', base + extra)
}

function catalog(props: Props, model: KnowledgeModel) {
  if (!model.revision)
    return panel(
      'Sem revisão para esta versão e data',
      empty({
        title: 'Nenhuma revisão disponível para o escopo selecionado.',
        text: `Confira a versão ${model.version} e a data ${reviewDate(model.asOf)} na configuração da base.`,
        icon: 'layers',
      }),
    )
  const choice = choiceOf(props)
  const list = choice.tab === 'rules' ? ruleList(choice, model) : sourceList(choice, model)
  return (
    sampleNotice(model) +
    bar(choice, model) +
    sourceFilter(choice, model) +
    list +
    footer(choice, model)
  )
}

/** Knowledge Core. */
export function knowledge(props: Props) {
  const reading = readProductKnowledge(props.space, props.center?.registry.list())
  const header = pageHeader({
    title: 'Knowledge Core',
    subtitle: `Encontre as regras de ${props.space.profile.product} e confira de onde vem cada informação.`,
  })
  if (reading.state !== 'ready') return header + unreadBase(reading.state)
  return header + catalog(props, reading.model)
}
