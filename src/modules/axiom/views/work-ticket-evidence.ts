import type { TicketEvidence } from '../../../context/evidence-types.js'
import type { Scope } from '../config.js'
import {
  code,
  esc,
  type Fact,
  facts,
  notice,
  panel,
  table,
  twoLines,
} from '../design/components.js'
import type { Probe } from '../probes.js'

function request({ description, acceptanceCriteria }: TicketEvidence) {
  const criteria = acceptanceCriteria.length
    ? `<ol class="work-criteria">${acceptanceCriteria.map((item) => `<li>${esc(item)}</li>`).join('')}</ol>`
    : '<p>Nenhum critério informado.</p>'
  return panel(
    'O que foi pedido',
    `<p class="work-description">${esc(description || 'Sem descrição')}</p><h3>Critérios de aceitação</h3>${criteria}`,
  )
}

const probeCells = ({ name, path, field, expected }: Probe) => [
  esc(name),
  twoLines(code('GET ' + path), 'campo ' + field),
  esc(expected),
]

function probePlan({ probes, version }: Scope) {
  if (!probes.length)
    return panel('Verificações planejadas', '<p>Sem verificações configuradas.</p>')
  const when = version ? 'Somente leitura, duas vezes cada' : 'Sem versão, nenhuma será executada'
  const body = table({
    label: 'Verificações planejadas',
    columns: [{ label: 'Verificação' }, { label: 'Consulta' }, { label: 'Esperado', align: 'end' }],
    rowsHtml: probes.map(probeCells),
  })
  const title = version ? 'Verificações que serão feitas' : 'Verificações planejadas'
  return `<div class="work-probes">${panel(title, body, `<small>${when}</small>`)}</div>`
}

/** Automated tests of a simulated ticket. */
function testPlan(tests: string[], version: string) {
  if (!tests.length)
    return panel(
      'O que vai ser testado',
      notice('warn', 'Nenhum teste escolhido. Este chamado não tem o que executar.'),
    )
  const list = `<ul class="work-plan">${tests.map((name) => `<li>${esc(name)}</li>`).join('')}</ul>`
  const how = version
    ? '<p>Os testes rodam da pasta local dos testes, contra o endereço do laboratório, duas vezes cada. O plano pede a sua aprovação antes de rodar.</p>'
    : notice('warn', 'Sem versão, nenhum teste será executado.')
  return panel('O que vai ser testado', how + list)
}

/** A change written as "Area · What" reads as a name and value pair. */
function change(line: string): Fact {
  const [area = '', ...rest] = line.split(' · ')
  return rest.length ? { name: area, value: rest.join(' · ') } : { name: 'Alteração', value: line }
}

function declared({ changes, coverage }: Scope) {
  const items = [
    ...changes.map(change),
    ...coverage.map((value) => ({ name: 'Já coberto', value })),
  ]
  const missing = [
    !changes.length && 'Nenhuma alteração informada.',
    !coverage.length && 'Nenhuma cobertura informada.',
  ]
    .filter(Boolean)
    .map((text) => `<p>${text}</p>`)
    .join('')
  return panel(
    'Impacto e cobertura declarados',
    `${items.length ? facts(items) : ''}${missing}<small>Declarado na configuração, ainda não comprovado.</small>`,
  )
}

/** Main column of the ticket: the request, the plan and what the profile declares. */
export function evidence(ticket: TicketEvidence, scope: Scope) {
  const { tests, version } = scope
  // A simulated ticket has no declaration in a profile.
  return request(ticket) + (tests ? testPlan(tests, version) : probePlan(scope) + declared(scope))
}
