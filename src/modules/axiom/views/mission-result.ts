/** The conclusion of an investigation: what happened, what it proves and what to do now. */
import { blockTitle, esc, mark, notice } from '../design/components.js'
import { plural } from '../format.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import { type FindingGroup, findingGroups } from './case-findings.js'
import { tallyText } from './case-list.js'
import { saleText } from './case-readings.js'
import { decisive, everyCase } from './case-shared.js'
import { caseHref } from './case-sheet.js'
import { basisOf, proofLink } from './mission-cases.js'
import { nextStep } from './mission-next.js'
import { outcomes } from './mission-outcomes.js'
import { reviewText } from './mission-run.js'
import { type MissionProps, readMark } from './mission-shared.js'
import { involvesRefund } from './mission-where.js'
import { matchingProof, vaultOf } from './proof-shared.js'

const isCriterion = ({ spec }: CaseView) =>
  spec.rule.startsWith('aceite-') || spec.origin === 'Aceite do chamado'

/** What the tests say about the reported symptom. A failure of another test never confirms it. */
function symptomText(attempt: AttemptView) {
  if (everyCase(attempt).some(({ status }) => status === 'failed'))
    return 'A falha vale para o caso testado. Sozinha, ela não comprova o sintoma relatado no chamado.'
  const cases = everyCase(attempt).filter(isCriterion)
  if (
    attempt.outcome !== 'passed' ||
    !cases.length ||
    cases.some(({ status }) => status !== 'passed')
  )
    return 'Os testes dos critérios do chamado não bastam para concluir. O sintoma relatado não foi confirmado nem descartado.'
  return 'O sintoma relatado não apareceu nestes testes.'
}

/** The report of the client beside what the tests support. */
function toldAndProved({ desk }: MissionProps, attempt: AttemptView) {
  const summary = desk.ticket(attempt.ticket)?.spec.summary ?? 'Não informado'
  const bank = involvesRefund(attempt)
    ? '<p class="v2-quiet">Nenhum teste consultou o banco ou o cartão do cliente.</p>'
    : ''
  return `<div class="v2-told"><div><h3>Relatado no chamado</h3><p class="v2-literal">${esc(summary)}</p></div><div><h3>O que dá para concluir</h3><p>${esc(symptomText(attempt))}</p></div></div>${bank}`
}

/** One kind of difference, with the rule and the way to its proof. */
function findingHtml(props: MissionProps, attempt: AttemptView, group: FindingGroup) {
  const { finding, cases } = group
  const [first] = cases
  if (!first) return ''
  const review = attempt.reviewCases ?? []
  const alone = cases.every((item) => review.includes(item))
    ? mark('warn', 'eye', 'Só o revisor encontrou')
    : ''
  const names = cases.map(
    (item) =>
      `<a href="${esc(caseHref(attempt.id, item.spec.id, props.params))}">${esc(item.spec.title)}</a>${review.includes(item) ? ' (do revisor)' : ''}`,
  )
  const caution = decisive(first)?.evidence.caution
  // The sentence about refunds already tells the credits, the only doubt of a catalog case. The
  // doubt of a written program is about its own checks, so it is never left out.
  const isTold = finding.kind === 'refund' && !first.spec.program
  const doubt =
    caution && !isTold
      ? `<p class="v2-quiet"><strong>Ressalva:</strong> ${esc(saleText(caution))}</p>`
      : ''
  const basis = basisOf(props.desk, attempt, first)
  const rule = basis
    ? `<p><strong>${basis.rule ? 'Regra consultada' : 'Critério citado pelo agente'}:</strong> ${esc(basis.text)}</p>`
    : ''
  const failures = first.results.filter(({ status }) => status === 'failed').length
  const again =
    failures > 1
      ? `<p>O caso em destaque falhou em <strong>${failures} execuções</strong>.</p>`
      : ''
  const linked =
    names.length > 1
      ? `<details class="v2-related"><summary>Ver os ${names.length} casos com essa diferença</summary><ul>${names.map((link) => `<li>${link}</li>`).join('')}</ul></details>`
      : `<p>Caso testado · ${names[0]}</p>`
  return `<p class="v2-finding">${finding.detailHtml}</p>${doubt}${rule}${again}<div class="v2-row">${proofLink(props, attempt, first)}${alone}${linked}</div>`
}

function findingsHtml(props: MissionProps, attempt: AttemptView, groups: FindingGroup[]) {
  // The heading of the block already tells the first difference of a failure.
  const first = attempt.outcome === 'failed' ? groups[0] : undefined
  const others = groups
    .filter((group) => group !== first)
    .map(
      (group) =>
        `<section class="v2-other-finding"><h3>${esc(group.finding.title)}</h3>${findingHtml(props, attempt, group)}</section>`,
    )
  return (first ? findingHtml(props, attempt, first) : '') + others.join('')
}

const leads = {
  passed: [
    'Os casos concluídos deram o resultado esperado.',
    'O plano deu o resultado esperado, mas um caso do revisor mostrou uma diferença.',
  ],
  unknown: [
    'A evidência não basta para dizer se existe um defeito.',
    'Há uma diferença registrada, mas a investigação não chegou a uma conclusão.',
  ],
} as const

/** What a conclusion without a failure means. */
function leadHtml({ outcome = 'unknown' }: AttemptView, groups: FindingGroup[]) {
  if (outcome === 'failed') return ''
  return `<p class="v2-finding">${leads[outcome][groups.length ? 1 : 0]}</p>`
}

/** Reasons of a reviewer that disagreed. */
function divergence(attempt: AttemptView) {
  if (attempt.review !== 'diverged') return ''
  const answers = (attempt.turns ?? []).flatMap(({ answer }) =>
    answer?.task === 'judge' ? [answer] : [],
  )
  const titles = new Map(everyCase(attempt).map(({ spec }) => [spec.id, spec.title]))
  const reasons = (answers.at(-1)?.decisions ?? [])
    .filter(({ agrees }) => !agrees)
    .map(({ caseId, reason }) => `${titles.get(caseId) ?? caseId}: ${reason.replaceAll('**', '')}`)
  const text = reasons.join(' ') || 'Confira os casos antes de decidir.'
  return `<div class="v2-notices">${notice('warn', text, { lead: 'O revisor discordou.' })}</div>`
}

/** The whole conclusion. Every number and value comes from the records of the cases. */
export function resultBlock(props: MissionProps, attempt: AttemptView) {
  const proofs = vaultOf(props)?.of(attempt.id) ?? []
  const cases = everyCase(attempt)
  const groups = findingGroups(cases, (item) => matchingProof(attempt, item, proofs))
  const { icon, title } = outcomes[attempt.outcome ?? 'unknown']
  const heading = attempt.outcome === 'failed' ? (groups[0]?.finding.title ?? title) : title
  const extra = attempt.reviewCases?.length ?? 0
  const added = extra ? ` ${plural(extra, 'foi criado', 'foram criados')} pelo revisor.` : ''
  const count = cases.length
    ? `<p>${tallyText(cases)}.${added} ${esc(reviewText(attempt))}. <a href="#plan">Ver casos</a></p>`
    : '<p>Nenhum caso de teste foi registrado.</p>'
  return `<section class="v2-block v2-verdict" id="result" tabindex="-1">${blockTitle(icon, heading, readMark(attempt))}${leadHtml(attempt, groups)}${findingsHtml(props, attempt, groups)}${count}${divergence(attempt)}${toldAndProved(props, attempt)}${nextStep(props, attempt)}</section>`
}
