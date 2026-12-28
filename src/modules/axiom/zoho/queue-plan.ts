/**
 * Decides whether a ticket of the queue may be checked in the local lab, and with which plan. The
 * page, the confirmation and the moment before the first request all ask the same question here.
 */
import { digest } from '../../../core/shared/hash.js'
import type { Product } from '../products.js'
import type { Workspace } from '../workspace.js'
import { type Board, isNonconformity, type TicketDetails } from './board-model.js'
import { type CheckGrant, grantFile, grantSample, readGrant } from './check-grants.js'
import { countsOf, gapsOf } from './ticket-context.js'

/** Oldest reading of Zoho that still supports a confirmation. */
const freshFor = 2 * 60_000

export interface CheckPlan {
  ticket: TicketDetails
  project: Board['project']
  grant: CheckGrant
  /** SHA-256 of everything that the person confirms. Any change makes another plan. */
  confirmation: string
  /** What this check cannot answer, in words for a person. */
  gaps: string[]
}
export type Readiness =
  | { state: 'ready'; plan: CheckPlan }
  | {
      state: 'blocked'
      reason: string
      /** Start of the authorization file, when it is the only thing missing. */
      sample?: string
    }

interface Current {
  board: Board
  details: TicketDetails
}

const blocked = (reason: string) => ({ state: 'blocked' as const, reason })

function connectionProblem({ queue, zoho, zohoPending }: Workspace) {
  if (zohoPending || zoho?.status().state !== 'connected')
    return 'A conexão com o Zoho precisa ser confirmada em Integrações.'
  return queue?.problem ? 'A última leitura da fila falhou. Atualize o chamado.' : ''
}

/** The ticket as the last reading showed it, or the reason why it cannot be used. */
function currentTicket(space: Workspace, id: string): Current | string {
  const { queue } = space
  const board = queue?.board
  if (!queue || !board) return 'Este produto não tem uma Fila de QA configurada.'
  const problem = connectionProblem(space)
  if (problem) return problem
  if (!queue.ticket(id)) return 'Este chamado não está na Fila de QA.'
  const { details, problem: failed } = queue.detail(id)
  if (!details || failed) return 'Falta uma leitura completa do chamado.'
  const columns = [board.backlog.id, board.active.id]
  if (!columns.includes(details.status.id)) return 'Este chamado saiu das colunas de QA.'
  return { board, details }
}

function mismatch(grant: CheckGrant, { board, details }: Current, { base }: Product) {
  if (grant.project !== board.project.id)
    return 'A autorização é de outro projeto do Zoho. Nada será executado.'
  if (grant.number !== details.number)
    return 'O número do chamado não é o da autorização. Nada será executado.'
  if (grant.base !== base)
    return 'O laboratório da autorização não é o cadastrado no produto. Nada será executado.'
  return ''
}

function gapsFor(details: TicketDetails, grant: CheckGrant) {
  const open = countsOf(details).children.openNonconformities
  return [
    'As verificações leem só campos de respostas GET. Tela, gravação e permissões ficam de fora.',
    'O operador declarou os critérios. A AXIOM não comprova que eles cobrem o chamado inteiro.',
    'A liberação informada no Zoho não foi comparada com a versão do laboratório.',
    ...grant.uncovered.map((text) => `Sem verificação: ${text}`),
    ...(open ? [`Não conformidades que parecem abertas e não foram verificadas: ${open}.`] : []),
    ...gapsOf(details),
  ]
}

/** Each nonconformity by identity, since one may close while another opens and the count stays. */
const nonconformitiesOf = ({ children }: TicketDetails) =>
  children
    .filter(isNonconformity)
    .map(({ id, title, status }) => JSON.stringify([id, title, status.id]))
    .toSorted()

/** The texts of the ticket only detect a change. None of them chooses what runs. */
function confirmationOf(product: Product, { board, details }: Current, grant: CheckGrant) {
  const { id, number, title, description } = details
  const source = [board.team.id, board.project.id, board.sprint, id, number, title, description]
  const unanswered = [gapsFor(details, grant), nonconformitiesOf(details)]
  return digest(JSON.stringify([product.id, product.base, source, grant, unanswered]))
}

/** The current plan, or why there is none. It reads the local file and never asks Zoho. */
export function planOf(space: Workspace, id: string): Readiness {
  const { product, options } = space
  if (!product || options.demo) return blocked('Só um produto cadastrado tem chamados reais.')
  const current = currentTicket(space, id)
  if (typeof current === 'string') return blocked(current)
  if (!product.base)
    return blocked(
      'Este produto não tem laboratório local cadastrado. Sem ele, a AXIOM ainda não executa a investigação de chamados reais neste produto.',
    )
  const { board, details } = current
  const reading = readGrant(options.folder, product.id, id)
  if (reading.state === 'damaged')
    return blocked(`O arquivo ${grantFile} tem um erro e foi recusado por inteiro.`)
  if (reading.state === 'missing') {
    const { base } = product
    const place = { project: board.project.id, base, item: id, number: details.number }
    return {
      ...blocked(`Falta autorizar as verificações deste chamado no arquivo ${grantFile}.`),
      sample: grantSample(product.id, place),
    }
  }
  const { grant } = reading
  const problem = mismatch(grant, current, product)
  if (problem) return blocked(problem)
  const confirmation = confirmationOf(product, current, grant)
  const plan = { ticket: details, project: board.project, grant, confirmation }
  return { state: 'ready', plan: { ...plan, gaps: gapsFor(details, grant) } }
}

/**
 * Whether both readings behind a plan are recent. A date that cannot be read, or that is in the
 * future because the clock moved, proves nothing.
 */
export function isFresh({ queue }: Workspace, { ticket }: CheckPlan, now = Date.now()) {
  const dates = [queue?.reading?.readAt ?? '', ticket.readAt]
  return dates.every((date) => {
    const age = now - Date.parse(date)
    return age >= 0 && age <= freshFor
  })
}
