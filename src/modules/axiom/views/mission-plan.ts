/** Impact, test plan and technical activity tabs. */
import {
  badge,
  empty,
  entry,
  esc,
  facts,
  href,
  linkButton,
  notice,
  panel,
  rowArrow,
  split,
  stack,
  table,
  textLink,
  tile,
} from '../design/components.js'
import { plural } from '../format.js'
import type { AttemptView, CaseSpec, Impact, ImpactItem, Plan } from '../missions/model.js'
import { frame } from './mission-frame.js'
import { isOpen, type MissionProps } from './mission-shared.js'
import { eventTable } from './mission-step.js'
import { mark } from './setup-parts.js'

const reachNames = { direct: 'Direto', indirect: 'Indireto', outside: 'Fora do plano' } as const
/** Priority of a scenario or of the impact, in words. */
export const priorityNames = { critical: 'Crítica', high: 'Alta', normal: 'Normal' } as const

const tabLink = (attempt: AttemptView, tab: string, label: string) =>
  linkButton({
    href: href('mission', { id: attempt.id, tab }),
    label,
    kind: isOpen(attempt) ? 'secondary' : 'quiet',
  })

const impactEntry = (item: ImpactItem) =>
  entry({
    title: `${item.from} / ${item.to}`,
    detail: item.reason,
    leadHtml: tile(
      item.reach === 'outside' ? 'ask' : 'branch',
      item.reach === 'outside' ? 'warn' : 'run',
    ),
    asideHtml: `<small>${reachNames[item.reach]}</small>`,
  })

function score(impact: Impact) {
  return panel(
    'Prioridade de teste',
    stack(
      `<h3>${impact.score} de 10</h3>`,
      facts(impact.factors.map((item) => ({ name: item.label, value: `+${item.points}` }))),
      '<small>A escala ordena os testes. Ela não estima a probabilidade de defeito.</small>',
    ),
    impact.priority === 'high' ? mark('warn', 'warn', 'Alta') : mark('idle', 'dash', 'Normal'),
  )
}

function reviewOffer(attempt: AttemptView) {
  if (!isOpen(attempt) || attempt.team.roles.some((role) => role.kind === 'reviewer')) return ''
  return notice('run', 'A análise de risco não aumenta o esforço sozinha.', {
    lead: 'O perfil continua o mesmo.',
    icon: 'clock',
    actionHtml: textLink({
      href: href('mission-raise', { id: attempt.id }),
      label: 'Avaliar revisão',
      icon: 'arrow',
    }),
  })
}

/** Impacto: where the risk comes from and in which order to test. */
export function impactTab(props: MissionProps, attempt: AttemptView) {
  const { impact } = attempt
  const head = frame(
    props,
    attempt,
    'Impacto da alteração',
    tabLink(attempt, 'plan', 'Abrir plano'),
  )
  if (!impact) return head + empty({ title: 'Impacto ainda não calculado', icon: 'clock' })
  const sources = textLink({
    href: href('knowledge', { ticket: attempt.ticketNumber }),
    label: 'Consultar fontes',
    icon: 'arrow',
  })
  return (
    head +
    split(
      panel('De onde vem o risco', impact.items.map(impactEntry).join(''), sources),
      score(impact),
    ) +
    reviewOffer(attempt)
  )
}

function caseCells(attempt: AttemptView, spec: CaseSpec) {
  const view = attempt.cases.find((item) => item.spec.id === spec.id)
  const address = href('mission', { id: attempt.id, tab: 'evidence', case: spec.id })
  return [
    `<a href="${esc(address)}">${esc(spec.id)} ${esc(spec.title)}</a>`,
    esc(spec.origin),
    priorityNames[spec.priority],
    badge('case', view?.status ?? 'pending'),
    rowArrow(),
  ]
}

function caseTable(attempt: AttemptView, plan: Plan) {
  const columns = [
    { label: 'Cenário' },
    { label: 'Origem', optional: true },
    { label: 'Prioridade', optional: true },
    { label: 'Situação' },
    { label: 'Abrir', quiet: true },
  ]
  const rowsHtml = plan.cases.map((spec) => caseCells(attempt, spec))
  return `<section class="panel">${table({ label: 'Cenários do plano', columns, rowsHtml })}</section>`
}

function leftOut(attempt: AttemptView) {
  if (!attempt.limits.length) return ''
  return panel(
    'O que ficou de fora',
    `<ul>${attempt.limits.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`,
  )
}

function changes(attempt: AttemptView, first: Plan, last: Plan) {
  const before = new Set(first.cases.map((item) => item.id))
  const after = new Set(last.cases.map((item) => item.id))
  const added = last.cases.filter((item) => !before.has(item.id))
  const removed = first.cases.filter((item) => !after.has(item.id))
  const kept = first.cases.filter((item) => after.has(item.id))
  const list = (cases: CaseSpec[]) => cases.map((item) => `${item.id} ${item.title}`).join(', ')
  return panel(
    `${plural(added.length, 'inclusão', 'inclusões')}, ${plural(removed.length, 'remoção', 'remoções')}`,
    entry({
      title: `Plano ${first.version} · ${plural(kept.length, 'cenário preservado', 'cenários preservados')}`,
      detail: list(kept),
      leadHtml: tile('list', 'idle'),
    }) +
      entry({ title: 'Motivo da mudança', detail: last.reason, leadHtml: tile('branch', 'run') }) +
      entry({
        title: `Plano ${last.version} · incluídos`,
        detail: list(added) || 'Nenhum',
        href: href('mission', { id: attempt.id, tab: 'plan' }),
        leadHtml: tile('play', 'pass'),
      }),
  )
}

/** Plano de testes: the current scenarios, or what changed from the first plan. */
export function planTab(props: MissionProps, attempt: AttemptView) {
  const [first] = attempt.plans
  const last = attempt.plans.at(-1)
  if (!first || !last)
    return (
      frame(props, attempt, 'Plano de testes') +
      empty({ title: 'Plano ainda não montado', icon: 'clock' })
    )
  const several = attempt.plans.length > 1
  if (several && props.params.get('compare') === '1')
    return (
      frame(props, attempt, 'O que mudou no plano', tabLink(attempt, 'plan', 'Abrir plano atual')) +
      changes(attempt, first, last)
    )
  const compare = several
    ? linkButton({
        href: href('mission', { id: attempt.id, tab: 'plan', compare: 1 }),
        label: 'Comparar versões',
      })
    : ''
  return (
    frame(props, attempt, 'Plano de testes', compare) +
    `<p>Plano ${last.version} · ${esc(last.reason)}</p>` +
    caseTable(attempt, last) +
    leftOut(attempt)
  )
}

/** Atividade técnica: every recorded event, without secrets. */
export function logTab(props: MissionProps, attempt: AttemptView) {
  return (
    frame(props, attempt, 'Atividade técnica') +
    panel(
      'Registros',
      eventTable(attempt.events, 'Atividade técnica'),
      mark('idle', 'lock', 'Somente leitura'),
    ) +
    notice('idle', 'Credenciais e dados pessoais ficam fora do registro.', {
      lead: 'Ações e resultados autorizados.',
    })
  )
}
