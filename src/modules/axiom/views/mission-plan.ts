/** Test plan, impact and sources of one investigation, and what changed between two plans. */
import {
  backLink,
  crumbLink,
  esc,
  facts,
  href,
  type LucideName,
  mark,
  pageTitle,
  sideBySide,
  type Tone,
  trail,
  v2Link,
} from '../design/components.js'
import { block, line, type LineProps } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type {
  AttemptView,
  CaseSpec,
  CaseStatus,
  CaseView,
  Evidence,
  ImpactItem,
  Plan,
} from '../missions/model.js'
import { isOpen, missionHref, type MissionProps } from './mission-shared.js'

const caseMarks: Record<CaseStatus, [Tone, LucideName, string]> = {
  pending: ['idle', 'minus', 'Na fila'],
  running: ['run', 'loader-circle', 'Testando'],
  analysis: ['warn', 'rotate-ccw', 'Repetindo a falha'],
  waiting: ['warn', 'circle-help', 'Aguarda você'],
  passed: ['pass', 'circle-check', 'Certo'],
  failed: ['fail', 'circle-x', 'Diferente'],
  unknown: ['warn', 'circle-help', 'Inconclusivo'],
}

/** Situation of a scenario. One that never ran is not in a queue after the end. */
export function caseMark(status: CaseStatus, open: boolean) {
  if (status === 'pending' && !open) return mark('idle', 'minus', 'Não executado')
  return mark(...caseMarks[status])
}

/**
 * The execution that explains the status: the latest difference of the executor, or its latest
 * one. Its text cites those sales, not the ones of the repetition made by the reviewer.
 */
export function decisive({ results }: CaseView) {
  const own = results.filter((item) => item.role === 'executor')
  return own.findLast((item) => !item.evidence.matches) ?? own.at(-1) ?? results.at(-1)
}

/** Where the scenario came from, and the words of the agent that proposed it. */
export function originLines({ author, reason, origin }: CaseSpec): LineProps['lines'] {
  const source = author ? `Proposto por ${author} · ${origin}` : origin
  return [{ text: source }, ...(reason ? [{ text: reason }] : [])]
}

/** A match or a difference has a colour only when it may support the result of the scenario. */
const conclusive = ({ status }: CaseView, evidence: Evidence) =>
  status !== 'unknown' && evidence.inconclusive === undefined && !evidence.unsupported

function caseLines(item: CaseView): LineProps['lines'] {
  const evidence = decisive(item)?.evidence
  if (!evidence) return [...originLines(item.spec), ...(item.note ? [{ text: item.note }] : [])]
  const compared = [
    { text: `Esperado · ${evidence.expected}` },
    {
      text: `Obtido · ${evidence.observed}`,
      ...(conclusive(item, evidence) && ({ tone: evidence.matches ? 'ok' : 'off' } as const)),
    },
  ]
  return [...originLines(item.spec), ...compared, ...(item.note ? [{ text: item.note }] : [])]
}

const caseLine = (attempt: AttemptView, item: CaseView) =>
  line({
    title: `${item.spec.id} · ${item.spec.title}`,
    lines: caseLines(item),
    markHtml: caseMark(item.status, isOpen(attempt)),
    current: item.status === 'running',
    href: missionHref(attempt.id, item.spec.id),
  })

/** Every scenario with its situation. Empty until the plan is recorded. */
export function planBlock(attempt: AttemptView) {
  const review = attempt.reviewCases ?? []
  if (!attempt.cases.length && !review.length) return ''
  const { passed, failed, unknown, total } = attempt.counts
  const last = attempt.plans.at(-1)
  const compare =
    attempt.plans.length > 1
      ? v2Link({
          href: href('mission', { id: attempt.id, tab: 'plan', compare: 1 }),
          label: 'Comparar com o plano anterior',
          kind: 'link',
        })
      : ''
  return block(
    {
      id: 'plan',
      icon: 'list-checks',
      title: 'Plano de testes',
      asideHtml: `<small>${passed + failed + unknown} de ${total} conferidos</small>`,
    },
    last && attempt.plans.length > 1 ? `<p class="v2-quiet">${esc(last.reason)}</p>` : '',
    ...attempt.cases.map((item) => caseLine(attempt, item)),
    review.length ? '<h3>Cenários do revisor</h3>' : '',
    ...review.map((item) => caseLine(attempt, item)),
    compare,
  )
}

const reachMarks: Record<ImpactItem['reach'], [Tone, LucideName, string]> = {
  direct: ['warn', 'eye', 'Pode ser afetado'],
  indirect: ['warn', 'eye', 'Efeito indireto'],
  outside: ['idle', 'minus', 'Fora do escopo'],
}
const impactLine = ({ from, to, reason, reach }: ImpactItem) =>
  line({
    title: [from, to].filter(Boolean).join(' → '),
    lines: [{ text: reason }],
    markHtml: mark(...reachMarks[reach]),
  })

/** Areas named by the agents, as they wrote them. */
function agentImpact(attempt: AttemptView) {
  return (attempt.turns ?? []).flatMap(({ answer, role }) => {
    if (answer?.task !== 'analyze' || !answer.impact.length) return []
    const who = role.kind === 'coordinator' ? 'Coordenador' : `Executor ${role.number}`
    return [`<h3>Segundo o ${who}</h3>`, ...answer.impact.map(impactLine)]
  })
}

function score({ impact }: AttemptView) {
  if (!impact) return ''
  const rows = facts(impact.factors.map((item) => ({ name: item.label, value: `+${item.points}` })))
  return `<details id="impact-score"><summary>Prioridade de teste · ${Number(impact.score)} de 10</summary>${rows}<small>A escala ordena os testes. Ela não estima a probabilidade de defeito.</small></details>`
}

/** What the change may affect. Empty until the engine or an agent records it. */
export function impactBlock({ desk }: MissionProps, attempt: AttemptView) {
  const written = agentImpact(attempt)
  const { impact } = attempt
  if (!impact && !written.length) return ''
  const commits = desk.catalog
    .manifest(attempt.version)
    .commits.map(
      (item) =>
        `<p class="v2-quiet"><code>${esc(item.sha)}</code> ${esc(item.repository)} · ${esc(item.summary)}</p>`,
    )
  const mapped = (impact?.items ?? []).map(impactLine)
  return block(
    { id: 'impact', icon: 'network', title: 'Impacto' },
    ...commits,
    ...written,
    written.length && mapped.length ? '<h3>Segundo o mapa de módulos</h3>' : '',
    ...mapped,
    score(attempt),
  )
}

/** The ticket and the rules that give the expected results. */
export function understoodBlock({ desk }: MissionProps, attempt: AttemptView) {
  const spec = desk.ticket(attempt.ticket)?.spec
  if (!spec) return ''
  const rules = desk.catalog.rules(attempt.ticketNumber).map((rule) => {
    const link = v2Link({
      href: href('rule', { id: rule.id, ticket: attempt.ticketNumber }),
      label: `${rule.source} · ${rule.id}`,
      icon: 'book-marked',
      kind: 'link',
    })
    const doubt =
      rule.state === 'divergent' ? mark('warn', 'triangle-alert', 'Fontes divergentes') : ''
    return `<div class="v2-rule"><p>${esc(rule.text)}</p>${link}${doubt}</div>`
  })
  return block(
    { id: 'understood', icon: 'book-open', title: 'Chamado e regras' },
    `<p>${esc(spec.summary)}</p><p class="v2-literal">${esc(spec.description)}</p>`,
    `<h3>Critérios de aceite</h3><ul>${spec.criteria.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`,
    rules.length ? '<h3>Regras consultadas</h3>' : '',
    ...rules,
  )
}

const names = (cases: CaseSpec[]) =>
  cases.map((item) => `${item.id} ${item.title}`).join('\n') || 'Nenhum'

function changes(first: Plan, last: Plan) {
  const before = new Set(first.cases.map((item) => item.id))
  const after = new Set(last.cases.map((item) => item.id))
  const groups: [string, CaseSpec[]][] = [
    ['Incluídos', last.cases.filter((item) => !before.has(item.id))],
    ['Removidos', first.cases.filter((item) => !after.has(item.id))],
    ['Preservados', first.cases.filter((item) => after.has(item.id))],
  ]
  return groups.map(([title, cases]) =>
    line({
      title,
      lines: [{ text: names(cases) }],
      markHtml: `<small>${plural(cases.length, 'cenário', 'cenários')}</small>`,
    }),
  )
}

/** What changed from the first plan to the current one. */
export function comparePlans(attempt: AttemptView, first: Plan, last: Plan) {
  return `<div class="v2-reader">${trail(
    backLink(missionHref(attempt.id), 'Investigação'),
    crumbLink(href('ticket', { id: attempt.ticket }), `Chamado ${attempt.ticketNumber}`),
  )}${pageTitle({
    title: 'O que mudou no plano',
    subtitle: `Plano ${first.version} e plano ${last.version}`,
  })}${block(
    { id: 'plan', icon: 'git-compare', title: 'Motivo da mudança' },
    `<p class="v2-literal">${esc(last.reason)}</p>`,
    ...changes(first, last),
  )}</div>`
}

/** Expected and observed of one scenario. */
export function comparison(item: CaseView) {
  const evidence = decisive(item)?.evidence
  if (!evidence) return ''
  return sideBySide(
    evidence.expected,
    evidence.observed,
    !evidence.matches && conclusive(item, evidence),
  )
}
