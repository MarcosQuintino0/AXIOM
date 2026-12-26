/** A finished investigation: the conclusion, its proof, the draft and what comes next. */
import {
  blank,
  blockTitle,
  esc,
  href,
  lucide,
  type LucideName,
  type Tone,
  v2Form,
  v2Link,
} from '../design/components.js'
import { disclosure, reasoning, resolution } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type {
  AttemptView,
  CaseView,
  MissionReads,
  Outcome,
  Publication,
} from '../missions/model.js'
import { agentsBlock } from './mission-agents.js'
import { frame, notices } from './mission-frame.js'
import { comparison, decisive, impactBlock, planBlock, understoodBlock } from './mission-plan.js'
import { reviewText } from './mission-run.js'
import { canRaise, isReal, missionHref, type MissionProps, readMark } from './mission-shared.js'
import { guidanceList, historyBlock } from './mission-step.js'
import { proofLink, proofsBlock } from './proof.js'
import { sourcesBlock } from './proof-impact.js'

/** How each outcome reads to the person, with its icon. */
export const outcomes: Record<Outcome, { tone: Tone; icon: LucideName; title: string }> = {
  passed: { tone: 'pass', icon: 'circle-check', title: 'Critérios atendidos nos casos testados' },
  failed: { tone: 'fail', icon: 'bug', title: 'Defeito do produto' },
  unknown: { tone: 'warn', icon: 'circle-help', title: 'Inconclusivo' },
}

function counted({ counts, reviewCases = [] }: AttemptView) {
  const { passed, failed, unknown, total } = counts
  const parts = [
    plural(passed, 'cenário passou', 'cenários passaram'),
    plural(failed, 'falhou', 'falharam'),
    plural(unknown, 'ficou sem conclusão', 'ficaram sem conclusão'),
  ]
  const planned = `${parts.join(', ')}, de ${total}.`
  if (!reviewCases.length) return planned
  const passedReview = reviewCases.filter((item) => item.status === 'passed').length
  const failedReview = reviewCases.filter((item) => item.status === 'failed').length
  const open = reviewCases.length - passedReview - failedReview
  return `Plano original · ${planned} Casos adicionais do revisor · ${reviewCases.length} (${passedReview} com sucesso, ${failedReview} com falha, ${open} sem conclusão).`
}

const failures = (item: CaseView) =>
  item.results.filter((result) => result.role === 'executor' && result.status === 'failed').length

/** The last reading of the results. The others are whole in the block of the agents. */
function opinion(attempt: AttemptView) {
  const read = (attempt.turns ?? []).flatMap(({ answer, role }) => {
    if (answer?.task !== 'assess' && answer?.task !== 'judge') return []
    const who = role.kind === 'reviewer' ? 'Revisor' : `Executor ${role.number}`
    return [{ who, text: answer.task === 'assess' ? answer.summary : answer.opinion }]
  })
  const last = read.at(-1)
  if (!last) return ''
  const others =
    read.length > 1 ? ' <a href="#agents">Ler também o que os outros agentes escreveram</a>' : ''
  return `<h3>O que o ${esc(last.who)} escreveu</h3><p class="v2-finding v2-literal">${esc(last.text)}</p><p class="v2-quiet">Texto original, sem edição.${others}</p>`
}

function proof(props: MissionProps, attempt: AttemptView, item: CaseView) {
  const result = decisive(item)
  if (!result) return ''
  const { evidence } = result
  const times = failures(item)
  const repeated = times ? ` Falhou em ${plural(times, 'execução', 'execuções')}.` : ''
  const warnings = [evidence.caution, evidence.inconclusive]
    .filter((text) => text !== undefined)
    .map((text) => `<p class="v2-quiet">${esc(text)}</p>`)
    .join('')
  return `<h3>${esc(item.spec.id)} · ${esc(item.spec.title)}</h3>${comparison(item)}${proofLink(props, attempt, item)}<p class="v2-quiet">${esc(evidence.subject)}.${repeated}</p>${warnings}`
}

/** The failures. Without one, the first scenario that was executed. */
function shown({ cases }: AttemptView) {
  const failed = cases.filter((item) => item.status === 'failed')
  return failed.length ? failed : cases.filter((item) => item.results.length).slice(0, 1)
}

const publicationWords = {
  draft: 'Rascunho. Nada foi enviado.',
  sending: 'Envio em andamento.',
  uncertain: 'O envio ficou sem resposta. Confira o destino antes de reenviar.',
  confirmed: 'Enviado na simulação.',
} as const

function draftBlock(publication: Publication, attempt: AttemptView) {
  const report = publication.kind === 'report'
  const id = report ? 'draft' : 'note-draft'
  const { state } = publication
  const next = state === 'draft' ? (report ? 'Revisar e enviar' : 'Revisar a RN') : 'Continuar'
  const link = v2Link({
    href: href(report ? 'mission-report' : 'mission-note', { id: attempt.id }),
    label: next,
    icon: 'arrow-right',
    kind: 'link',
  })
  return resolution(
    report ? 'clipboard-list' : 'scroll-text',
    report ? 'Rascunho para o chamado' : 'Nota da versão',
    `<p id="${id}" class="v2-literal">${esc(publication.text)}</p>`,
    `<p class="v2-quiet">${publicationWords[state]}</p>`,
    `<div class="v2-actions"><button type="button" class="v2-btn v2-outline" data-copy="${id}">${lucide('copy', 16)}${report ? 'Copiar relato' : 'Copiar nota'}</button>${link}</div>`,
  )
}

function drafts(desk: MissionReads, attempt: AttemptView) {
  return (['report', 'note'] as const)
    .map((kind) => desk.publication(attempt.id, kind))
    .filter((item) => item !== undefined)
    .map((item) => draftBlock(item, attempt))
    .join('')
}

const steps = (attempt: AttemptView) =>
  [...attempt.cases, ...(attempt.reviewCases ?? [])].map((item) => ({
    text: `${item.spec.title} · ${decisive(item)?.evidence.observed ?? (item.note || 'Não executado')}`,
    href: missionHref(attempt.id, item.spec.id),
  }))

function sources({ desk }: MissionProps, attempt: AttemptView) {
  const used = new Set(attempt.cases.map((item) => item.spec.rule))
  return desk.catalog
    .rules(attempt.ticketNumber)
    .filter((rule) => used.has(rule.id))
    .map((rule) =>
      v2Link({
        href: href('rule', { id: rule.id, ticket: attempt.ticketNumber }),
        label: `${rule.source} · ${rule.id}`,
        icon: 'book-open',
        kind: 'link',
      }),
    )
    .join('')
}

function limits(attempt: AttemptView) {
  if (!attempt.limits.length) return ''
  const items = attempt.limits.map((item) => `<li>${esc(item)}</li>`).join('')
  return `<div class="v2-how">${blockTitle('circle-alert', 'O que ficou de fora')}<ul>${items}</ul></div>`
}

function nextSteps({ key, desk }: MissionProps, attempt: AttemptView) {
  const review =
    attempt.status === 'ended' && !attempt.readAt
      ? v2Form({
          csrf: key,
          op: 'mission-reviewed',
          id: attempt.id,
          label: 'Marcar como revisado',
          icon: 'check',
          kind: 'primary',
        })
      : ''
  const list = v2Link({ href: href('missions'), label: 'Voltar às investigações' })
  const raise = canRaise(desk, attempt)
    ? v2Link({
        href: href('mission-raise', { id: attempt.id }),
        label: 'Pedir revisão de outro agente',
        kind: 'link',
      })
    : ''
  const retest =
    attempt.kind === 'retest'
      ? v2Link({
          href: href('mission-retest', { id: attempt.id }),
          label: 'Comparar com a tentativa original',
          kind: 'link',
        })
      : ''
  return `<div class="v2-end">${review}${list}${retest}${raise}</div>`
}

/** A failure proves its scenario. Whether it is what the ticket reported is for the person. */
const reach = ({ outcome, ticket }: AttemptView) =>
  outcome === 'failed'
    ? `<p>A falha confirmada vale para o cenário testado. Sozinha, ela não comprova o sintoma relatado no chamado. <a href="${esc(href('ticket', { id: ticket }))}">Comparar com o chamado</a></p>`
    : ''

function conclusion(props: MissionProps, attempt: AttemptView) {
  const proofs = shown(attempt).map((item) => proof(props, attempt, item))
  const { icon, title } = outcomes[attempt.outcome ?? 'unknown']
  return `<section class="v2-block v2-verdict" id="result">${blockTitle(icon, title, readMark(attempt))}<p>${counted(attempt)} ${esc(reviewText(attempt))}.</p>${reach(attempt)}${opinion(attempt)}${proofs.join('')}${drafts(props.desk, attempt)}${reasoning('Como a conclusão foi obtida', steps(attempt))}<div class="v2-actions">${sources(props, attempt)}</div>${limits(attempt)}${nextSteps(props, attempt)}</section>`
}

function stopped(attempt: AttemptView) {
  const cancelled = attempt.status === 'cancelled'
  return blank({
    icon: cancelled ? 'circle-stop' : 'triangle-alert',
    title: cancelled ? 'Investigação cancelada.' : 'A execução falhou.',
    text: 'O que foi registrado continua abaixo.',
    actionHtml: v2Link({
      href: href('ticket', { id: attempt.ticket }),
      label: 'Investigar de novo',
    }),
  })
}

/** The result in the page of the investigation. The rest stays closed below it. */
export function resultPage(props: MissionProps, attempt: AttemptView) {
  const ended = attempt.status === 'ended'
  const real = isReal(attempt)
  const guidance = guidanceList(attempt)
  const details = [
    planBlock(attempt),
    real ? '' : agentsBlock(attempt),
    impactBlock(props, attempt),
    sourcesBlock(props, attempt),
    understoodBlock(props, attempt),
    guidance &&
      `<section class="v2-block">${blockTitle('message-square-text', 'Orientações')}${guidance}</section>`,
    historyBlock(props, attempt),
  ].join('')
  const more = ended
    ? disclosure(
        { id: 'more', label: 'Ver plano de testes, impacto e histórico', kind: 'more' },
        `<div class="v2-stream">${details}</div>`,
      )
    : `<div class="v2-stream v2-more">${details}</div>`
  const agents = real ? `<div class="v2-more">${agentsBlock(attempt)}</div>` : ''
  const evidence = proofsBlock(props, attempt)
  const proofs = evidence && `<div class="v2-more">${evidence}</div>`
  return `<div class="v2-reader">${frame(attempt, attempt.title)}${ended ? notices(attempt) : ''}${ended ? conclusion(props, attempt) : stopped(attempt)}${proofs}${agents}${more}</div>`
}
