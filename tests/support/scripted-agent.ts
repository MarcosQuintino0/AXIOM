import type { Agent, AgentCall } from '../../src/modules/axiom/claude-agent.js'
import { double, replyOf, single } from './agents.js'

/** Markup, quotes, line breaks and a typing mistake: the page must show exactly this. */
export const written = 'Hipótese "crua" <b>sem edição</b>\n\n— com erro de portugues & tudo.'

const observations = ({ context }: AgentCall) =>
  (JSON.parse(context) as { observacoes: { caseId: string; resultadoDoMotor: string }[] })
    .observacoes

function answer(call: AgentCall) {
  const { properties } = call.schema as { properties: object }
  if ('assignments' in properties)
    return {
      analysis: written,
      impact: [{ from: 'Pagamento', to: 'Saldo', reason: 'Crédito em dobro.', reach: 'direct' }],
      assignments: [{ executor: 1, focus: 'Cancelamento repetido' }],
    }
  if ('readings' in properties)
    return {
      summary: written,
      readings: observations(call).map((item) => ({
        caseId: item.caseId,
        verdict: item.resultadoDoMotor,
        explanation: 'O registro mostra isso.',
      })),
    }
  if ('decisions' in properties)
    return {
      opinion: 'A evidência sustenta o resultado.',
      decisions: observations(call).map((item) => ({
        caseId: item.caseId,
        agrees: true,
        reason: 'Os registros mostram isso.',
      })),
    }
  return call.role === 'reviewer'
    ? { summary: 'Outro caso.', cases: [double] }
    : { summary: 'Dois caminhos.', cases: [single, double] }
}

/**
 * Scripted provider for the pages of an investigation. No real client is called. `release` lets
 * the calls after the analysis go on, so a test can look at the page while the work is open.
 */
export function scriptedAgent() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  let first = true
  const ask: Agent = async (call) => {
    if (first) first = false
    else await gate
    return replyOf(answer(call))
  }
  const limitUsd = { light: 2, moderate: 2, high: 2, maximum: 2 }
  return { agents: { ask, limitUsd }, release: () => release() }
}
