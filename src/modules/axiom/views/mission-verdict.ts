/** Parecer of one investigation: what was proved, how to reproduce it and what stays out. */
import {
  banner,
  contextHeader,
  entry,
  esc,
  facts,
  href,
  linkButton,
  notice,
  panel,
  rowArrow,
  textLink,
  tile,
} from '../design/components.js'
import type { IconName } from '../design/icons.js'
import type { Tone } from '../design/status.js'
import { plural } from '../format.js'
import type { AttemptView, CaseView, MissionReads, Outcome } from '../missions/model.js'
import { reasonNotice } from './mission-frame.js'
import { reviewText } from './mission-run.js'
import {
  baseName,
  canRaise,
  duration,
  isOpen,
  type MissionProps,
  ticketLink,
  unavailable,
} from './mission-shared.js'

const results: Record<Outcome, { tone: Tone; title: string; icon: IconName }> = {
  passed: { tone: 'pass', title: 'Aprovado', icon: 'check' },
  failed: { tone: 'fail', title: 'Reprovado', icon: 'x' },
  unknown: { tone: 'warn', title: 'Inconclusivo', icon: 'ask' },
}

function headline(attempt: AttemptView) {
  const failed = attempt.cases.find((item) => item.status === 'failed')
  if (failed) return failed.spec.title
  return attempt.outcome === 'passed' ? 'Cenários aprovados' : 'Sem conclusão'
}

function counted(attempt: AttemptView) {
  const { passed, failed, unknown, total } = attempt.counts
  const parts = [
    plural(passed, 'cenário passou', 'cenários passaram'),
    plural(failed, 'falhou', 'falharam'),
    plural(unknown, 'inconclusivo', 'inconclusivos'),
  ]
  return `${parts.join(' · ')}, de ${total}.`
}

/** Failed executions of a scenario by the executor. Two or more make a reproduction. */
const failures = (item: CaseView) =>
  item.results.filter((result) => result.role === 'executor' && result.status === 'failed')

function reproduction(attempt: AttemptView) {
  const failed = attempt.cases.filter((item) => item.status === 'failed')
  if (!failed.length) return 'Sem falha'
  return failed.every((item) => failures(item).length > 1)
    ? 'Reproduzido pelo executor'
    : 'Não reproduzido'
}

const caseTile = (status: CaseView['status']) => {
  if (status === 'passed') return tile('check', 'pass')
  if (status === 'failed') return tile('x', 'fail')
  return tile('ask', 'warn')
}

function proved(attempt: AttemptView) {
  const items = attempt.cases.map((item) =>
    entry({
      title: `${item.spec.id} · ${item.spec.title}`,
      detail: item.results.at(-1)?.evidence.observed ?? (item.note || 'Não executado'),
      href: href('mission', { id: attempt.id, tab: 'evidence', case: item.spec.id }),
      leadHtml: caseTile(item.status),
      asideHtml: rowArrow(),
    }),
  )
  return panel('O que foi comprovado', items.join('') || '<p>Nenhum cenário foi executado.</p>')
}

function steps(item: CaseView) {
  const [first] = failures(item)
  if (!first) return ''
  const { evidence } = first
  const list = evidence.timeline
    .map((step) => `<li>${esc(step.source)}: ${esc(step.text)}</li>`)
    .join('')
  const caution = evidence.caution ? notice('warn', evidence.caution) : ''
  return `<div class="stack"><h3>${esc(item.spec.id)} · ${esc(item.spec.title)}</h3><p>${esc(evidence.subject)}. Esperado: ${esc(evidence.expected)}. Observado: ${esc(evidence.observed)}.</p>${caution}<ol>${list}</ol><small>${plural(failures(item).length, 'execução falhou', 'execuções falharam')}.</small></div>`
}

function reproduce(attempt: AttemptView) {
  const blocks = attempt.cases.map(steps).join('')
  return blocks ? panel('Como reproduzir', blocks) : ''
}

function limits(attempt: AttemptView) {
  const list = attempt.limits.map((item) => `<li>${esc(item)}</li>`).join('')
  return panel('Limites do parecer', list ? `<ul>${list}</ul>` : '<p>Nenhum limite registrado.</p>')
}

const primary = (view: string, id: string, label: string) =>
  linkButton({ href: href(view, { id }), label, kind: 'primary' })

function nextAction(desk: MissionReads, attempt: AttemptView) {
  if (attempt.kind === 'retest' && desk.publication(attempt.id, 'report'))
    return primary('mission-report', attempt.id, 'Revisar reabertura')
  if (attempt.kind === 'retest')
    return desk.publication(attempt.id, 'note')
      ? primary('mission-note', attempt.id, 'Revisar RN')
      : primary('mission-retest', attempt.id, 'Ver reteste')
  return desk.publication(attempt.id, 'report')
    ? primary('mission-report', attempt.id, 'Revisar relato')
    : ''
}

function publicationNote(desk: MissionReads, attempt: AttemptView) {
  if (attempt.kind === 'retest')
    return `<div>${textLink({ href: href('mission-retest', { id: attempt.id }), label: 'Comparar com a tentativa original', icon: 'arrow' })}</div>`
  if (!desk.publication(attempt.id, 'report'))
    return notice('idle', 'As evidências não sustentam uma publicação.', { lead: 'Sem relato.' })
  return notice('idle', 'Nada é enviado sem a sua aprovação. A RN exige outra aprovação.', {
    lead: 'Envio ao Zoho simulado.',
  })
}

const reviewLink = (desk: MissionReads, attempt: AttemptView) =>
  canRaise(desk, attempt)
    ? textLink({
        href: href('mission-raise', { id: attempt.id }),
        label: 'Avaliar revisão',
        icon: 'arrow',
      })
    : ''

function summaryPanel(desk: MissionReads, attempt: AttemptView) {
  return panel(
    'Como foi conferido',
    facts([
      { name: 'Confirmação', value: reproduction(attempt) },
      { name: 'Revisão', value: reviewText(attempt) },
      { name: 'Tempo ativo', value: duration(attempt.usedMs) },
      { name: 'Ambiente', value: baseName(attempt.base) },
    ]),
    reviewLink(desk, attempt),
  )
}

/** Parecer: one result, the proof behind it and the next action. */
export function missionVerdict({ desk, id }: MissionProps) {
  const attempt = desk.attempt(id)
  if (!attempt) return unavailable('Parecer indisponível', 'reports', 'Pareceres')
  const header = (title: string, actionsHtml = '') =>
    contextHeader({
      title,
      partsHtml: [
        ticketLink(attempt),
        esc(attempt.version),
        `Tentativa ${attempt.number}${isOpen(attempt) ? '' : ' encerrada'}`,
      ],
      actionsHtml,
    })
  if (isOpen(attempt))
    return (
      header('Parecer ainda não disponível') +
      `<div>${textLink({ href: href('mission', { id }), label: 'Acompanhar investigação', icon: 'arrow' })}</div>`
    )
  const result = results[attempt.outcome ?? 'unknown']
  return (
    header(headline(attempt), nextAction(desk, attempt)) +
    banner(result.tone, result.title, counted(attempt), { icon: result.icon }) +
    reasonNotice(attempt) +
    summaryPanel(desk, attempt) +
    proved(attempt) +
    reproduce(attempt) +
    limits(attempt) +
    publicationNote(desk, attempt)
  )
}
