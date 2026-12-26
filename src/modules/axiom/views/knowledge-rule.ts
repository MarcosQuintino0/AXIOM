/** One rule: what is expected, what was seen and how agents may use it. */
import {
  empty,
  esc,
  facts,
  href,
  icon,
  type IconName,
  pageHeader,
  panel,
  split,
  statement,
  textLink,
} from '../design/components.js'
import { readProductKnowledge } from '../knowledge-link.js'
import type { KnowledgeModel, Rule, Statement } from '../knowledge-rules.js'
import { reviewDate, sampleNotice, staleMark, stateMark, unreadBase } from './knowledge-parts.js'
import type { Props } from './props.js'

const back = () => textLink({ href: href('knowledge'), label: 'Todas as regras', icon: 'back' })

function approvedReading(rule: Rule) {
  return rule.matched
    ? statement(
        'pass',
        'check',
        'O resultado corresponde à regra',
        `A evidência vale para a versão ${rule.version}.`,
      )
    : statement(
        'pass',
        'check',
        'Regra aprovada',
        `Vale como resultado esperado na versão ${rule.version}.`,
      )
}

function disputedReading(rule: Rule) {
  return rule.approved
    ? statement(
        'warn',
        'warn',
        'Uso suspenso até revisão',
        'Há uma divergência. Os agentes não podem usar a aprovação anterior como resultado esperado.',
      )
    : statement(
        'warn',
        'warn',
        'A regra foi contestada',
        'Ela não serve de resultado esperado até uma nova revisão.',
      )
}

function pendingReading(rule: Rule) {
  if (rule.blocked)
    return statement(
      'warn',
      'warn',
      'A autoridade desta regra está incompleta',
      'Há uma contestação em aberto. Ela não serve de resultado esperado.',
    )
  const text = rule.hypothesis?.fromAi
    ? 'A regra foi sugerida pela IA e ainda precisa de uma fonte aprovada.'
    : 'Ainda não há uma revisão aprovada em vigor. Não use como resultado esperado.'
  return statement('run', 'ask', 'Falta confirmar a exigência', text)
}

const readings = {
  approved: approvedReading,
  divergence: disputedReading,
  hypothesis: pendingReading,
}

const origin = (symbol: IconName, text: string) =>
  `<p class="core-origin">${icon(symbol, 15)}<span>${esc(text)}</span></p>`

const block = (title: string, bodyHtml: string) =>
  `<div class="core-block"><h3>${esc(title)}</h3>${bodyHtml}</div>`

const cited = (title: string, found: Statement) =>
  block(title, `<p>${esc(found.text)}</p>${origin('doc', found.origin)}`)

function expected({ approved, hypothesis, state }: Rule) {
  if (approved)
    return cited(state === 'divergence' ? 'Aprovação anterior' : 'Regra aprovada', approved)
  if (!hypothesis) return ''
  const pending = hypothesis.fromAi ? 'Hipótese da IA' : 'Hipótese'
  return cited(state === 'divergence' ? 'Regra contestada' : pending, hypothesis)
}

function observed({ observed: seen, state }: Rule) {
  const tone = state === 'divergence' ? ' class="core-observed"' : ''
  const body = seen
    .map((item) => {
      const age = item.stale ? ' · desatualizada' : ''
      return `<p${tone}>${esc(item.text)}</p>${origin('term', item.origin + age)}`
    })
    .join('')
  return block('Comportamento observado', body || '<p>Sem observação registrada</p>')
}

function contests({ contests: reasons }: Rule) {
  if (!reasons.length) return ''
  return block('Motivo da contestação', reasons.map((text) => `<p>${esc(text)}</p>`).join(''))
}

function evidence(rule: Rule) {
  const sources = textLink({
    href: href('knowledge', { tab: 'sources' }),
    label: 'Consultar fontes',
    icon: 'arrow',
  })
  return panel(
    'Regra e evidências',
    `<div>${expected(rule)}${observed(rule)}${contests(rule)}</div><div>${sources}</div>`,
    `<span class="core-state">${stateMark(rule.state)}${staleMark(rule.stale)}</span>`,
  )
}

function related({ repository }: Rule) {
  if (!repository) return ''
  const link = textLink({
    href: href('permissions', { name: repository }),
    label: repository,
    icon: 'arrow',
  })
  return `<div class="core-related"><small>Repositório relacionado</small>${link}</div>`
}

/** With values in conflict, agents ask for a review instead of applying the rule. */
function reference({ approved, state }: Rule) {
  if (!approved) return 'Não autorizada'
  return state === 'divergence' ? 'Suspensa por divergência' : 'Regra aprovada'
}

function usage(rule: Rule, model: KnowledgeModel) {
  const names = rule.sources.map((id) => model.sources.find((item) => item.id === id)?.name ?? id)
  const pairs = facts([
    { name: 'Referência', value: reference(rule) },
    { name: 'Revisão', value: rule.reviewed ? reviewDate(rule.reviewed) : 'Sem revisão' },
    { name: 'Fontes', value: new Intl.ListFormat('pt-BR').format(names) },
  ])
  return panel('Uso pelos agentes', pairs + related(rule))
}

function missing() {
  return (
    pageHeader({ title: 'Regra não encontrada', actionsHtml: back() }) +
    panel(
      'Nada para mostrar',
      empty({
        title: 'Essa regra não está na base deste produto.',
        text: 'Escolha uma regra na lista.',
        icon: 'search',
      }),
    )
  )
}

function detail(rule: Rule, model: KnowledgeModel) {
  const subtitle = [rule.id, rule.area, `Versão ${rule.version}`].filter(Boolean).join(' · ')
  return (
    pageHeader({ title: rule.title, subtitle, actionsHtml: back() }) +
    sampleNotice(model) +
    readings[rule.state](rule) +
    split(evidence(rule), usage(rule, model))
  )
}

/** Detail of one rule. The identifier only looks up what was already read. */
export function rule(props: Props) {
  const reading = readProductKnowledge(props.space, props.center?.registry.list())
  if (reading.state !== 'ready')
    return pageHeader({ title: 'Regra', actionsHtml: back() }) + unreadBase(reading.state)
  const found = reading.model.rules.find((item) => item.id === props.id)
  return found ? detail(found, reading.model) : missing()
}
