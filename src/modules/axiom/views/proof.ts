/** Evidence: the page of one execution of one case. */
import {
  backLink,
  blank,
  blockTitle,
  crumbLink,
  esc,
  href,
  lucide,
  notice,
  pageTitle,
  trail,
  v2Link,
} from '../design/components.js'
import { block, line } from '../design/v2-detail.js'
import { when } from '../format.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import type { Proof } from '../proofs/model.js'
import { findingOf } from './case-findings.js'
import { caseMark } from './case-shared.js'
import { readingsTable } from './case-sheet.js'
import { isOpen, missionHref, type MissionProps, unavailable } from './mission-shared.js'
import { executionName, identityNotice } from './proof-identity.js'
import {
  aboutBlock,
  comparisonBlock,
  dataBlock,
  onStage,
  requestsBlock,
  stepsBlock,
  theatre,
} from './proof-parts.js'
import {
  deliveryHref,
  everyCase,
  mainProof,
  proofHref,
  proofMark,
  vaultOf,
} from './proof-shared.js'

function rounds(
  proofs: Proof[],
  current: Proof,
  status: CaseView['status'],
  params: URLSearchParams,
) {
  if (proofs.length < 2) return ''
  const item = (proof: Proof) =>
    `<a href="${esc(proofHref(proof.attempt, proof.caseId, { proof: proof.id }, params))}"${proof === current ? ' aria-current="true"' : ''}>${lucide(proof.reproduces ? 'rotate-ccw' : 'play', 15)}${esc(executionName(proof, status))}</a>`
  return `<nav class="v2-rounds" aria-label="Execuções deste caso">${proofs.map(item).join('')}</nav>`
}

function warnings(proof: Proof, own: Proof[], status: CaseView['status'], damaged: boolean) {
  const items = [
    proof.state === 'interrupted' &&
      notice('warn', 'Ela mostra só o que aconteceu antes da queda e não prova o resultado.', {
        lead: 'Execução interrompida.',
      }),
    identityNotice(proof, own, status),
    proof.caution && notice('warn', proof.caution, { lead: 'O que esta prova não mostra.' }),
    proof.gaps.length > 0 && notice('warn', proof.gaps.join(' '), { lead: 'O que falta.' }),
    damaged &&
      notice('fail', 'Ele não aparece aqui e não sustenta nenhum resultado.', {
        lead: 'Um registro deste caso foi alterado depois da gravação.',
      }),
  ].filter(Boolean)
  return items.length ? `<div class="v2-notices">${items.join('')}</div>` : ''
}

function others(attempt: AttemptView, current: CaseView, proofs: Proof[], params: URLSearchParams) {
  const rest = everyCase(attempt).filter((item) => item !== current && mainProof(item, proofs))
  if (!rest.length) return ''
  return block(
    { id: 'others', icon: 'list', title: 'Outros casos' },
    ...rest.map((item) =>
      line({
        title: item.spec.title,
        lines: [],
        markHtml: caseMark(item.status, isOpen(attempt)),
        href: proofHref(attempt.id, item.spec.id, {}, params),
      }),
    ),
  )
}

const links = (attempt: AttemptView, params: URLSearchParams) =>
  trail(
    backLink(missionHref(attempt.id, undefined, params), 'Investigação'),
    crumbLink(
      href('ticket', { id: attempt.ticket }),
      `Chamado ${attempt.ticketNumber}`,
      'clipboard-list',
    ),
    isOpen(attempt)
      ? ''
      : crumbLink(deliveryHref(attempt.id), 'Revisar entrega', 'clipboard-check'),
  )

/** A case that ran without a recording still has its result in the investigation. */
function unrecorded(attempt: AttemptView, item: CaseView, params: URLSearchParams) {
  const text = item.results.length
    ? 'O resultado e a sequência observada continuam na investigação.'
    : item.note || 'O caso não foi executado.'
  return `<div class="v2-proof">${links(attempt, params)}${pageTitle({ title: item.spec.title, subtitle: item.spec.id })}${blank(
    {
      icon: 'eye-off',
      title: 'Este caso não tem gravação.',
      text,
      actionHtml: v2Link({
        href: missionHref(attempt.id, item.spec.id, params),
        label: 'Ver resultado do caso',
      }),
    },
  )}</div>`
}

/** What tells this execution apart. The identifiers are in the block about the proof. */
function subtitle(attempt: AttemptView, item: CaseView, proof: Proof) {
  return [
    executionName(proof, item.status),
    `Versão ${proof.version}`,
    when(proof.started),
    ...(attempt.kind === 'retest' ? ['Reteste'] : []),
  ].join(' · ')
}

/** The difference in one sentence, then every check of this execution. */
function compared(item: CaseView, proof: Proof) {
  const { subject, expected, observed } = proof
  const differs = proof.status === 'failed'
  const evidence = { subject, expected, observed, matches: !differs }
  const finding =
    differs && item.status === 'failed'
      ? findingOf({ spec: item.spec, evidence, proof })
      : undefined
  const checks = item.spec.program
  return `<section class="v2-block v2-compared">${blockTitle('list-checks', 'Esperado e obtido')}${finding ? `<p class="v2-finding">${finding.detailHtml}</p>` : ''}${readingsTable(evidence, differs && item.status !== 'unknown', checks)}</section>`
}

/** The case of the address. Without one, the first failure or the first execution. */
function chosenCase(attempt: AttemptView, asked: string | null) {
  const cases = everyCase(attempt)
  if (asked !== null) return cases.find((item) => item.spec.id === asked)
  return (
    cases.find((item) => item.status === 'failed') ??
    cases.find((item) => item.results.length) ??
    cases[0]
  )
}

/** One execution of one case. An ID that does not belong to it is never replaced by another. */
export function missionProof(props: MissionProps) {
  const { params } = props
  const vault = vaultOf(props)
  const attempt = props.desk.attempt(props.id)
  const item = attempt && chosenCase(attempt, params.get('case'))
  if (!vault || !attempt || !item)
    return unavailable('Evidência indisponível', 'missions', 'Investigações')
  const all = vault.of(attempt.id)
  const own = all.filter((proof) => proof.caseId === item.spec.id)
  if (!own.length) return unrecorded(attempt, item, params)
  const asked = params.get('proof')
  const proof = asked === null ? mainProof(item, own) : own.find((entry) => entry.id === asked)
  if (!proof) return unavailable('Evidência indisponível', 'missions', 'Investigações')
  const current = onStage(proof, params.get('shot'))
  const title = pageTitle({
    title: item.spec.title,
    subtitle: subtitle(attempt, item, proof),
    actionsHtml: proofMark(proof, item.status),
  })
  const damaged = vault.damaged(attempt.id).includes(item.spec.id)
  const limit =
    item.status === 'unknown' && item.note
      ? notice('warn', item.note, { lead: 'Caso sem conclusão.' })
      : ''
  const detail = [
    comparisonBlock(props, attempt, proof),
    dataBlock(proof),
    requestsBlock(proof),
    aboutBlock(props, proof, item),
    others(attempt, item, all, params),
  ]
  return `<div class="v2-proof">${links(attempt, params)}${title}${rounds(own, proof, item.status, params)}${limit}${compared(item, proof)}${warnings(proof, own, item.status, damaged)}<div class="v2-theatre"><div>${theatre(proof, current, params)}</div>${stepsBlock(proof, current)}</div><div class="v2-stream">${detail.join('')}</div></div>`
}
