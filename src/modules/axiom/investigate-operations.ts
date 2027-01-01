/** Start, repeat and cancel investigations of a registered product, always by a click. */
import { href } from './design/html.js'
import type { Order } from './investigate/desk.js'
import { Refusal } from './missions/model.js'
import type { Request } from './operations.js'
import type { Workspace } from './workspace.js'
import { ticketText } from './zoho/ticket-text.js'

/** The whole ticket, read again when the last reading is old. */
async function ofTicket({ queue }: Workspace, id: string): Promise<Order> {
  await queue?.open(id)
  const details = queue?.detail(id).details
  if (!details)
    throw new Refusal(
      'O chamado ainda não foi lido por inteiro no Zoho. Atualize o chamado e tente de novo.',
    )
  const { code, title } = details
  return { request: ticketText(details), ticket: { id, code, title } }
}

/** The same request of a recorded investigation. One that came from a ticket reads it again. */
async function again(space: Workspace, id: string): Promise<Order | undefined> {
  const record = space.investigations?.read(id)?.record
  if (!record) return undefined
  const { ticket, request } = record
  return ticket && space.queue?.ticket(ticket.id) ? ofTicket(space, ticket.id) : { request, ticket }
}

function orderOf(space: Workspace, op: string, form: URLSearchParams) {
  const id = form.get('id') ?? ''
  if (op === 'investigate') return { request: form.get('request') ?? '' }
  if (op === 'investigate-ticket') return ofTicket(space, id)
  return op === 'investigate-again' ? again(space, id) : undefined
}

/** Address to open after the operation, or undefined when it is not available. */
export async function operateInvestigation(
  { center, space, form }: Request,
  op: string,
): Promise<string | undefined> {
  const { investigations } = space
  const id = form.get('id') ?? ''
  if (!investigations) return undefined
  if (op === 'investigate-cancel')
    return investigations.cancel(id) ? href('investigate-run', { id }) : undefined
  const order = await orderOf(space, op, form)
  if (!order) return undefined
  const started = investigations.start({ ...order, products: center.registry.list() })
  return href('investigate-run', { id: started })
}
