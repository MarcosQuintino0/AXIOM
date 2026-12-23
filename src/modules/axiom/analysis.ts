import type { Observation } from './probes.js'

export interface Analysis {
  title: string
  description: string
  criteria: string[]
  version: string
  changes: string[]
  coverage: string[]
  scenarios: string[]
  advice: string
  observations: Observation[]
}

export interface Stage {
  title: string
  lines: string[]
}

type Status = Observation['status']

const STATUS_LABEL: Record<Status, string> = {
  passed: 'aprovado',
  failed: 'reprovado',
  unknown: 'inconclusivo',
}

const PASS_LIMIT =
  'Limite: uma aprovação cobre somente as verificações executadas, na versão informada.'

const isBlank = (value: string): boolean => value.trim() === ''

const shown = (value: string): string => (isBlank(value) ? 'não informado' : value)

const filled = (values: string[]): string[] => values.filter((value) => !isBlank(value))

const names = (values: string[]): string[] => filled(values).map((value) => value.trim())

function listed(values: string[], empty: string): string[] {
  const present = filled(values)
  return present.length === 0 ? [empty] : present.map((value) => `- ${value}`)
}

const reference = (observation: Observation, index: number): string =>
  `Observação ${index + 1} (${shown(observation.name)})`

function missingFields(observation: Observation): string[] {
  const fields: [string, string][] = [
    ['esperado', observation.expected],
    ['observado', observation.actual],
    ['repetição', observation.repeat],
  ]
  return fields.filter(([, value]) => isBlank(value)).map(([label]) => label)
}

/** Status implied by the recorded results, ignoring the status the record claims. */
function implied(observation: Observation): Status {
  if (missingFields(observation).length > 0) return 'unknown'
  if (observation.actual !== observation.repeat) return 'unknown'
  return observation.actual === observation.expected ? 'passed' : 'failed'
}

const isConfirmed = (observation: Observation): boolean =>
  observation.status === 'failed' && implied(observation) === 'failed'

function resultFinding(observation: Observation): string[] {
  const computed = implied(observation)
  const missing = missingFields(observation)
  const findings: string[] = []
  if (missing.length > 0) findings.push(`campos ausentes: ${missing.join(', ')}`)
  else if (computed === 'unknown') findings.push('observado e repetição divergem')
  if (computed !== observation.status) {
    findings.push(
      `status registrado "${STATUS_LABEL[observation.status]}" diverge do calculado "${STATUS_LABEL[computed]}"`,
    )
  } else if (computed === 'unknown') {
    findings.push('resultado inconclusivo')
  }
  return findings
}

function observationFindings(observation: Observation, index: number): string[] {
  const findings = resultFinding(observation)
  if (isBlank(observation.name)) findings.push('nome ausente')
  if (filled(observation.steps).length === 0) findings.push('passos de reprodução ausentes')
  return findings.map((finding) => `${reference(observation, index)}: ${finding}.`)
}

function duplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))]
}

function nameFindings(data: Analysis): string[] {
  const planned = names(data.scenarios)
  const observed = names(data.observations.map((observation) => observation.name))
  const unexecuted = [...new Set(planned.filter((name) => !observed.includes(name)))]
  const unplanned = [...new Set(observed.filter((name) => !planned.includes(name)))]
  return [
    ...duplicates(planned).map((name) => `Cenário duplicado: ${name}.`),
    ...duplicates(observed).map((name) => `Observação duplicada: ${name}.`),
    ...unexecuted.map((name) => `Cenário sem observação: ${name}.`),
    ...unplanned.map((name) => `Observação sem cenário declarado: ${name}.`),
  ]
}

function missingInputs(data: Analysis): string[] {
  const findings: string[] = []
  if (isBlank(data.version)) findings.push('Versão ausente.')
  if (filled(data.criteria).length === 0) findings.push('Critérios ausentes.')
  if (filled(data.scenarios).length === 0) findings.push('Cenários ausentes.')
  if (data.observations.length === 0) findings.push('Observações ausentes.')
  return findings
}

/** Every reason that prevents a pass, apart from confirmed discrepancies. */
function review(data: Analysis): string[] {
  return [
    ...missingInputs(data),
    ...data.observations.flatMap(observationFindings),
    ...nameFindings(data),
  ]
}

/**
 * Decides the outcome from the recorded evidence. A confirmed discrepancy wins over any gap;
 * a pass requires complete and consistent records.
 */
export function verdict(data: Analysis): 'failed' | 'passed' | 'unknown' {
  if (data.observations.some(isConfirmed)) return 'failed'
  return review(data).length === 0 ? 'passed' : 'unknown'
}

function understanding(data: Analysis): string[] {
  return [
    `Pedido: ${shown(data.title)}`,
    `Descrição: ${shown(data.description)}`,
    `Versão: ${shown(data.version)}`,
    'Critérios (hipóteses a verificar):',
    ...listed(data.criteria, 'Nenhum critério informado.'),
  ]
}

function execution(observation: Observation, index: number): string[] {
  return [
    reference(observation, index),
    `Esperado: ${shown(observation.expected)}`,
    `Observado: ${shown(observation.actual)}`,
    `Repetição: ${shown(observation.repeat)}`,
    `Status registrado: ${STATUS_LABEL[observation.status]}`,
  ]
}

function reproduction(observation: Observation, index: number): string[] {
  const steps = filled(observation.steps)
  const lines =
    steps.length === 0
      ? ['Passos não registrados.']
      : steps.map((step, position) => `${position + 1}. ${step}`)
  return [reference(observation, index), ...lines]
}

function failure(data: Analysis, observation: Observation, index: number): string[] {
  if (!isConfirmed(observation)) return []
  const { expected, actual } = observation
  const version = isBlank(data.version) ? 'versão não informada' : `versão ${data.version}`
  return [
    `Texto do chamado: ${shown(observation.name)} diverge do esperado (${version}).`,
    `Observado: ${actual} | Esperado: ${expected}`,
    `Reprodução: ${reference(observation, index)}, na etapa Reprodução.`,
    `Teste de regressão sugerido: repetir os passos de "${shown(observation.name)}" e exigir o resultado "${expected}".`,
  ]
}

function reasons(data: Analysis): string[] {
  const outcome = verdict(data)
  const pending = review(data).map((finding) => `- ${finding}`)
  if (outcome === 'passed') {
    return [
      'Parecer: Aprovado',
      `Motivo: ${data.observations.length} observação(ões) consistente(s), correspondente(s) aos cenários declarados.`,
    ]
  }
  if (outcome === 'unknown') {
    return ['Parecer: Inconclusivo', 'O que falta ou precisa ser resolvido:', ...pending]
  }
  return [
    'Parecer: Reprovado',
    'Motivo: divergência confirmada na repetição.',
    ...data.observations.flatMap((observation, index) => failure(data, observation, index)),
    ...(pending.length === 0 ? [] : ['Pendências adicionais:', ...pending]),
  ]
}

function opinion(data: Analysis): string[] {
  const advice = isBlank(data.advice) ? 'nenhuma sugestão registrada.' : data.advice
  return [...reasons(data), PASS_LIMIT, `Sugestão de IA (não é evidência): ${advice}`]
}

function records(
  data: Analysis,
  describe: (observation: Observation, index: number) => string[],
): string[] {
  if (data.observations.length === 0) return ['Nenhuma observação registrada.']
  return data.observations.flatMap(describe)
}

/** Builds the eight-stage report as plain text; the renderer is responsible for escaping it. */
export function analyze(data: Analysis): Stage[] {
  const findings = review(data)
  return [
    { title: 'Entendimento', lines: understanding(data) },
    {
      title: 'Impacto',
      lines: [
        'Impacto declarado na configuração (não comprovado):',
        ...listed(data.changes, 'Nenhuma alteração informada.'),
      ],
    },
    {
      title: 'Cobertura',
      lines: [
        'Cobertura declarada na configuração (não comprovada):',
        ...listed(data.coverage, 'Nenhuma cobertura informada.'),
      ],
    },
    {
      title: 'Cenários',
      lines: [
        'Cenários planejados (a prova está nas observações):',
        ...listed(data.scenarios, 'Nenhum cenário informado.'),
      ],
    },
    { title: 'Execução', lines: records(data, execution) },
    { title: 'Reprodução', lines: records(data, reproduction) },
    {
      title: 'Revisão',
      lines: [
        'Conferência determinística de consistência dos registros:',
        ...(findings.length === 0 ? ['Nenhuma inconsistência encontrada.'] : findings),
      ],
    },
    { title: 'Parecer', lines: opinion(data) },
  ]
}
