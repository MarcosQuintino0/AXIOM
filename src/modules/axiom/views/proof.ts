/** Evidence: the gallery of an investigation and the page of one execution. */
import {
  backLink,
  blank,
  crumbLink,
  esc,
  href,
  lucide,
  notice,
  pageTitle,
  sideBySide,
  trail,
  v2Link,
} from '../design/components.js'
import { gallery } from '../design/proof.js'
import { block, line } from '../design/v2-detail.js'
import { plural, when } from '../format.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import type { Proof } from '../proofs/model.js'
import { caseMark } from './mission-plan.js'
import { baseName, isOpen, missionHref, type MissionProps, unavailable } from './mission-shared.js'
import { executionName, identityNotice, salesOf } from './proof-identity.js'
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
  lastImage,
  mainProof,
  mediaHref,
  proofHref,
  proofMark,
  recorded,
  vaultOf,
  visuals,
} from './proof-shared.js'

function card(attempt: AttemptView, item: CaseView, proof: Proof, proofs: Proof[]) {
  const image = lastImage(proof)
  const runs = proofs.filter((entry) => entry.caseId === item.spec.id).length
  return {
    href: proofHref(attempt.id, item.spec.id),
    title: `${item.spec.id} · ${item.spec.title}`,
    detail: `${recorded(proof)} · ${plural(runs, 'execução', 'execuções')}`,
    image: image && mediaHref(attempt.id, image.id),
    video: visuals(proof).some((entry) => entry.kind === 'video'),
    markHtml: caseMark(item.status, isOpen(attempt)),
  }
}

const whyMissing = (item: CaseView) =>
  item.results.length
    ? 'O teste rodou, mas a execução não foi gravada.'
    : item.note || 'Não foi executado.'

/** The scenarios that have nothing to show, with the recorded reason and the way to the plan. */
function withoutProof(attempt: AttemptView, cases: CaseView[], total: number) {
  if (!cases.length) return ''
  const lines = cases.map((item) =>
    line({
      title: `${item.spec.id} · ${item.spec.title}`,
      lines: [{ text: whyMissing(item) }],
      markHtml: caseMark(item.status, false),
      href: missionHref(attempt.id, item.spec.id),
    }),
  )
  const plan = v2Link({
    href: '#plan',
    label: 'Ver plano de testes',
    icon: 'list-checks',
    kind: 'link',
  })
  return `<h3>Sem evidência</h3><p>${plural(cases.length, 'cenário ficou', 'cenários ficaram')} sem evidência, de ${total} no plano.</p>${lines.join('')}<div class="v2-actions">${plan}</div>`
}

/** A shortcut for each recorded case, then what has no evidence. Empty when it is turned off. */
export function proofsBlock(props: MissionProps, attempt: AttemptView) {
  const vault = vaultOf(props)
  const cases = everyCase(attempt)
  if (!vault || !cases.some((item) => item.results.length)) return ''
  const proofs = vault.of(attempt.id)
  const failed = cases.filter((item) => item.status === 'failed')
  const ordered = [...failed, ...cases.filter((item) => item.status !== 'failed')]
  const cards = ordered.flatMap((item) => {
    const proof = mainProof(item, proofs)
    return proof ? [card(attempt, item, proof, proofs)] : []
  })
  // While it runs, the other scenarios may still be executed.
  const missing = isOpen(attempt) ? [] : ordered.filter((item) => !mainProof(item, proofs))
  if (!cards.length && !missing.length) return ''
  const review = isOpen(attempt)
    ? ''
    : v2Link({
        href: deliveryHref(attempt.id),
        label: 'Revisar entrega',
        icon: 'clipboard-check',
        kind: 'soft',
      })
  return block(
    { id: 'proofs', icon: 'files', title: 'Evidências', asideHtml: review },
    cards.length ? gallery(cards) : '',
    withoutProof(attempt, missing, cases.length),
  )
}

/** Shortcut to the evidence of one case, beside its result. */
export function proofLink(props: MissionProps, attempt: AttemptView, item: CaseView) {
  const proof = mainProof(item, vaultOf(props)?.of(attempt.id) ?? [])
  if (!proof) return ''
  const link = v2Link({
    href: proofHref(attempt.id, item.spec.id),
    label: `Ver evidência · ${recorded(proof)}`,
    icon: 'circle-play',
    name: `Ver evidência de ${item.spec.id}, ${recorded(proof)}`,
  })
  return `<div class="v2-actions">${link}</div>`
}

function rounds(proofs: Proof[], current: Proof, status: CaseView['status']) {
  if (proofs.length < 2) return ''
  const item = (proof: Proof) =>
    `<a href="${esc(proofHref(proof.attempt, proof.caseId, { proof: proof.id }))}"${proof === current ? ' aria-current="true"' : ''}>${lucide(proof.reproduces ? 'rotate-ccw' : 'play', 15)}${esc(executionName(proof, status))}</a>`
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

function others(attempt: AttemptView, current: CaseView, proofs: Proof[]) {
  const rest = everyCase(attempt).filter((item) => item !== current && mainProof(item, proofs))
  if (!rest.length) return ''
  return block(
    { id: 'others', icon: 'list', title: 'Outros casos' },
    ...rest.map((item) =>
      line({
        title: `${item.spec.id} · ${item.spec.title}`,
        lines: [],
        markHtml: caseMark(item.status, isOpen(attempt)),
        href: proofHref(attempt.id, item.spec.id),
      }),
    ),
  )
}

const links = (attempt: AttemptView) =>
  trail(
    backLink(missionHref(attempt.id), 'Investigação'),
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
function unrecorded(attempt: AttemptView, item: CaseView) {
  const text = item.results.length
    ? 'O resultado e a sequência observada continuam na investigação.'
    : item.note || 'O caso não foi executado.'
  return `<div class="v2-proof">${links(attempt)}${pageTitle({ title: item.spec.title, subtitle: item.spec.id })}${blank(
    {
      icon: 'eye-off',
      title: 'Este caso não tem gravação.',
      text,
      actionHtml: v2Link({
        href: missionHref(attempt.id, item.spec.id),
        label: 'Ver resultado do caso',
      }),
    },
  )}</div>`
}

function subtitle(attempt: AttemptView, proof: Proof) {
  return [
    proof.caseId,
    ...[salesOf(proof)].filter(Boolean),
    `Versão ${proof.version}`,
    baseName(proof.base),
    proof.agent,
    when(proof.started),
    ...(attempt.kind === 'retest' ? ['Reteste'] : []),
  ].join(' · ')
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
  if (!own.length) return unrecorded(attempt, item)
  const asked = params.get('proof')
  const proof = asked === null ? mainProof(item, own) : own.find((entry) => entry.id === asked)
  if (!proof) return unavailable('Evidência indisponível', 'missions', 'Investigações')
  const current = onStage(proof, params.get('shot'))
  const title = pageTitle({
    title: item.spec.title,
    subtitle: subtitle(attempt, proof),
    actionsHtml: proofMark(proof, item.status),
  })
  const damaged = vault.damaged(attempt.id).includes(item.spec.id)
  const compared = sideBySide(
    proof.expected,
    proof.observed,
    item.status !== 'unknown' && proof.status === 'failed',
  )
  const limit =
    item.status === 'unknown' && item.note
      ? notice('warn', item.note, { lead: 'Caso sem conclusão.' })
      : ''
  const detail = [
    comparisonBlock(props, attempt, proof),
    dataBlock(proof),
    requestsBlock(proof),
    aboutBlock(props, proof, item),
    others(attempt, item, all),
  ]
  return `<div class="v2-proof">${links(attempt)}${title}${rounds(own, proof, item.status)}${limit}${compared}${warnings(proof, own, item.status, damaged)}<div class="v2-theatre"><div>${theatre(proof, current)}</div>${stepsBlock(proof, current)}</div><div class="v2-stream">${detail.join('')}</div></div>`
}
