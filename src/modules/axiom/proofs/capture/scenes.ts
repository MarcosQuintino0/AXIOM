/* What the browser does for each kind of step, always through the forms of the product. */
import type { LabOperation } from '../../missions/model.js'
import { money } from '../../missions/money.js'
import { type Batch, formOf, pathOf } from './gate.js'
import type { CaptureResult, Query, SaleRecords } from './model.js'
import { hiddenText, publicText } from './records.js'
import type { Caption, RunTag, Stage, Tone } from './stage.js'

/** Requests that one click of the product may send at the same time. */
const maxSimultaneous = 6

const dayOf = (date: string) => date.split('-').reverse().join('/')
const typedMoney = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Sentence that tells the person what the step does. */
export function labelOf(operations: readonly LabOperation[]): string {
  const [first] = operations
  if (!first) return 'Nenhuma ação'
  const together = operations.length > 1 ? `, ${operations.length} pedidos ao mesmo tempo` : ''
  if (first.kind === 'create-sale') {
    const installments = counted(first.installments, 'parcela', 'parcelas')
    return `Registrar uma venda de ${money(first.cents)} em ${installments}, data ${dayOf(first.date)}${together}`
  }
  const action = {
    'cancel-sale': 'Cancelar a',
    'edit-note': 'Salvar a observação da',
    'send-receipt': 'Enviar o comprovante da',
  }[first.kind]
  return `${action} venda ${first.sale}${together}`
}

/** Whether one click of the page is able to send exactly these operations. */
export function fitsPage(operations: readonly LabOperation[]): boolean {
  const [first] = operations
  if (!first || operations.length > maxSimultaneous) return false
  if (operations.length > 1 && first.kind !== 'cancel-sale') return false
  const same = (other: LabOperation) => other.kind === first.kind && pathOf(other) === pathOf(first)
  return operations.every(same)
}

/** Whether the page shows a mask in the place of the text that the test uses. */
export const hidesText = (operations: readonly LabOperation[]): boolean =>
  operations.some((item) => item.kind === 'edit-note' && publicText(item.note) !== item.note)

/** Outgoing movements by value, such as `1 movimento de −R$ 150`. */
function outgoing(records: SaleRecords): string[] {
  const values = records.movements.flatMap((item) => (item.cents < 0 ? [-item.cents] : []))
  return [...new Set(values)].map((cents) => {
    const count = values.filter((value) => value === cents).length
    return `${counted(count, 'movimento', 'movimentos')} de −${money(cents)}`
  })
}

/** Records exactly as they were read. A movement of the system is not money in a pocket. */
export function summaryOf(records: SaleRecords): Caption {
  const { refunds, receipts, state, balance, sale } = records
  const leaving = outgoing(records)
  const facts = [
    `Venda ${sale} ${state === 'paid' ? 'paga' : 'cancelada'}`,
    `saldo ${money(balance)}`,
    ...(refunds.length > 0
      ? [counted(refunds.length, 'solicitação de estorno', 'solicitações de estorno')]
      : []),
    ...leaving,
    ...(receipts.length > 0 ? [counted(receipts.length, 'comprovante', 'comprovantes')] : []),
  ]
  const text = facts.join(' · ')
  if (refunds.length === 0 && leaving.length === 0)
    return { text, detail: 'Registros lidos do sistema.' }
  return { text, detail: 'Registros do sistema. Crédito ao cliente não verificado.' }
}

/** What the system answered, while the page still shows the records from before the click. */
export function answerOf(accepted: number, sent: number, created: boolean): Caption {
  const requests = sent === 1 ? 'ao pedido' : `aos ${sent} pedidos`
  const text =
    accepted === sent
      ? `O sistema respondeu ${requests}`
      : `O sistema confirmou ${accepted} de ${counted(sent, 'pedido', 'pedidos')}`
  const detail = created
    ? 'Falta abrir a venda para conferir os registros.'
    : 'Registros ainda não atualizados: a tela mostra a venda como estava antes do clique.'
  return { text, detail, tone: accepted === sent ? 'neutral' : 'unsure' }
}

interface Scene {
  stage: Stage
  /** Identifies the execution in every caption. */
  tag: RunTag
  step: number
}

async function fill({ stage }: Scene, form: string, batch: Batch): Promise<void> {
  const [operation] = batch.operations
  if (!operation) return
  if (operation.kind === 'create-sale') {
    await stage.type(form, 'centavos', typedMoney(operation.cents))
    await stage.type(form, 'parcelas', String(operation.installments))
    await stage.type(form, 'data', dayOf(operation.date))
  } else if (operation.kind === 'edit-note')
    await stage.type(form, 'observacao', String(formOf(operation).observacao))
  else if (batch.operations.length > 1)
    await stage.type(form, 'pedidos', String(batch.operations.length))
}

/**
 * Fill the form of a step and click its button once. `read` gives the records after the effect.
 * The caller settles the batch, whatever happens here.
 */
export async function showWrite(
  scene: Scene,
  batch: Batch,
  read: () => Promise<SaleRecords | undefined>,
): Promise<void> {
  const { stage, tag, step } = scene
  const [operation] = batch.operations
  if (!operation) return
  const created = operation.kind === 'create-sale'
  // A new sale only prepares the data, so it needs less time on the screen.
  const [review, answer, records] = created ? [400, 900, 1000] : [900, 2200, 2300]
  await stage.caption(tag, { text: labelOf(batch.operations) })
  await stage.visit(created ? '/vendas/nova' : `/vendas/${operation.sale}`)
  const form = `form[data-acao="${pathOf(operation)}"]`
  await fill(scene, form, batch)
  await stage.shoot(step, 'before')
  await stage.read(review)
  await stage.click(`${form} button`)
  const accepted = await stage.answered()
  await stage.caption(tag, answerOf(accepted, batch.operations.length, created))
  await stage.shoot(step, 'answer')
  await stage.read(answer)
  // Without an answer the number of a new sale is unknown. An existing sale can still be read.
  if (accepted === 0 && created) return
  await stage.follow('#continuar')
  const found = await read()
  if (found) await stage.caption(tag, summaryOf(found))
  await stage.shoot(step, 'after')
  await stage.read(records)
}

/** Sentence of a reading that the page repeats. */
export const queryLabel = (query: Query): string =>
  query.kind === 'search'
    ? `Buscar vendas por "${publicText(query.text)}"`
    : `Filtrar vendas de ${dayOf(query.from)} a ${dayOf(query.to)}`

/** Whether a search uses a text that must not appear in the recording. */
export const hidesQuery = (query: Query): boolean =>
  query.kind === 'search' && publicText(query.text) === hiddenText

/** Type a search or a period in the list of sales. */
export async function showQuery({ stage, tag, step }: Scene, query: Query): Promise<void> {
  await stage.caption(tag, { text: queryLabel(query) })
  await stage.visit('/vendas')
  const form = query.kind === 'search' ? 'form:has([name=busca])' : 'form:has([name=de])'
  if (query.kind === 'search') await stage.type(form, 'busca', query.text)
  else {
    await stage.type(form, 'de', dayOf(query.from))
    await stage.type(form, 'ate', dayOf(query.to))
  }
  await stage.shoot(step, 'before')
  await stage.read(700)
  await stage.follow(`${form} button`)
  await stage.shoot(step, 'after')
  await stage.read(1900)
}

/** Open a sale only to read it. */
export async function showSale({ stage, tag, step }: Scene, records: SaleRecords): Promise<void> {
  await stage.caption(tag, summaryOf(records))
  await stage.visit(`/vendas/${records.sale}`)
  await stage.shoot(step, 'after')
  await stage.read(1900)
}

const short = (text: string) => (text.length > 110 ? `${text.slice(0, 109)}…` : text)
const verdicts: Readonly<Record<CaptureResult['status'], [string, Tone]>> = {
  passed: ['Resultado igual ao esperado', 'good'],
  failed: ['Resultado diferente do esperado', 'bad'],
  unknown: ['Sem conclusão', 'unsure'],
}

/**
 * Close the video with the comparison of the scenario over the last page. `together` tells the
 * simultaneous requests that the page sent, because its form is already back to one.
 */
export async function showResult(
  { stage, tag, step }: Scene,
  result: CaptureResult,
  together: string,
): Promise<void> {
  const [verdict, tone] = verdicts[result.status]
  const expected = short(publicText(result.expected))
  const observed = short(publicText(result.observed))
  const text = [verdict, together].filter(Boolean).join(' · ')
  await stage.caption(tag, {
    text,
    detail: `Esperado: ${expected}. Observado: ${observed}.`,
    tone,
  })
  await stage.shoot(step, 'result')
  await stage.read(4200)
}
