import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import type { AgentCall, AgentReply } from '../../src/modules/axiom/claude-agent.js'
import type { AgentCase, AgentTask } from '../../src/modules/axiom/missions/agent-model.js'
import { catalog } from '../../src/modules/axiom/missions/catalog.js'
import { openDestination } from '../../src/modules/axiom/missions/destination.js'
import { Missions, type ProofOptions } from '../../src/modules/axiom/missions/engine.js'
import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { Effort, Laboratory } from '../../src/modules/axiom/missions/model.js'
import { agentTeam } from '../../src/modules/axiom/missions/team.js'

const create = {
  action: 'create-sale',
  sale: 'venda1',
  cents: 15_000,
  installments: 1,
  date: '2026-12-20',
} as const

/** Passes in every version. */
export const single: AgentCase = {
  title: 'Cancelamento simples',
  reason: 'Caminho principal do chamado.',
  basis: 'aceite-1',
  priority: 'high',
  steps: [create, { action: 'cancel-sale', sale: 'venda1', simultaneous: 1 }],
  checks: [
    { check: 'refund-count', sale: 'venda1', expected: 1 },
    { check: 'balance', sale: 'venda1', expected: 0 },
  ],
}
/** Fails in 4.18.2, where the laboratory accepts both requests, and passes in 4.18.3. */
export const double: AgentCase = {
  ...single,
  title: 'Dois cancelamentos ao mesmo tempo',
  basis: 'FIN-018',
  priority: 'critical',
  steps: [create, { action: 'cancel-sale', sale: 'venda1', simultaneous: 2 }],
  checks: [{ check: 'refund-count', sale: 'venda1', expected: 1 }],
}

export interface Asked extends AgentCall {
  task: AgentTask
  data: Record<string, unknown>
}
type Answer = (asked: Asked) => unknown
export type Script = Partial<Record<AgentTask, Answer>>

function taskOf(call: AgentCall): AgentTask {
  const { properties } = call.schema as { properties: object }
  if ('assignments' in properties) return 'analyze'
  if ('readings' in properties) return 'assess'
  if ('decisions' in properties) return 'judge'
  return call.role === 'reviewer' ? 'challenge' : 'plan'
}

/** Cases sent back to the agent with what the laboratory returned. */
export const observed = ({ data }: Asked) =>
  data['observacoes'] as { caseId: string; resultadoDoMotor: string }[]

const standard: Record<AgentTask, Answer> = {
  analyze: ({ data }) => ({
    analysis: 'O reenvio pode pedir o estorno duas vezes.',
    impact: [{ from: 'Pagamento', to: 'Saldo', reason: 'Crédito em dobro.', reach: 'direct' }],
    assignments: Array.from({ length: Number(data['executores']) }, (_, index) => ({
      executor: index + 1,
      focus: `Foco ${index + 1}`,
    })),
  }),
  plan: () => ({ summary: 'Dois caminhos.', cases: [single, double] }),
  assess: (asked) => ({
    summary: 'Leitura das observações.',
    readings: observed(asked).map((item) => ({
      caseId: item.caseId,
      verdict: item.resultadoDoMotor,
      explanation: 'A leitura confirma o registro.',
    })),
  }),
  challenge: () => ({ summary: 'Repetição com outro caso.', cases: [double] }),
  judge: (asked) => ({
    opinion: 'A evidência sustenta o resultado.',
    decisions: observed(asked).map((item) => ({
      caseId: item.caseId,
      agrees: true,
      reason: 'Os registros mostram isso.',
    })),
  }),
}

export const replyOf = (answer: unknown, costUsd: number | undefined = 0.01): AgentReply => ({
  answer,
  text: JSON.stringify(answer, undefined, 2),
  remark: '',
  model: 'claude-sintetico',
  session: 'sessao-sintetica',
  durationMs: 5,
  costUsd,
})

/** The synthetic laboratory, which may refuse the operations whose key contains `refuse`. */
function laboratoryOf(folder: string, refuse: string | undefined): Laboratory {
  const laboratory = openLaboratory(folder, { latency: 1 })
  if (refuse === undefined) return laboratory
  const execute = laboratory.execute.bind(laboratory)
  laboratory.execute = async (base, operation) => {
    if (operation.key.includes(refuse)) throw new Error('Refused by the test')
    return execute(base, operation)
  }
  return laboratory
}

/** A fake provider over the real synthetic laboratory. `open` again restarts the panel. */
export async function agentBench(
  t: TestContext,
  script: Script = {},
  options: {
    /** `unknown` is a client that does not inform the cost. */
    costUsd?: number | 'unknown'
    refuse?: string | undefined
    proofs?: ProofOptions
    clock?: () => number
  } = {},
) {
  const folder = await mkdtemp(join(tmpdir(), 'axiom-agents-'))
  const calls: Asked[] = []
  const ask = async (call: AgentCall, signal: AbortSignal) => {
    const data = JSON.parse(call.context) as Record<string, unknown>
    const asked = { ...call, task: taskOf(call), data }
    calls.push(asked)
    const aborted = new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
    const answer = Promise.resolve().then(() => (script[asked.task] ?? standard[asked.task])(asked))
    const { costUsd } = options
    const reply = replyOf(await Promise.race([answer, aborted]))
    if (costUsd === undefined) return reply
    return { ...reply, costUsd: costUsd === 'unknown' ? undefined : costUsd }
  }
  const opened: Missions[] = []
  const open = (enabled = true) => {
    const missions = new Missions({
      folder,
      catalog,
      laboratory: laboratoryOf(folder, options.refuse),
      destination: openDestination(folder),
      allowAssistant: true,
      delay: 0,
      ...(options.proofs && { proofs: options.proofs }),
      ...(options.clock && { clock: options.clock }),
      ...(enabled && { agents: { ask } }),
    })
    opened.push(missions)
    return missions
  }
  t.after(async () => {
    for (const missions of opened) await missions.close()
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return { folder, calls, open, missions: open(), tasks: () => calls.map((call) => call.task) }
}

/** Receive ticket 4521 and start a real investigation of it. */
export function investigate(missions: Missions, effort: Effort): string {
  const [arrival] = missions.receive('one')
  return missions.start(arrival?.id ?? '', 1, agentTeam(effort))
}
