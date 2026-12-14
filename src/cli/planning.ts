import type { RunContext } from '../core/types.js'
import { plan } from '../modules/planning.js'
import { readBody } from './input.js'

const maxPlannedLeads = 6

function runLinks(result: ReturnType<typeof plan>, runCount: number) {
  if (runCount || result.left.stop || !(result.portfolio || result.flows)) return {}
  return {
    runLinks: {
      ...(result.portfolio && {
        operations:
          'Em run, use [{"name":"nome do catálogo","steps":[1]}] para a ação ou leitura no passo 1. Não inclua assert, wait ou preparação técnica. Em samples, use operation por linha.',
      }),
      ...(result.flows && {
        probes:
          'Use o número da asserção em step. Para um mesmo risco e efeito, separe control e challenge em execuções distintas. Mude a condição e o preparo sem repetir uma gravação na mesma massa.',
      }),
      checks:
        'Conte os passos desde 1. Em riskChecks indique o passo do assert. Uma asserção pertence a um risco. Para o mesmo passo, o vínculo de probes já basta.',
    },
  }
}

async function sourceLeads(context: RunContext) {
  const { mission, state } = context
  if (!state.operations?.length || !mission.sources?.length) return {}
  const { findLeads } = await import('../modules/leads.js')
  const leads = await findLeads(context)
  state.leads = leads
  return leads.length ? { leads: leads.slice(0, maxPlannedLeads) } : {}
}

/** Register risks, attach first-run instructions, and refresh clues from declared sources. */
export async function planCommand(context: RunContext, file?: string) {
  const result = plan(context, readBody(file))
  const links = runLinks(result, context.state.runs.length)
  return { ...result, ...links, ...(await sourceLeads(context)) }
}
