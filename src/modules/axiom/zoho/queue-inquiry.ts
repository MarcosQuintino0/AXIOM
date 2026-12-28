/**
 * One investigation with AI of a real ticket. The agent only chooses among the authorized checks
 * and explains them. Every send and every reading passes here and is authorized again.
 */
import { investigateTicket } from '../autonomous/investigate.js'
import { type Agent, AgentFailure, type AgentReply } from '../claude-agent.js'
import { type Observation, verify } from '../probes.js'
import type { Workspace } from '../workspace.js'
import type { AssistantGrant } from './check-grants.js'
import { consentOf, mustStayLocal } from './queue-consent.js'
import { interruption } from './queue-guard.js'
import { type CheckPlan, planOf } from './queue-plan.js'

type Status = Observation['status']
type Report = Awaited<ReturnType<typeof investigateTicket>>

const inconclusive = 'Parecer: Inconclusivo'
/** Conclusion of the readings alone, as the standard record writes it. */
const evidence = new Map<string, Status>([
  ['Parecer: Aprovado', 'passed'],
  ['Parecer: Reprovado', 'failed'],
])
const conclusions: Record<Status, string> = {
  passed: 'sem divergência',
  failed: 'divergência',
  unknown: 'inconclusivo',
}
const advicePrefix = 'Sugestão de IA (não é evidência): '
const withheld =
  'Um valor lido no laboratório tem endereço, caminho, texto do Zoho ou dado que parece sensível. Ele ficou só neste computador e nada mais foi enviado à IA.'

/** Text of a model on one line, unable to pose as another line of the record. */
const flat = (text: string, size: number) => text.replaceAll(/\s+/g, ' ').trim().slice(0, size)

export class Inquiry {
  /** Readings by the position of the check, in the order in which they were made. */
  readonly #read = new Map<number, Observation>()
  /** Checks already asked for. They count against the limit even when a reading fails. */
  readonly #taken = new Set<number>()
  readonly #replies: AgentReply[] = []
  #calls = 0
  #problem = ''
  #report: Report | undefined

  constructor(
    private readonly space: Workspace,
    private readonly plan: CheckPlan,
    private readonly assistant: AssistantGrant,
    private readonly agent: Agent,
  ) {}

  /** Runs the investigation. Only the readings made here return, never those of the report. */
  async collect(signal: AbortSignal): Promise<Observation[]> {
    const { criteria, checks } = this.plan.grant
    const { request, limit } = this.assistant
    const catalog = checks.map(({ name, expected }) => ({ name, expected }))
    try {
      this.#accept(
        await investigateTicket(
          { request, criteria: [...criteria], checks: catalog, limit },
          (call) => this.#ask(call, signal),
          (ids) => this.#fetch(ids, signal),
          signal,
        ),
      )
    } catch (error) {
      signal.throwIfAborted()
      // Only messages of fixed text are recorded. Any other error may carry paths.
      const known = error instanceof AgentFailure ? error.message : 'A investigação com IA falhou.'
      this.#problem ||= known
    }
    return [...this.#read.values()]
  }

  /** A verdict needs the readings and the agent to agree. Neither concludes alone. */
  settle(result: Status): Status {
    return !this.#problem && this.#report?.verdict === result ? result : 'unknown'
  }

  /** Last stage of the record, with the agreed verdict and the words of the agent as advice. */
  opinion([head = '', ...rest]: string[]): string[] {
    const settled = this.settle(evidence.get(head) ?? 'unknown')
    const summary = flat(this.#report?.summary ?? '', 8000)
    const lines = rest.map((line) => {
      if (summary && line.startsWith(advicePrefix)) return advicePrefix + summary
      return settled === 'unknown' ? line.replace(/^Motivo: /, 'Leituras: ') : line
    })
    const start = settled === 'unknown' ? [inconclusive, this.#doubt()] : [head]
    return [...start, ...lines, this.#account()]
  }

  /** What the investigation left out. Without a report, at least what was authorized and not read. */
  gaps(): string[] {
    if (this.#report)
      return this.#report.limitations.map((text) => `Investigação com IA: ${flat(text, 600)}`)
    const unread = this.plan.grant.checks.filter((_, id) => !this.#read.has(id))
    return unread.map(({ name }) => `Autorizada e não executada: ${name}`)
  }

  #doubt() {
    if (this.#problem) return `Motivo: ${this.#problem}`
    if (!this.#report) return 'Motivo: a IA não foi consultada.'
    const said = conclusions[this.#report.verdict]
    return `Motivo: não há acordo que sustente um parecer. Conclusão da IA sobre o pedido: ${said}.`
  }

  #account() {
    const models = [...new Set(this.#replies.map(({ model }) => flat(model, 200)))]
    const costs = this.#replies.map(({ costUsd }) => costUsd)
    const total = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0)
    const complete = costs.length === this.#calls && !costs.includes(undefined)
    const cost = complete ? `US$ ${total.toFixed(4)}` : 'não informado por completo'
    const model = models.join(', ') || 'não informado'
    return `Consultas à IA: ${this.#calls}. Modelo: ${model}. Custo estimado pelo cliente: ${cost}.`
  }

  /** Remembers the first refusal, so the run cannot conclude even if the caller ignores it. */
  #refusal(text: string) {
    this.#problem ||= text
    return new AgentFailure(this.#problem)
  }

  /**
   * The ticket as it is now, or a refusal. Asking Zoho again may bring a comment that repeats an
   * authorized text without changing the plan, so the consent is always made from the new reading.
   */
  async #authorize(signal: AbortSignal) {
    if (this.#problem) throw this.#refusal(this.#problem)
    const { space, plan } = this
    const stopped = await interruption(space, plan)
    signal.throwIfAborted()
    if (stopped) throw this.#refusal(stopped)
    if (!space.options.allowAssistant)
      throw this.#refusal('A IA foi desligada neste painel durante a investigação.')
    const now = planOf(space, plan.ticket.id)
    if (now.state !== 'ready' || now.plan.confirmation !== plan.confirmation)
      throw this.#refusal('O chamado ou a autorização mudou durante a investigação.')
    const consent = consentOf(space, now.plan)
    if (consent.state !== 'ready') throw this.#refusal(consent.reason)
    return now.plan.ticket
  }

  /** A refusal stops all subsequent GETs, including the second read of a field. */
  async permitted(signal: AbortSignal) {
    try {
      await this.#authorize(signal)
      return true
    } catch {
      signal.throwIfAborted()
      this.#problem ||= 'Não foi possível confirmar a autorização.'
      return false
    }
  }

  /** The only way out to the agent. Nothing may wait between the last check and the call. */
  async #ask(call: Parameters<Agent>[0], signal: AbortSignal) {
    const ticket = await this.#authorize(signal)
    if (call.role === 'coordinator')
      throw this.#refusal('A investigação pediu um agente que não está autorizado.')
    const values = [...this.#read.values()].flatMap(({ actual, repeat }) => [actual, repeat])
    if (mustStayLocal(values, ticket)) throw this.#refusal(withheld)
    this.#calls++
    const reply = await this.agent(call, signal)
    this.#replies.push(reply)
    return reply
  }

  /** Reads the chosen checks. A repeated one returns what is known, with no new request. */
  async #fetch(ids: number[], signal: AbortSignal): Promise<Observation[]> {
    const { base, checks } = this.plan.grant
    const fresh = ids.filter((id) => !this.#taken.has(id))
    const valid = new Set(ids).size === ids.length && ids.every((id) => Object.hasOwn(checks, id))
    if (!valid || this.#taken.size + fresh.length > this.assistant.limit)
      throw this.#refusal('A IA pediu uma leitura fora do catálogo ou do limite autorizado.')
    for (const id of fresh) this.#taken.add(id)
    const chosen = fresh.flatMap((id) => checks[id] ?? [])
    const observations = await verify(base, chosen, signal, () => this.permitted(signal))
    signal.throwIfAborted()
    for (const [at, observation] of observations.entries()) {
      const id = fresh[at]
      if (id !== undefined) this.#read.set(id, observation)
    }
    // The steps hold the address of the lab, so they stay in the local record.
    return ids.flatMap((id) => {
      const observation = this.#read.get(id)
      return observation ? [{ ...observation, steps: [] }] : []
    })
  }

  #accept(report: Report) {
    this.#report = report
    const { selected } = report
    const same =
      selected.length === this.#read.size &&
      new Set(selected).size === selected.length &&
      selected.every((id) => this.#read.has(id))
    if (!same) this.#problem ||= 'A resposta da IA não corresponde às leituras feitas.'
  }
}
