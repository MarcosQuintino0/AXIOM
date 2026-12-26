/** The cases of an investigation with their rules, executions, images and video in one place. */
import { esc, href, v2Link } from '../design/components.js'
import { plural } from '../format.js'
import { placeOf } from '../list-place.js'
import type { AttemptView, CaseResult, CaseView, MissionReads } from '../missions/model.js'
import type { Proof } from '../proofs/model.js'
import { saleText } from './case-readings.js'
import { caseMark, everyCase } from './case-shared.js'
import type { CaseExtras } from './case-sheet.js'
import { caseHref, ruleHref } from './case-sheet.js'
import { planBlock } from './mission-plan.js'
import { isOpen, type MissionProps } from './mission-shared.js'
import { executionName } from './proof-identity.js'
import { mediaStrip } from './proof-parts.js'
import {
  deliveryHref,
  mainProof,
  matchingProof,
  proofHref,
  proofMark,
  recorded,
  vaultOf,
} from './proof-shared.js'

/** Sentence that gives the expected result: an approved rule or a criterion of the ticket. */
export function basisOf(desk: MissionReads, attempt: AttemptView, { spec }: CaseView) {
  const rule = desk.catalog.rules(attempt.ticketNumber).find(({ id }) => id === spec.rule)
  if (rule) return { text: rule.text, rule }
  const criteria = desk.ticket(attempt.ticket)?.spec.criteria ?? []
  const text = criteria.find((_text, index) => spec.rule === `aceite-${index + 1}`)
  return text === undefined ? undefined : { text }
}

/** An execution without a recording keeps its place in the list. */
function unrecordedRow(result: CaseResult, item: CaseView) {
  const who = result.role === 'reviewer' ? 'Revisor' : `Execução ${result.round}`
  const name = `${who} · ${saleText(result.evidence.subject)}`
  const status = item.status === 'unknown' ? 'unknown' : result.status
  return `<li><div><strong>${esc(name)}</strong><small>Sem gravação. O resultado está na tabela ou nos detalhes técnicos.</small></div>${caseMark(status, false)}</li>`
}

function proofRow(attempt: AttemptView, item: CaseView, proof: Proof, params: URLSearchParams) {
  const name = executionName(proof, item.status)
  const link = v2Link({
    href: proofHref(attempt.id, item.spec.id, { proof: proof.id }, params),
    label: 'Abrir',
    icon: 'arrow-right',
    kind: 'link',
    name: `Abrir ${name}`,
  })
  return `<li><div><strong>${esc(name)}</strong><small>${esc(proof.agent)} · ${esc(recorded(proof))}</small></div>${proofMark(proof, item.status)}${link}</li>`
}

/** Every execution of one case, and the images of the one that explains its result. */
function evidenceOf(
  attempt: AttemptView,
  item: CaseView,
  proofs: Proof[],
  params: URLSearchParams,
) {
  const own = proofs.filter((proof) => proof.caseId === item.spec.id)
  const main = mainProof(item, proofs)
  const digests = new Set(own.map((proof) => proof.evidenceDigest))
  const lost = item.results.filter((result) => !digests.has(result.digest))
  if (!own.length && !lost.length) return ''
  const rows = [
    ...own.map((proof) => proofRow(attempt, item, proof, params)),
    ...lost.map((result) => unrecordedRow(result, item)),
  ]
  const strip = main ? mediaStrip(main, undefined, params) : ''
  const whose =
    strip && main && own.length > 1
      ? `<p class="v2-quiet">Gravação de: ${esc(executionName(main, item.status))}.</p>`
      : ''
  return `<ul class="v2-executions">${rows.join('')}</ul>${whose}${strip}`
}

/** Say what has no evidence and lead to it, then the actions for the whole set. */
function tools(attempt: AttemptView, proofs: Proof[], params: URLSearchParams) {
  if (isOpen(attempt)) return ''
  const cases = everyCase(attempt)
  const missing = cases.filter((item) => !mainProof(item, proofs))
  const links = missing.map(
    ({ spec }) => `<a href="${esc(caseHref(attempt.id, spec.id, params))}">${esc(spec.title)}</a>`,
  )
  const lack = missing.length
    ? `<p>${plural(missing.length, 'caso ficou', 'casos ficaram')} sem evidência, de ${cases.length}: ${links.join(', ')}.</p>`
    : ''
  const compare =
    attempt.kind === 'retest'
      ? v2Link({
          href: href('mission-retest', { id: attempt.id }),
          label: 'Comparar versões',
          icon: 'git-compare',
          kind: 'link',
        })
      : ''
  const review = v2Link({
    href: deliveryHref(attempt.id),
    label: 'Revisar entrega',
    icon: 'clipboard-check',
    kind: 'soft',
    compact: true,
  })
  return `<div class="v2-evidence-bar" id="proofs">${lack}<div class="v2-row">${review}${compare}</div></div>`
}

/** Every case with what proves it. `id="proofs"` keeps the older links to the evidence. */
export function casesBlock(props: MissionProps, attempt: AttemptView) {
  const { desk, params } = props
  const vault = vaultOf(props)
  const proofs = vault?.of(attempt.id) ?? []
  const wasRun = everyCase(attempt).some((item) => item.results.length)
  return planBlock(attempt, {
    filter: params.get('cases'),
    place: placeOf(params),
    toolsHtml: vault && wasRun ? tools(attempt, proofs, params) : '',
    extrasOf: (item) => extrasFor(desk, attempt, item, vault && proofs, params),
  })
}

/** What the page knows about one case. Without the evidence turned on, nothing says it is lost. */
export function extrasFor(
  desk: MissionReads,
  attempt: AttemptView,
  item: CaseView,
  proofs: Proof[] | undefined,
  params = new URLSearchParams(),
): CaseExtras {
  const basis = basisOf(desk, attempt, item)
  const link = basis?.rule
    ? v2Link({
        href: ruleHref(basis.rule.id, attempt.ticketNumber),
        label: `Ver regra: ${basis.rule.title}`,
        icon: 'book-marked',
        kind: 'link',
      })
    : ''
  return {
    params,
    basis: basis && { text: basis.text, linkHtml: link },
    proof: proofs && matchingProof(attempt, item, proofs),
    evidenceHtml: proofs ? evidenceOf(attempt, item, proofs, params) : '',
  }
}

/** Shortcut to the evidence of one case, beside its result. */
export function proofLink(props: MissionProps, attempt: AttemptView, item: CaseView) {
  const proof = matchingProof(attempt, item, vaultOf(props)?.of(attempt.id) ?? [])
  if (!proof) return ''
  return v2Link({
    href: proofHref(attempt.id, item.spec.id, {}, props.params),
    label: `Ver evidência · ${recorded(proof)}`,
    icon: 'circle-play',
    name: `Ver evidência de ${item.spec.id}, ${recorded(proof)}`,
  })
}
