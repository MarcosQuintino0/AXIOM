/** Runs the authorized checks of one real ticket, after a confirmation bound to its plan. */
import type { Stage } from '../analysis.js'
import { createClaudeAgent } from '../claude-agent.js'
import { href } from '../design/html.js'
import { gapPrefix, matchedState } from '../journal.js'
import type { Request } from '../operations.js'
import { type Observation, verify } from '../probes.js'
import type { Job, Workspace } from '../workspace.js'
import { type AssistantGrant, grantFile } from './check-grants.js'
import { consentOf } from './queue-consent.js'
import { interruption, lapseOf, reread } from './queue-guard.js'
import { Inquiry } from './queue-inquiry.js'
import { type CheckPlan, isFresh, planOf } from './queue-plan.js'

/** What the person confirmed. With `assistant`, an agent chooses which checks are read. */
interface Confirmed {
  plan: CheckPlan
  confirmation: string
  assistant?: AssistantGrant
}
/** One execution. The trail explains what happened around the readings. */
interface Run extends Confirmed {
  space: Workspace
  trail: string[]
  inquiry: Inquiry | undefined
}

/**
 * Two readings of each check between two readings of the version. A lab with another version is a
 * problem of the environment, so it never becomes a failure of the ticket.
 */
async function observe({ space, plan, trail, inquiry }: Run, signal: AbortSignal) {
  const lapse = lapseOf(space, plan)
  if (lapse) {
    trail.push(lapse)
    return []
  }
  const { base, version, checks } = plan.grant
  let denied = false
  const permit = async () => {
    denied ||= inquiry
      ? !(await inquiry.permitted(signal))
      : Boolean(await interruption(space, plan))
    return !denied
  }
  const identified = async (moment: string) => {
    const [read] = await verify(
      base,
      [{ name: 'Versão do laboratório', ...version }],
      signal,
      permit,
    )
    trail.push(`Versão do laboratório ${moment} das verificações:`, ...(read?.steps ?? []))
    return read?.status === 'passed'
  }
  if (!(await identified('antes'))) {
    trail.push('O laboratório não confirmou a versão autorizada. Nenhuma verificação rodou.')
    return []
  }
  const observations = await (inquiry?.collect(signal) ?? verify(base, checks, signal, permit))
  const stopped = inquiry ? await interruption(space, plan) : ''
  if (stopped) trail.push(stopped)
  else if (await identified('depois')) return observations
  trail.push('A versão não foi confirmada no fim. Os valores lidos não sustentam um parecer.')
  return observations.map((read): Observation => ({ ...read, status: 'unknown' }))
}

const originOf = ({ plan: { ticket, project, grant }, confirmation, assistant }: Confirmed) => [
  `Origem: ${ticket.code}, item ${ticket.id} do projeto ${project.id} no Zoho Sprints. Lido: ${ticket.readAt}.`,
  `Alvo: ${grant.base}, autorizado pelo operador no arquivo ${grantFile}.`,
  `Plano confirmado: ${confirmation}.`,
  ...(assistant
    ? [
        `Investigação com IA autorizada, com até ${assistant.limit} de ${grant.checks.length} verificações.`,
        `Pedido autorizado para envio: ${assistant.request}`,
      ]
    : []),
]

/** The verdict of the checks must never read as the approval of the ticket. */
const verdictLine = (text: string) =>
  text === 'Parecer: Aprovado' ? 'Parecer: Sem divergência nas verificações autorizadas' : text

function finalLines({ plan, trail, inquiry }: Run, lines: string[]) {
  const opinion = inquiry?.opinion(lines) ?? lines
  const limits = [...plan.gaps, ...(inquiry?.gaps() ?? [])].map((gap) => gapPrefix + gap)
  return [...opinion.map(verdictLine), ...trail, ...limits]
}

function jobOf(space: Workspace, confirmed: Confirmed): Job {
  const { plan, confirmation, assistant } = confirmed
  const { ticket, grant } = plan
  const agent = space.options.agent ?? createClaudeAgent()
  const inquiry = assistant && new Inquiry(space, plan, assistant, agent)
  const run: Run = { ...confirmed, space, trail: [], inquiry }
  let observed = 0
  const complete = ({ title, lines }: Stage, index: number): Stage => {
    if (index === 0) return { title, lines: [...lines, ...originOf(confirmed)] }
    // With observations this stage is read back as data, so nothing else may enter it.
    if (index === 4 && !observed) return { title, lines: [...lines, ...run.trail] }
    return { title, lines: index === 7 ? finalLines(run, lines) : lines }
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
    client: assistant ? 'claude' : 'local',
    signature: confirmation,
    sampled: assistant !== undefined,
    async observe(signal) {
      const observations = await observe(run, signal)
      observed = observations.length
      return observations
    },
    complete,
    outcome(result) {
      const settled = inquiry?.settle(result) ?? result
      return settled === 'passed' ? matchedState : settled
    },
  }
}

/** The current plan with the confirmation of the chosen way to run it, or why it cannot run. */
function currentPlan(space: Workspace, id: string, assisted: boolean): Confirmed | string {
  const ready = planOf(space, id)
  if (ready.state === 'blocked') return ready.reason
  const { plan } = ready
  if (!assisted) return { plan, confirmation: plan.confirmation }
  const consent = consentOf(space, plan)
  if (consent.state !== 'ready') return `${consent.reason} Nada foi enviado nem executado.`
  return { plan, confirmation: consent.confirmation, assistant: consent.assistant }
}

/** Reads the ticket again and returns the plan to run, or the reason to run nothing. */
async function confirmedPlan(space: Workspace, form: URLSearchParams, assisted: boolean) {
  const id = form.get('ticket') ?? ''
  const renewed = await reread(space, id)
  const current = currentPlan(space, id, assisted)
  if (typeof current === 'string') return current
  if (current.confirmation !== form.get('confirmation'))
    return 'O chamado ou a autorização mudou. Confira o plano atual e confirme de novo.'
  if (!renewed)
    return 'O Zoho foi consultado há pouco e não foi relido agora. Nada foi executado. Aguarde 10 segundos e confirme de novo.'
  if (!isFresh(space, current.plan))
    return 'A leitura do Zoho está antiga. Atualize o chamado e confirme de novo.'
  return current
}

async function answer({ space, form, center }: Request, assisted: boolean) {
  const id = form.get('ticket') ?? ''
  if (!space.queue?.ticket(id)) return undefined
  const refuse = (text: string) => href('ticket', { id, notice: center.tell('warn', text) })
  if (form.get(assisted ? 'sending' : 'confirmed') !== '1')
    return refuse(
      assisted
        ? 'Marque a autorização de envio antes de investigar. Nada foi enviado nem executado.'
        : 'Marque a confirmação antes de executar. Nada foi executado.',
    )
  const confirmed = await confirmedPlan(space, form, assisted)
  if (typeof confirmed === 'string') return refuse(confirmed)
  const run = space.begin(jobOf(space, confirmed))
  return run
    ? href('flow', { id: run })
    : refuse('Há outra leitura ou execução em andamento. Aguarde e confirme de novo.')
}

/**
 * Answers the confirmation form. Only the ticket and the confirmation are read from it. Target,
 * version and checks always come from the server.
 */
export const verifyTicket = (request: Request) => answer(request, false)

/**
 * Answers the form that also authorizes sending data to the AI provider. The texts, the limit and
 * the catalog come from the local grant, never from the form or from Zoho.
 */
export const investigateQueueTicket = (request: Request) => answer(request, true)
