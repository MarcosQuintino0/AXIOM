/** One scenario: how it was tested, what was expected, what was obtained and every execution. */
import {
  backLink,
  badge,
  blank,
  code,
  crumbLink,
  esc,
  href,
  notice,
  pageTitle,
  table,
  trail,
} from '../design/components.js'
import { block, line, part, records } from '../design/v2-detail.js'
import type { AttemptView, CaseResult, CaseView } from '../missions/model.js'
import { caseMark, comparison, decisive, originLines } from './mission-plan.js'
import { programText } from './mission-program.js'
import { clock, isOpen, isReal, missionHref } from './mission-shared.js'

const everyCase = (attempt: AttemptView) => [...attempt.cases, ...(attempt.reviewCases ?? [])]

/** The asked scenario, otherwise the one that needs attention first. */
function chosen(attempt: AttemptView, asked: string | null) {
  const cases = everyCase(attempt)
  return (
    cases.find((item) => item.spec.id === asked) ??
    cases.find((item) => item.status === 'failed') ??
    cases.find((item) => item.results.length) ??
    cases[0]
  )
}

const list = (items: string[], tag: 'ol' | 'ul') =>
  `<${tag}>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</${tag}>`

function design({ spec }: CaseView) {
  const program = spec.program && programText(spec.program)
  const origin = originLines(spec)
    .map(({ text }) => `<p class="v2-literal">${esc(text)}</p>`)
    .join('')
  const steps = program
    ? `<h3>Passos</h3>${list(program.steps, 'ol')}<h3>Verificações</h3>${list(program.checks, 'ul')}`
    : ''
  return block(
    { id: 'design', icon: 'list-checks', title: 'Como foi pensado' },
    origin,
    `<p class="v2-quiet">Regra ${esc(spec.rule)}</p>`,
    steps,
  )
}

function executions(results: CaseResult[], real: boolean) {
  const columns = [
    { label: 'Agente' },
    { label: 'Rodada' },
    { label: 'Resultado' },
    { label: 'Obtido', optional: true },
    { label: 'Registro', optional: true },
  ]
  const rowsHtml = results.map((result) => [
    `${esc(result.agent)}${real ? '' : ' simulado'}`,
    String(result.round),
    badge('case', result.status),
    `${esc(result.evidence.subject)}: ${esc(result.evidence.observed)}`,
    `${code(result.digest.slice(0, 12))} <small>${esc(clock(result.time))}</small>`,
  ])
  return block(
    { id: 'executions', icon: 'flask-conical', title: 'Execuções no laboratório' },
    table({ label: 'Execuções', columns, rowsHtml }),
  )
}

const eventTime = (time: string) => (/^\d{4}-/.test(time) ? clock(time) : time)

function proof(attempt: AttemptView, current: CaseView, linkHtml: string) {
  const result = decisive(current)
  if (!result)
    return blank({
      icon: 'clock',
      title: 'Sem evidência ainda',
      text: current.note || 'O cenário não foi executado.',
    })
  const { evidence } = result
  const warnings = [
    evidence.inconclusive && notice('warn', evidence.inconclusive, { lead: 'Sem conclusão.' }),
    evidence.caution && notice('warn', evidence.caution, { lead: 'O que a evidência não prova.' }),
  ]
  const timeline = evidence.timeline.map((item) => ({ ...item, time: eventTime(item.time) }))
  return (
    block(
      {
        id: 'evidence',
        icon: 'file-search',
        title: 'Esperado e obtido',
        asideHtml: caseMark(current.status, isOpen(attempt)),
      },
      `<p>${esc(evidence.subject)}</p>`,
      comparison(current),
      linkHtml,
      ...warnings.map((item) => item || ''),
      '<h3>Sequência observada</h3>',
      records(timeline),
    ) + executions(current.results, isReal(attempt))
  )
}

function others(attempt: AttemptView, current: CaseView) {
  const rest = everyCase(attempt).filter((item) => item !== current)
  if (!rest.length) return ''
  return block(
    { id: 'others', icon: 'list', title: 'Outros cenários' },
    ...rest.map((item) =>
      line({
        title: `${item.spec.id} · ${item.spec.title}`,
        lines: [],
        markHtml: caseMark(item.status, isOpen(attempt)),
        href: missionHref(attempt.id, item.spec.id),
      }),
    ),
  )
}

/** The page of one scenario, chosen in the address, with the link to its recording. */
export function scenarioPage(
  attempt: AttemptView,
  asked: string | null,
  recording: (item: CaseView) => string,
) {
  const current = chosen(attempt, asked)
  const links = trail(
    backLink(missionHref(attempt.id), 'Investigação'),
    crumbLink(
      href('ticket', { id: attempt.ticket }),
      `Chamado ${attempt.ticketNumber}`,
      'clipboard-list',
    ),
  )
  if (!current)
    return `<div class="v2-reader">${links}${pageTitle({ title: 'Evidências' })}${blank({ icon: 'clock', title: 'Nenhum cenário registrado' })}</div>`
  const title = pageTitle({
    title: current.spec.title,
    subtitle: `${current.spec.id} · ${attempt.title}`,
  })
  const note = current.note ? `<div class="v2-notices">${notice('idle', current.note)}</div>` : ''
  const body = `${note}<div class="v2-stream">${proof(attempt, current, recording(current))}${design(current)}${others(attempt, current)}</div>`
  return `<div class="v2-reader">${links}${title}${isOpen(attempt) ? part('scenario', body) : body}</div>`
}
