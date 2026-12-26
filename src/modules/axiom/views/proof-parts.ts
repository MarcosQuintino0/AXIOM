/** Blocks of the evidence page: stage, steps, data, requests, comparison and origin. */
import { blank, code, esc, href, v2Form, v2Link } from '../design/components.js'
import { type Change, changes, exchange, film, moments, stage } from '../design/proof.js'
import { block } from '../design/v2-detail.js'
import { when } from '../format.js'
import type { AttemptView, CaseSpec, CaseView } from '../missions/model.js'
import { money } from '../missions/money.js'
import { sameTest } from '../missions/pending-findings.js'
import type { Proof, ProofMedia, ProofStep, SaleState } from '../proofs/model.js'
import { stepFacts } from '../proofs/steps.js'
import { saleName, saleText } from './case-readings.js'
import { readingsTable, stepLabel } from './case-sheet.js'
import { baseName, type MissionProps } from './mission-shared.js'
import {
  everyCase,
  lastImage,
  mediaHref,
  proofHref,
  proofMark,
  roundName,
  vaultOf,
  visuals,
} from './proof-shared.js'

const states = {
  expired: 'O prazo de guarda das imagens terminou.',
  removed: 'As imagens foram apagadas a pedido de uma pessoa.',
  damaged: 'Um arquivo mudou depois da gravação e não é mostrado.',
}

/** Why there is nothing on the stage, from the state of the files. */
function absence({ media }: Proof) {
  const lost = media.filter((item) => item.kind !== 'trace').map((item) => item.state)
  const reasons = [...new Set(lost)].flatMap((state) =>
    state === 'available' ? [] : [states[state]],
  )
  return blank({
    icon: 'eye-off',
    title: 'Sem vídeo ou imagem desta execução.',
    text: [...reasons, 'Os passos e os dados continuam nesta página.'].join(' '),
  })
}

/** What is on the stage: the asked file, otherwise the recording or the first image. */
export function onStage(proof: Proof, asked: string | null) {
  const items = visuals(proof)
  return items.find((item) => item.id === asked) ?? items[0]
}

/** Address of one image or video on the stage of its own execution. */
const shotHref = (proof: Proof, item: ProofMedia, params?: URLSearchParams) =>
  proofHref(proof.attempt, proof.caseId, { proof: proof.id, shot: item.id }, params) + '#stage'

/** Everything that was recorded in one execution, as links to the stage. */
export function mediaStrip(proof: Proof, current?: ProofMedia, params?: URLSearchParams) {
  const last = lastImage(proof)
  const frames = visuals(proof).map((item) => {
    const image = item.kind === 'video' ? last : item
    return {
      href: shotHref(proof, item, params),
      label: item.label,
      video: item.kind === 'video',
      image: image && mediaHref(proof.attempt, image.id),
      current: item === current,
    }
  })
  return frames.length ? film(frames) : ''
}

/** The player or image, with the way to every other one. */
export function theatre(proof: Proof, current: ProofMedia | undefined, params?: URLSearchParams) {
  if (!current) return absence(proof)
  const items = visuals(proof)
  const open = (item: ProofMedia | undefined) => item && shotHref(proof, item, params)
  const image = lastImage(proof)
  const poster = image && mediaHref(proof.attempt, image.id)
  const at = items.indexOf(current)
  const picture = stage({
    media: {
      kind: current.kind === 'video' ? 'video' : 'image',
      src: mediaHref(proof.attempt, current.id),
      label: current.label,
      width: current.width,
      height: current.height,
      poster,
    },
    previous: open(items[at - 1]),
    next: open(items[at + 1]),
    download: mediaHref(proof.attempt, current.id, true),
  })
  return picture + (items.length > 1 ? mediaStrip(proof, current, params) : '')
}

function stepNotes({ origin, shown }: ProofStep) {
  if (origin === 'recovered')
    return ['Já tinha acontecido antes da retomada. Foi lido, sem novo envio.']
  return origin === 'performed' && !shown ? ['Executado pelo laboratório, sem clique na tela.'] : []
}

/** Only the balance starts with a sale. A text of the test is never changed. */
const factText = (text: string) => text.replace(/^Saldo de V-(\d+)/, 'Saldo da venda nº $1')

/** What had to exist before, and every step. The times only work while the video is on stage. */
export function stepsBlock(proof: Proof, current: ProofMedia | undefined) {
  const timed = current?.kind === 'video'
  const items = proof.steps.map((step) => ({
    label: stepLabel(step),
    notes: [...stepFacts(step).map(factText), ...stepNotes(step)],
    at: timed ? step.videoMs : undefined,
  }))
  const before = proof.preparation.map((text) => `<li>${esc(saleText(text))}</li>`).join('')
  // The recording has the approximate start of each step, and never the moment of a failure.
  const times = items.some(({ at }) => at !== undefined)
    ? '<p class="v2-quiet">Os tempos são aproximados. Eles marcam os passos, não o instante da falha.</p>'
    : ''
  return block(
    { id: 'steps', icon: 'list-checks', title: 'Passos' },
    before && `<h3>Antes de começar</h3><ul>${before}</ul><h3>O que foi feito</h3>`,
    items.length ? moments(items) + times : '<p>Nenhum passo registrado.</p>',
  )
}

const amounts = (items: { cents: number }[]) =>
  items.length ? `${items.length} (${items.map((item) => money(item.cents)).join(', ')})` : '0'

/** The fields of a sale that a person compares. */
function readable(sale: SaleState): [name: string, value: string][] {
  return [
    ['Situação', sale.state === 'paid' ? 'Paga' : 'Cancelada'],
    ['Valor', money(sale.cents)],
    ['Data', sale.date.split('-').reverse().join('/')],
    ['Parcelas', sale.installments.map(money).join(', ')],
    ['Estornos', amounts(sale.refunds)],
    ['Movimentos', amounts(sale.movements)],
    ['Comprovantes', String(sale.receipts.length)],
    ['Observação', sale.note || 'Vazia'],
  ]
}

function saleChanges(before: SaleState | undefined, after: SaleState) {
  const old = new Map(before && readable(before))
  const items = readable(after).map(([name, value]): Change => ({
    name,
    before: old.get(name) ?? 'Não existia',
    after: value,
  }))
  const same = items.filter((item) => item.before === item.after)
  return changes(
    saleName(after.id),
    items.filter((item) => item.before !== item.after),
    same.map(({ name, after: value }) => `${name.toLowerCase()} ${value}`).join(', '),
  )
}

/**
 * First and last reading of each sale during the steps that write. A sale created by the test
 * starts when it was created, unless nothing else happened to it.
 */
function readings({ steps }: Proof) {
  const sales = new Map<string, { first: SaleState | undefined; last: SaleState; made: boolean }>()
  for (const { before, after, origin } of steps) {
    if (origin === 'read') continue
    for (const sale of after) {
      const known = sales.get(sale.id)
      const old = before.find((item) => item.id === sale.id)
      sales.set(sale.id, {
        first: known ? (known.first ?? known.last) : old,
        last: sale,
        made: known ? known.made : !old,
      })
    }
  }
  return [...sales.values()]
}

/** What the test changed in each sale. */
export function dataBlock(proof: Proof) {
  const sales = readings(proof)
  if (!sales.length) return ''
  const made = sales.some((item) => item.made && item.first)
  const start = made ? ' "Antes" é a venda logo depois de criada para o teste.' : ''
  return block(
    { id: 'data', icon: 'database', title: 'Dados antes e depois' },
    ...sales.map(({ first, last }) => saleChanges(first, last)),
    `<p class="v2-quiet">Lidos do laboratório, e não da tela.${start}</p>`,
  )
}

/** Every request that the page of the product made, in the order of the steps. */
export function requestsBlock({ steps }: Proof) {
  const calls = steps.flatMap(({ index, label, exchanges }) =>
    exchanges.map((call, at) => {
      const item = exchange({
        id: `call-${index}-${at}`,
        title: `${call.method} ${call.path}`,
        detail: `${call.status}, ${call.ms} ms`,
        request: call.request,
        response: call.response,
      })
      return at ? item : `<h3>${esc(stepLabel({ label }))}</h3>${item}`
    }),
  )
  return block(
    { id: 'requests', icon: 'arrow-right-left', title: 'Requisições' },
    ...(calls.length ? calls : ['<p>Nenhuma requisição foi guardada nesta execução.</p>']),
  )
}

interface Pair {
  before: Proof
  after: Proof
  retest: string
}

/** Cases of the catalog have no program, so only their ID tells one from another. */
const repeats = (left: CaseSpec, right: CaseSpec) =>
  sameTest(left, right) && (left.program !== undefined || left.id === right.id)

/**
 * The execution of the same test in the other attempt. The number of a case is not enough: a
 * finding of the reviewer enters the plan of the retest with another one. In the origin, the
 * failure comes first, because it is what the retest repeats.
 */
function counterpart(proofs: Proof[], spec: CaseSpec, other: AttemptView, isOrigin: boolean) {
  const cases = everyCase(other).filter((item) => repeats(item.spec, spec))
  const planned = cases.filter((item) => item.spec.id === spec.id && other.cases.includes(item))
  const failed = isOrigin ? cases.filter((item) => item.status === 'failed') : []
  const first = failed.filter((item) => planned.includes(item))
  for (const item of [...first, ...failed, ...planned, ...cases]) {
    // The review of a planned case is another check. The own cases of the reviewer have only it.
    const role = other.cases.includes(item) ? 'executor' : 'reviewer'
    const own = proofs.filter(
      (proof) => proof.caseId === item.spec.id && proof.state === 'complete' && proof.role === role,
    )
    const found = own.findLast((proof) => proof.status === 'failed') ?? own.at(-1)
    if (found) return found
  }
  return undefined
}

function retestOf({ desk }: MissionProps, attempt: AttemptView) {
  return attempt.kind === 'retest'
    ? attempt
    : desk.ticket(attempt.ticket)?.attempts.find((item) => item.origin === attempt.id)
}

/** The same test in the attempt that failed and in the retest, when both were recorded. */
function pairOf(props: MissionProps, attempt: AttemptView, proof: Proof): Pair | undefined {
  const retest = retestOf(props, attempt)
  if (!retest || proof.state !== 'complete') return
  const isRetest = attempt === retest
  const elsewhere = isRetest ? props.desk.attempt(retest.origin) : props.desk.attempt(retest.id)
  const spec = everyCase(attempt).find((item) => item.spec.id === proof.caseId)?.spec
  if (!elsewhere || !spec) return
  const other = counterpart(vaultOf(props)?.of(elsewhere.id) ?? [], spec, elsewhere, isRetest)
  if (!other) return
  return isRetest
    ? { before: other, after: proof, retest: retest.id }
    : { before: proof, after: other, retest: retest.id }
}

function side(props: MissionProps, title: string, proof: Proof, here: Proof) {
  const owner = props.desk.attempt(proof.attempt)
  const found = owner && everyCase(owner).find((item) => item.spec.id === proof.caseId)
  const image = lastImage(proof)
  const picture = image
    ? `<img src="${esc(mediaHref(proof.attempt, image.id))}" alt="${esc(`${title}: ${image.label}`)}" loading="lazy">`
    : '<p class="v2-quiet">Sem imagem desta execução.</p>'
  const link =
    proof === here
      ? '<small>Esta página</small>'
      : v2Link({
          href: proofHref(proof.attempt, proof.caseId, { proof: proof.id }),
          label: 'Abrir esta prova',
          icon: 'arrow-right',
          kind: 'link',
        })
  const status = found?.status
  const colored = status !== 'unknown' && proof.status === 'failed'
  const table = readingsTable(
    { ...proof, matches: proof.status !== 'failed' },
    colored,
    found?.spec.program,
  )
  return `<div><h3>${esc(title)} · versão ${esc(proof.version)}</h3>${proofMark(proof, status)}${picture}${table}${link}</div>`
}

/** Before and after the correction, side by side. */
export function comparisonBlock(props: MissionProps, attempt: AttemptView, proof: Proof) {
  const pair = pairOf(props, attempt, proof)
  if (!pair) return ''
  // Two numbers for the same test are told, so that the person does not see two tests.
  const renamed = pair.before.caseId !== pair.after.caseId
  const number = ({ caseId }: Proof) => (renamed ? ` · ${caseId}` : '')
  return block(
    {
      id: 'comparison',
      icon: 'git-compare',
      title: 'Antes e depois da correção',
      asideHtml: v2Link({
        href: href('mission-retest', { id: pair.retest }),
        label: 'Ver o reteste',
        kind: 'link',
      }),
    },
    `<div class="v2-pair">${side(props, `Antes${number(pair.before)}`, pair.before, proof)}${side(props, `Reteste${number(pair.after)}`, pair.after, proof)}</div>`,
  )
}

/** Where it came from, how long it stays and what is never recorded. */
export function aboutBlock({ key }: MissionProps, proof: Proof, { spec, status }: CaseView) {
  const facts: [string, string][] = [
    ['Caso', esc(proof.caseId)],
    ['Versão', esc(proof.version)],
    ['Ambiente', esc(`${baseName(proof.base)}, instalação ${proof.generation}`)],
    ['Quem executou', esc(proof.agent)],
    ['Quando', esc(when(proof.started))],
    ['Execução', esc(`${roundName(proof, status)}, rodada ${proof.round}`)],
    ['Registro verificado', esc(proof.subject || 'Não informado')],
    ['Regra', esc(spec.rule || 'Não informada')],
    ['Imagens guardadas até', esc(when(proof.expires))],
    [
      'Assinatura',
      proof.evidenceDigest ? code(proof.evidenceDigest.slice(0, 16)) : 'Sem resultado',
    ],
  ]
  const trace = proof.media.find((item) => item.kind === 'trace' && item.state === 'available')
  const download = trace
    ? v2Link({
        href: mediaHref(proof.attempt, trace.id, true),
        label: 'Baixar registro da captura',
        icon: 'arrow-down-to-line',
        kind: 'link',
      })
    : ''
  const notes = proof.notes.map(
    ({ time, text }) =>
      `<li><span class="v2-literal">${esc(text)}</span><small>${esc(when(time))}</small></li>`,
  )
  const form = v2Form({
    csrf: key,
    op: 'proof-annotate',
    id: proof.attempt,
    label: 'Salvar anotação',
    icon: 'pen-line',
    fields: { proof: proof.id, case: proof.caseId },
    bodyHtml:
      '<label>Anotação sobre esta prova<textarea name="text" rows="2" maxlength="500" required></textarea></label>',
  })
  return block(
    { id: 'about', icon: 'shield-check', title: 'Origem e privacidade' },
    `<dl class="v2-about">${facts.map(([name, html]) => `<div><dt>${name}</dt><dd>${html}</dd></div>`).join('')}</dl>`,
    '<p>Os dados são sintéticos, do Mercado Demo. Senhas, chaves e cabeçalhos não são gravados. Tudo fica neste computador.</p>',
    download,
    `<div class="v2-note-form">${form}${notes.length ? `<ul class="v2-sent" aria-label="Anotações">${notes.join('')}</ul>` : ''}</div>`,
  )
}
