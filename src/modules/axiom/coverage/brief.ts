/** The request that a person takes to the automation repository. It is a local text file. */
import { type AutomationRequest, type Case, type CoverageMap, markerOf } from './model.js'

/** One line, so that text from a source never opens a heading or a list of its own. */
const line = (text: string) => text.replaceAll(/\s+/g, ' ').trim()

function ruleText(map: CoverageMap, item: Case) {
  const rule = map.rules.find((entry) => entry.id === item.rule)
  if (!rule) return ['- Fonte da regra: Fonte do mapa']
  const place = rule.line ? `${rule.title}, linha ${rule.line}` : rule.title
  return [`- Regra: ${line(rule.text)}`, `- Fonte da regra: ${line(place)}`]
}

function caseText(map: CoverageMap, item: Case) {
  const area = map.areas.find((entry) => entry.id === item.area)
  const where = area ? `${line(area.module)} · ${line(area.name)} (${line(area.detail)})` : ''
  return [
    `## ${line(item.title)}`,
    '',
    `- Marca do caso: \`${markerOf(item.id)}\``,
    `- Onde: ${where}`,
    `- Por que testar: ${line(item.why)}`,
    ...(item.input ? [`- Entrada: ${line(item.input)}`] : []),
    `- Resultado esperado: ${line(item.expected)}`,
    ...ruleText(map, item),
    '',
    'Passos:',
    '',
    ...item.steps.map((step, index) => `${index + 1}. ${line(step)}`),
    '',
  ].join('\n')
}

/** Cases of a request that still exist in the map. */
export const requestedCases = (map: CoverageMap, request: AutomationRequest) =>
  request.cases.flatMap((id) => map.cases.find((item) => item.id === id) ?? [])

/** Text of one request, with everything an automation session needs to start. */
export function briefOf(product: string, map: CoverageMap, request: AutomationRequest) {
  if (request.text !== undefined) return request.text
  const cases = requestedCases(map, request)
  const layers = new Set(
    cases.map((item) => map.areas.find((entry) => entry.id === item.area)?.layer),
  )
  const skills = [
    ...(layers.has('frontend') ? ['`qa-automatizar-tela` para as telas'] : []),
    ...(layers.has('backend') ? ['`qa-automatizar-api` para a API'] : []),
  ]
  return [
    `# Pedido de automação ${request.id}`,
    '',
    `Produto: ${line(product)}. Versão: ${line(map.version)}. Casos: ${cases.length}.`,
    '',
    `Crie os testes no repositório de automação do produto. Use a skill ${skills.join(' e ')}. O repositório do produto é somente leitura.`,
    '',
    'Escreva a marca do caso no título do teste. Com ela, o AXIOM reconhece a automação na próxima leitura. O resultado esperado vem da regra citada. Se o produto se comportar de outro jeito, registre a diferença e não mude a expectativa.',
    '',
    ...cases.map((item) => caseText(map, item)),
  ].join('\n')
}
