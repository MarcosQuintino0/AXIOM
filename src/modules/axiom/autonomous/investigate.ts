/* Autonomous investigation: the agent chooses and interprets, AXIOM reads, limits and decides. */
import { type Agent, AgentFailure } from '../claude-agent.js'
import { InvalidAnswer } from '../missions/agent-reader.js'
import type { Observation } from '../probes.js'
import type { CaseFile, InvestigationInput, InvestigationReport, Reading } from './model.js'
import { judgeQuestion, planQuestion, type Question } from './questions.js'
import { concludedReport, outcomeOf, unfinishedReport } from './report.js'

export type { InvestigationInput, InvestigationReport } from './model.js'

/** Reads authorized checks by index and answers in the same order. */
export type ReadChecks = (ids: number[]) => Promise<Observation[]>

const MAX_CALLS = 3
const MAX_READINGS = 12
const lostReading =
  'As leituras devolvidas não correspondem às verificações pedidas e foram descartadas.'

function checkInput({ request, checks, limit }: InvestigationInput): void {
  if (!request.trim()) throw new Error('Informe o pedido da investigação.')
  const most = Math.min(MAX_READINGS, checks.length)
  if (!Number.isInteger(limit) || limit < 1 || limit > most)
    throw new Error('O limite precisa ir de 1 ao número de verificações, até 12.')
}

/** The calls of one investigation. Corrections spend the same small budget as new questions. */
class Calls {
  #left = MAX_CALLS

  constructor(
    private readonly agent: Agent,
    private readonly signal: AbortSignal,
  ) {}

  /** Whether another call would still remain after the next one. */
  get another() {
    return this.#left > 1
  }

  async #answer<T>({ call, read }: Question<T>): Promise<T> {
    this.signal.throwIfAborted()
    this.#left -= 1
    try {
      const { answer } = await this.agent(call, this.signal)
      return read(answer)
    } finally {
      // A cancellation wins over any answer or failure that arrives with it.
      this.signal.throwIfAborted()
    }
  }

  /** Ask until the answer is valid, keeping `reserve` calls for the questions that follow. */
  async ask<T>(build: (refusal: string) => Question<T>, reserve: number): Promise<T> {
    let refusal = ''
    for (;;) {
      try {
        return await this.#answer(build(refusal))
      } catch (error) {
        if (!(error instanceof InvalidAnswer)) throw error
        refusal = error.message
        if (this.#left <= reserve)
          throw new AgentFailure(`O agente não entregou uma resposta válida. ${refusal}`)
      }
    }
  }
}

/** Read the checks, or return nothing when the answer does not match what was asked. */
async function collect(
  { checks }: InvestigationInput,
  ids: number[],
  read: ReadChecks,
  signal: AbortSignal,
): Promise<Reading[]> {
  signal.throwIfAborted()
  const observations = await read([...ids])
  signal.throwIfAborted()
  const readings = ids.flatMap((id, at): Reading[] => {
    const observation = observations[at]
    const check = checks[id]
    const same = observation?.name === check?.name && observation?.expected === check?.expected
    return observation && same ? [{ id, observation, outcome: outcomeOf(observation) }] : []
  })
  return observations.length === ids.length && readings.length === ids.length ? readings : []
}

async function judge(file: CaseFile, calls: Calls, read: ReadChecks, signal: AbortSignal) {
  const ask = () => calls.ask((refusal) => judgeQuestion(file, calls.another, refusal), 0)
  const judgement = await ask()
  if (!judgement.more.length) return concludedReport(file, judgement)
  file.plan.gaps.push(...judgement.gaps)
  const extra = await collect(file.input, judgement.more, read, signal)
  if (!extra.length) return unfinishedReport(file, lostReading)
  file.readings.push(...extra)
  return concludedReport(file, await ask())
}

/**
 * Investigates one request with up to three agent calls: plan, judge and, when the first judgement
 * asks for more readings, judge again.
 *
 * The verdict covers only what was read. Code refuses a pass with an essential or further check
 * unconfirmed, a related divergence or a critical gap, and refuses a failure without a repeated
 * divergence that answers the request. A refused verdict becomes `unknown`. A critical gap, once
 * declared, stays open until a person reviews it, even after further readings.
 *
 * @param input Request, criteria and checks authorized by the operator.
 * @param agent Answers structured questions. Its answers are validated here.
 * @param read Reads the checks by index, from zero, and keeps their order.
 * @param signal Cancels the investigation.
 * @returns The report. A failure of the agent after the first readings keeps them as `unknown`.
 * @throws {AgentFailure} When no valid plan was produced, so nothing was read.
 * @throws When the input is invalid, `read` rejects or `signal` is aborted.
 */
export async function investigateTicket(
  input: InvestigationInput,
  agent: Agent,
  read: ReadChecks,
  signal: AbortSignal,
): Promise<InvestigationReport> {
  checkInput(input)
  const calls = new Calls(agent, signal)
  const plan = await calls.ask((refusal) => planQuestion(input, refusal), 1)
  const first = plan.selected.map(({ id }) => id)
  const file: CaseFile = { input, plan, readings: await collect(input, first, read, signal) }
  if (!file.readings.length) return unfinishedReport(file, lostReading)
  try {
    return await judge(file, calls, read, signal)
  } catch (error) {
    if (!(error instanceof AgentFailure)) throw error
    return unfinishedReport(file, `A análise da IA não terminou. ${error.message}`)
  }
}
