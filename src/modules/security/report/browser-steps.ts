import { isRecord } from '../../../contracts/record.js'

function describe(step: unknown): string | undefined {
  if (!isRecord(step)) return undefined
  const selector = typeof step['seletor'] === 'string' ? step['seletor'] : ''
  const value = typeof step['valor'] === 'string' ? step['valor'] : ''
  const url = typeof step['url'] === 'string' ? step['url'] : ''
  if (step['acao'] === 'goto') return `Abra o endereço ${url}.`
  if (step['acao'] === 'fill') return `No campo ${selector}, digite ${value}.`
  if (step['acao'] === 'click') return `Clique em ${selector}.`
  if (step['acao'] === 'wait') return 'Aguarde um instante para a página terminar de carregar.'
  return undefined
}

/**
 * Plain manual steps for a browser roteiro, so a person can repeat it in their own browser without
 * any tool. Variables ($NOME) are the values defined in "Antes de começar".
 */
export function manualBrowserSteps(specJson: string): string[] {
  let spec: unknown
  try {
    spec = JSON.parse(specJson)
  } catch {
    return []
  }
  if (!isRecord(spec) || typeof spec['inicio'] !== 'string') return []
  const steps = Array.isArray(spec['passos']) ? spec['passos'] : []
  const lines = [`Abra o endereço ${spec['inicio']}.`]
  for (const step of steps) lines.push(describe(step) ?? '')
  return lines.filter(Boolean)
}
