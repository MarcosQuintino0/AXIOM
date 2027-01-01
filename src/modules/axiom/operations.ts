import type { Center } from './center.js'
import { operateCoverage } from './coverage-operations.js'
import type { FailureLab } from './failure-lab/lab.js'
import { draftFrom } from './inbox.js'
import { operateInvestigation } from './investigate-operations.js'
import { returnedTo } from './list-place.js'
import { operateMission } from './mission-operations.js'
import { Refusal } from './missions/model.js'
import { isProofOperation, operateProof } from './proof-operations.js'
import { requestNote, undoNote } from './release-notes.js'
import type { Workspace } from './workspace.js'
import { operateZoho } from './zoho-operations.js'

export interface Request {
  center: Center
  space: Workspace
  form: URLSearchParams
  /** Query of the page that sent the form, so that the person returns to it. */
  back: string
}
type Operation = (request: Request) => Promise<string | undefined> | string | undefined

const flow = (id: string) => '?view=flow&id=' + encodeURIComponent(id)
const field = (form: URLSearchParams, name: string) => form.get(name) ?? ''

function withNotice(query: string, id: string) {
  const params = new URLSearchParams(query)
  params.set('notice', id)
  return '?' + params.toString()
}
const owned = (space: Workspace) => {
  if (!space.product) throw new Error('Este produto não aceita mudança por aqui.')
  return space.product
}

const control: Operation = ({ space, form }) => {
  const id = field(form, 'id')
  return space.journal.read(id) && space.control(id, field(form, 'op')) ? flow(id) : undefined
}
const note: Operation = ({ space, form }) => {
  const id = field(form, 'id')
  const text = field(form, 'note').replaceAll('\r\n', '\n').trim()
  if (space.journal.read(id)?.stages.length !== 8 || !text || text.length > 4000) return
  space.journal.note(id, text)
  return flow(id)
}
const start: Operation = ({ space, form }) => {
  if (form.get('snapshot') !== space.updated) return
  const run = space.launch(field(form, 'id'), field(form, 'client'))
  return run ? flow(run) : undefined
}
const connect: Operation = async ({ center, space, form }) => {
  const product = center.registry.connect(owned(space).id, {
    name: field(form, 'name')
      .trim()
      .replace(/^https:\/\/git(?:hub|lab)\.com\//, '')
      .replace(/\.git$/, ''),
    host: field(form, 'host'),
    role: field(form, 'role'),
    folder: field(form, 'folder'),
  })
  await center.update(product)
  return withNotice('view=repos', center.tell('pass', 'Repositório salvo.'))
}
const disconnect: Operation = async ({ center, space, form }) => {
  const product = center.registry.disconnect(owned(space).id, field(form, 'name'))
  await center.update(product)
  return withNotice('view=repos', center.tell('pass', 'Repositório retirado deste produto.'))
}
const guard: Operation = async ({ center, space, form }) => {
  const name = field(form, 'name')
  const found = owned(space).repositories.find((item) => item.name === name)
  if (!found?.folder) throw new Error('Informe a pasta local antes de usar a trava.')
  const choice = (key: string) => (form.get(key) === 'allowed' ? 'allowed' : 'blocked')
  await center.gate.apply(found.folder, { commit: choice('commit'), push: choice('push') })
  const back = 'view=permissions&name=' + encodeURIComponent(name)
  return withNotice(back, center.tell('pass', 'Permissões aplicadas e conferidas no Git.'))
}

type FailureOperation = (lab: FailureLab, id: string) => string
const failure = (id: string) => '?view=failure&id=' + encodeURIComponent(id)
/** Runs and investigations of the synthetic automation. A refusal becomes a notice. */
const failureOperations: ReadonlyMap<string, FailureOperation> = new Map<string, FailureOperation>([
  [
    'failure-run',
    (lab) => {
      lab.execute()
      return '?view=home'
    },
  ],
  ['failure-investigate', (lab, id) => failure(lab.investigate(id))],
  [
    'failure-reviewed',
    (lab, id) => {
      lab.review(id)
      return failure(id)
    },
  ],
  [
    'failure-cancel',
    (lab, id) => {
      lab.cancel(id)
      return failure(id)
    },
  ],
])

const operations: ReadonlyMap<string, Operation> = new Map<string, Operation>([
  [
    'sync',
    async ({ space, back }) => {
      await space.sync()
      return '?' + (back || 'view=activities')
    },
  ],
  ['start', start],
  ['note', note],
  ['pause', control],
  ['resume', control],
  ['cancel', control],
  ['approve', control],
  ['arrive', ({ space, form }) => '?view=ticket&id=' + space.arrive(draftFrom(form))],
  [
    'finish-ticket',
    ({ space, form }) => (space.finishTicket(field(form, 'id')) ? '?view=activities' : undefined),
  ],
  [
    'product-add',
    ({ center, form }) => {
      const { id } = center.add({ name: field(form, 'name'), base: field(form, 'base') })
      return `/p/${id}/?view=repos`
    },
  ],
  ['repo-connect', connect],
  ['repo-disconnect', disconnect],
  ['guard', guard],
  [
    'release-request',
    ({ space, form }) => requestNote(space, field(form, 'id'), field(form, 'kind')),
  ],
  ['release-undo', ({ space, form }) => undoNote(space, field(form, 'id'))],
])
const explained = new Set(['arrive', 'product-add', 'repo-connect', 'repo-disconnect', 'guard'])
/** What the simulation also accepts: it belongs to no product, or only keeps a local request. */
const common = new Set(['sync', 'product-add', 'release-request', 'release-undo'])

/** Operations that live in their own file, by the start of their name. */
const families = new Map([
  ['zoho-', operateZoho],
  ['coverage-', operateCoverage],
  ['investigate', operateInvestigation],
])

function apply(request: Request, op: string) {
  const { desk, failures } = request.space.options
  if (isProofOperation(op)) return desk && operateProof(desk, request.form)
  if (op.startsWith('mission-')) return desk && operateMission(desk, request.form)
  if (op.startsWith('failure-'))
    return failures && failureOperations.get(op)?.(failures, field(request.form, 'id'))
  return desk && !common.has(op) ? undefined : operations.get(op)?.(request)
}

function run(request: Request, op: string) {
  const own = [...families].find(([prefix]) => op.startsWith(prefix))?.[1]
  return own ? own(request, op) : apply(request, op)
}

/** Address to open after the operation, or undefined when it is not available. */
export async function operate(request: Request) {
  const { center, form, back } = request
  const op = field(form, 'op')
  try {
    const target = await run(request, op)
    return target && returnedTo(target, back)
  } catch (error) {
    const known = error instanceof Refusal || (error instanceof Error && explained.has(op))
    if (!known) throw error
    return withNotice(back, center.tell('warn', error.message, form))
  }
}
