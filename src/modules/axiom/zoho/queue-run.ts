/** Runs the authorized checks of one real ticket, after a confirmation bound to its plan. */
import type { Stage } from '../analysis.js'
import { href } from '../design/html.js'
import { gapPrefix, matchedState } from '../journal.js'
import type { Request } from '../operations.js'
import { type Observation, verify } from '../probes.js'
import type { Job, Workspace } from '../workspace.js'
import { grantFile } from './check-grants.js'
import { type CheckPlan, isFresh, planOf } from './queue-plan.js'

/** Why a confirmed plan no longer holds, or empty. A pause may last longer than a reading. */
function lapseOf(space: Workspace, { ticket, confirmation }: CheckPlan) {
  const now = planOf(space, ticket.id)
  if (now.state !== 'ready' || now.plan.confirmation !== confirmation)
    return 'O chamado ou a autorização mudou depois da confirmação. Nada foi executado.'
  return isFresh(space, now.plan)
    ? ''
    : 'A leitura do Zoho ficou antiga antes da execução. Nada foi executado. Confirme de novo.'
}

/**
 * Two readings of each check between two readings of the version. A lab with another version is a
 * problem of the environment, so it never becomes a failure of the ticket.
 */
async function observe(space: Workspace, plan: CheckPlan, trail: string[], signal: AbortSignal) {
  const lapse = lapseOf(space, plan)
  if (lapse) {
    trail.push(lapse)
    return []
  }
  const { base, version, checks } = plan.grant
  const identified = async (moment: string) => {
    const [read] = await verify(base, [{ name: 'Versão do laboratório', ...version }], signal)
    trail.push(`Versão do laboratório ${moment} das verificações:`, ...(read?.steps ?? []))
    return read?.status === 'passed'
  }
  if (!(await identified('antes'))) {
    trail.push('O laboratório não confirmou a versão autorizada. Nenhuma verificação rodou.')
    return []
  }
  const observations = await verify(base, checks, signal)
  if (await identified('depois')) return observations
  trail.push('A versão não foi confirmada no fim. Os valores lidos não sustentam um parecer.')
  return observations.map((read): Observation => ({ ...read, status: 'unknown' }))
}

const originOf = ({ ticket, project, grant, confirmation }: CheckPlan) => [
  `Origem: ${ticket.code}, item ${ticket.id} do projeto ${project.id} no Zoho Sprints. Lido: ${ticket.readAt}.`,
  `Alvo: ${grant.base}, autorizado pelo operador no arquivo ${grantFile}.`,
  `Plano confirmado: ${confirmation}.`,
]

/** The verdict of the checks must never read as the approval of the ticket. */
const verdictLine = (text: string) =>
  text === 'Parecer: Aprovado' ? 'Parecer: Sem divergência nas verificações autorizadas' : text

function jobOf(space: Workspace, plan: CheckPlan): Job {
  const { ticket, grant, confirmation, gaps } = plan
  const trail: string[] = []
  let observed = 0
  const complete = ({ title, lines }: Stage, index: number): Stage => {
    if (index === 0) return { title, lines: [...lines, ...originOf(plan)] }
    // With observations this stage is read back as data, so nothing else may enter it.
    if (index === 4 && !observed) return { title, lines: [...lines, ...trail] }
    if (index !== 7) return { title, lines }
    const limits = gaps.map((gap) => gapPrefix + gap)
    return { title, lines: [...lines.map(verdictLine), ...trail, ...limits] }
  }
  return {
    ticket: {
      id: ticket.id,
      title: `${ticket.code} · ${ticket.title}`,
      // The history outlives the Zoho link, so it keeps the identity and not the private text.
      description: 'Não copiada para este registro. Leia no chamado.',
      acceptanceCriteria: grant.criteria,
    },
    scope: {
      id: ticket.id,
      version: grant.version.expected,
      changes: [],
      coverage: [],
      probes: grant.checks,
    },
    client: 'local',
    signature: confirmation,
    async observe(signal) {
      const observations = await observe(space, plan, trail, signal)
      observed = observations.length
      return observations
    },
    complete,
    outcome: (result) => (result === 'passed' ? matchedState : result),
  }
}

const readingsOf = ({ queue }: Workspace, id: string) => [queue?.reading, queue?.detail(id).details]

/**
 * Asks Zoho again. The queue skips a request made moments after another one and keeps what it had,
 * so only new answers count. Their dates would not tell a skipped reading from a real one.
 */
async function reread(space: Workspace, id: string) {
  const before = readingsOf(space, id)
  await space.queue?.refresh()
  await space.queue?.open(id, true)
  return readingsOf(space, id).every((reading, at) => reading !== before[at])
}

/** Reads the ticket again and returns the plan to run, or the reason to run nothing. */
async function confirmedPlan(space: Workspace, id: string, confirmation: string) {
  const renewed = await reread(space, id)
  const ready = planOf(space, id)
  if (ready.state === 'blocked') return ready.reason
  if (ready.plan.confirmation !== confirmation)
    return 'O chamado ou a autorização mudou. Confira o plano atual e confirme de novo.'
  if (!renewed)
    return 'O Zoho foi consultado há pouco e não foi relido agora. Nada foi executado. Aguarde 10 segundos e confirme de novo.'
  if (!isFresh(space, ready.plan))
    return 'A leitura do Zoho está antiga. Atualize o chamado e confirme de novo.'
  return ready.plan
}

/**
 * Answers the confirmation form. Only the ticket and the confirmation are read from it. Target,
 * version and checks always come from the server.
 */
export async function verifyTicket({ space, form, center }: Request) {
  const id = form.get('ticket') ?? ''
  if (!space.queue?.ticket(id)) return undefined
  const refuse = (text: string) => href('ticket', { id, notice: center.tell('warn', text) })
  if (form.get('confirmed') !== '1')
    return refuse('Marque a confirmação antes de executar. Nada foi executado.')
  const plan = await confirmedPlan(space, id, form.get('confirmation') ?? '')
  if (typeof plan === 'string') return refuse(plan)
  const run = space.begin(jobOf(space, plan))
  return run
    ? href('flow', { id: run })
    : refuse('Há outra leitura ou execução em andamento. Aguarde e confirme de novo.')
}
