import { href } from './design/html.js'
import type { Request } from './operations.js'
import type { Workspace } from './workspace.js'
import { operateGallery } from './zoho/gallery-operations.js'
import type { ZohoLink } from './zoho/link.js'
import { safeFailure } from './zoho/link-failure.js'
import type { QaQueue } from './zoho/qa-queue.js'
import { investigateQueueTicket, verifyTicket } from './zoho/queue-run.js'

interface Call {
  link: ZohoLink
  queue: QaQueue | undefined
  gallery: Workspace['gallery']
  form: URLSearchParams
}
/** Message for the person, or undefined when the page that sent the form is old. */
type Action = (call: Call) => Promise<string | undefined>

const fieldOf = (form: URLSearchParams) => (name: string) => form.get(name)?.trim() ?? ''

/** Body only. Never pass this form to a notice, URL, agent or persistence layer. */
const connect: Action = async ({ link, queue, form }) => {
  const { state } = link.status()
  if (state !== 'off' && state !== 'error') return undefined
  const field = fieldOf(form)
  await link.connect({
    clientId: field('clientId'),
    clientSecret: field('clientSecret'),
    code: field('code'),
  })
  queue?.renew()
  if (!queue?.board)
    return 'Zoho Sprints conectado. A consulta às equipes funcionou. Agora escolha o quadro da Fila de QA.'
  return 'Zoho Sprints conectado. A Fila de QA será lida de novo.'
}

/** The tickets leave the memory first, so nothing survives a failure of the vault. */
const disconnect: Action = async ({ link, queue, gallery }) => {
  try {
    queue?.forget()
  } finally {
    await Promise.all([link.disconnect(), gallery?.forget()])
  }
  return 'Conexão removida deste produto neste computador, com o quadro e os chamados lidos.'
}

const step = (work: (queue: QaQueue, form: URLSearchParams) => Promise<boolean>, text: string) =>
  (async ({ link, queue, form }) => {
    if (!queue || !['connected', 'unverified'].includes(link.status().state)) return undefined
    return (await work(queue, form)) ? text : undefined
  }) satisfies Action

const actions: ReadonlyMap<string, Action> = new Map<string, Action>([
  ['zoho-connect', connect],
  [
    'zoho-test',
    async ({ link }) => {
      await link.test()
      return 'Acesso renovado e consulta às equipes confirmada.'
    },
  ],
  ['zoho-disconnect', disconnect],
  ['zoho-board-start', step((queue) => queue.begin(), 'Escolha o quadro da Fila de QA.')],
  [
    'zoho-board-team',
    step((queue, form) => queue.team(fieldOf(form)('team')), 'Equipe escolhida. Falta o projeto.'),
  ],
  [
    'zoho-board-project',
    step((queue, form) => {
      const field = fieldOf(form)
      return queue.project({ project: field('project'), item: field('item') })
    }, 'Quadro encontrado. Confira as colunas.'),
  ],
  [
    'zoho-board-columns',
    step((queue, form) => {
      const field = fieldOf(form)
      return queue.preview({
        backlog: field('backlog'),
        active: field('active'),
        workspace: field('workspace'),
      })
    }, 'Prévia pronta. Nada foi salvo ainda.'),
  ],
  [
    'zoho-board-save',
    step(
      async (queue, form) => queue.save(fieldOf(form)('confirmation')),
      'Fila de QA configurada. Ela já aparece no Painel.',
    ),
  ],
  [
    'zoho-board-cancel',
    step(async (queue) => {
      queue.cancel()
      return true
    }, 'Configuração cancelada. Nada mudou.'),
  ],
])

/** Only the product of the address may change its own link, and only after its first reading. */
const allowed = ({ product, zoho, zohoPending }: Workspace, form: URLSearchParams) =>
  product && !zohoPending && product.id === form.get('id') ? zoho : undefined

const refreshTicket = async (queue: QaQueue | undefined, id: string) => {
  if (!queue?.ticket(id)) return undefined
  await queue.open(id, true)
  return href('ticket', { id })
}

/** Both the address and the submitted product must match. Never reuse the original form. */
export async function operateZoho(request: Request, op: string) {
  const { space, form } = request
  const link = allowed(space, form)
  if (!link) return undefined
  const { queue } = space
  if (op.startsWith('zoho-media-')) return operateGallery(request, op)
  if (op === 'zoho-ticket') return refreshTicket(queue, form.get('ticket') ?? '')
  if (op === 'zoho-verify') return verifyTicket(request)
  if (op === 'zoho-investigate') return investigateQueueTicket(request)
  return change(request, link, op)
}

/** Images belong to one account and to one board, so they never outlive a change of either. */
async function dropGallery({ gallery }: Workspace, op: string, replaced: boolean) {
  if (op === 'zoho-connect') await gallery?.forget()
  if (op === 'zoho-board-save' && replaced) await gallery?.close()
}

async function change({ space, center, form }: Request, link: ZohoLink, op: string) {
  const { queue, gallery } = space
  const place = op.startsWith('zoho-board-') ? '#fila-qa' : ''
  const target = (id: string) => `${href('connections', { notice: id })}${place}`
  try {
    const previous = queue?.board
    const message = await actions.get(op)?.({ link, queue, form, gallery })
    if (message) await dropGallery(space, op, previous !== undefined)
    return message && target(center.tell('pass', message))
  } catch (error) {
    return target(center.tell('warn', safeFailure(error).message))
  } finally {
    for (const key of ['clientId', 'clientSecret', 'code']) form.delete(key)
  }
}
