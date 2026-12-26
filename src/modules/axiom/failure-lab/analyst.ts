import { isRecord } from '../../../contracts/record.js'
import type {
  Cause,
  CheckName,
  CheckResult,
  Diagnosis,
  FailureRecord,
  FieldChange,
  Hypothesis,
  SuggestedCase,
  TestRun,
} from './model.js'
import { specLines } from './specs.js'

/** What each check of the laboratory does, in the words given to the agent and to the person. */
export const checkTitles: Readonly<Record<CheckName, string>> = {
  repeat: 'Repetir o teste original com outra venda',
  records: 'Conferir a regra nos registros do produto, sem a tela',
  fields: 'Comparar os campos usados pelo teste com os campos da tela',
  'previous-screen': 'Rodar o mesmo teste na versão anterior da tela',
}
const checkNames: readonly CheckName[] = ['repeat', 'records', 'fields', 'previous-screen']
const causes: readonly Cause[] = ['automation', 'product', 'environment', 'inconclusive']

/** An answer that does not follow the contract. The message is safe to show. */
export class InvalidAnswer extends Error {}

const role = [
  'Você é um profissional de QA que investiga a falha de um teste automatizado de tela.',
  'Escreva em português do Brasil.',
  'Trabalhe só com o material recebido. Você não tem ferramentas e não executa nada.',
  'Separe o que está registrado do que é suposição.',
]

/** Fixed instructions of each task. Data never goes in here. */
export const systems = {
  hypothesis: [
    ...role,
    'Diga o que entendeu da falha, qual é a sua hipótese principal e quais casos de teste a confirmariam ou derrubariam.',
    'Em "check", escolha a verificação do laboratório que responde ao caso. Use "none" quando nenhuma responder.',
    'Verificações disponíveis:',
    ...checkNames.map((name) => `- ${name}: ${checkTitles[name]}.`),
  ].join('\n'),
  diagnosis: [
    ...role,
    'As verificações pedidas foram executadas. Leia os resultados e dê o diagnóstico.',
    'Causas possíveis:',
    '- automation: o produto respeita a regra e o teste está errado ou desatualizado.',
    '- product: o produto contraria a regra.',
    '- environment: o teste não chegou a avaliar o produto por causa do ambiente.',
    '- inconclusive: os registros não bastam para decidir.',
    'Cite em "evidence" os registros que sustentam a causa e em "gaps" o que não foi provado.',
    'Só quando a causa for automation você pode propor "change": trocar o campo de um único passo por outro campo que exista na tela.',
    'Nenhuma outra mudança é aceita. Sem proposta, use null.',
  ].join('\n'),
}

const text = { type: 'string' }
const object = (properties: Record<string, object>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
})

/** JSON Schema sent to the client for each task. */
export const schemas = {
  hypothesis: object({
    understanding: text,
    hypothesis: text,
    cases: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: object({
        title: text,
        reason: text,
        expected: text,
        check: { type: 'string', enum: [...checkNames, 'none'] },
      }),
    },
  }),
  diagnosis: object({
    cause: { type: 'string', enum: causes },
    explanation: text,
    evidence: { type: 'array', maxItems: 10, items: text },
    gaps: { type: 'array', maxItems: 10, items: text },
    change: { anyOf: [object({ step: text, from: text, to: text }), { type: 'null' }] },
  }),
}

const runFacts = ({
  status,
  kind,
  expected,
  observed,
  steps,
  fields,
  truth,
  screen,
  data,
}: TestRun) => ({
  resultado: status === 'passed' ? 'passou' : 'falhou',
  tipo: kind,
  tela: screen,
  esperado: expected,
  obtido: observed,
  passos: steps.map((step) => ({ id: step.id, passo: step.text, situacao: step.status })),
  vendaDeTeste: data
    ? { valorEmCentavos: data.cents, parcelas: data.installments, observacao: data.note }
    : 'não registrada',
  camposDaTela: fields,
  registrosDoProduto: truth ?? 'não consultados, porque o teste parou antes da comparação',
})

function failureFacts({ spec, run, history }: FailureRecord) {
  return {
    teste: { titulo: spec.title, arquivo: spec.file, passos: spec.steps, leitura: specLines(spec) },
    regraAprovada: spec.rule,
    versaoDoProduto: run.version,
    falha: runFacts(run),
    execucoesAnteriores: history.map(({ pipeline, screen, status, time }) => ({
      pipeline,
      tela: screen,
      resultado: status === 'passed' ? 'passou' : 'falhou',
      quando: time,
    })),
  }
}

/** Material of the first call: only what the failed run recorded. */
export const hypothesisContext = (failure: FailureRecord) =>
  JSON.stringify(failureFacts(failure), undefined, 2)

/** Material of the second call, with the results of the checks that really ran. */
export const diagnosisContext = (
  failure: FailureRecord,
  hypothesis: Hypothesis,
  checks: CheckResult[],
) =>
  JSON.stringify(
    {
      ...failureFacts(failure),
      suaHipotese: hypothesis,
      verificacoesExecutadas: checks.map((item) => ({
        verificacao: item.check,
        titulo: item.title,
        esperado: item.expected,
        obtido: item.observed,
        confere: item.matches,
        execucao: runFacts(item.run),
      })),
    },
    undefined,
    2,
  )

function sentence(source: Record<string, unknown>, name: string, limit = 6000) {
  const value = source[name]
  if (typeof value !== 'string' || !value.trim() || value.length > limit)
    throw new InvalidAnswer(`O campo "${name}" da resposta está vazio, ausente ou longo demais.`)
  return value
}
function sentences(source: Record<string, unknown>, name: string) {
  const value = source[name]
  if (!Array.isArray(value) || value.length > 10)
    throw new InvalidAnswer(`A lista "${name}" da resposta não é válida.`)
  return value.map((item: unknown) => sentence({ [name]: item }, name))
}
function choice<T extends string>(value: unknown, options: readonly T[], name: string): T {
  const found = options.find((option) => option === value)
  if (!found) throw new InvalidAnswer(`O campo "${name}" usa um valor fora da lista.`)
  return found
}
function record(value: unknown) {
  if (!isRecord(value)) throw new InvalidAnswer('A resposta não tem o formato pedido.')
  return value
}

/** Validate the first answer. Nothing in it is corrected or shortened. */
export function readHypothesis(value: unknown): Hypothesis {
  const source = record(value)
  const { cases } = source
  if (!Array.isArray(cases) || cases.length < 1 || cases.length > 6)
    throw new InvalidAnswer('A resposta precisa trazer de um a seis casos.')
  return {
    understanding: sentence(source, 'understanding'),
    hypothesis: sentence(source, 'hypothesis'),
    cases: cases.map((entry): SuggestedCase => {
      const item = record(entry)
      return {
        title: sentence(item, 'title', 500),
        reason: sentence(item, 'reason'),
        expected: sentence(item, 'expected'),
        check: choice(item.check, [...checkNames, 'none' as const], 'check'),
      }
    }),
  }
}

function readChange(value: unknown): FieldChange | undefined {
  if (value === null || value === undefined) return undefined
  const source = record(value)
  return {
    step: sentence(source, 'step', 60),
    from: sentence(source, 'from', 60),
    to: sentence(source, 'to', 60),
  }
}

/** Validate the second answer. A change next to another cause contradicts itself. */
export function readDiagnosis(value: unknown): Diagnosis {
  const source = record(value)
  const cause = choice(source.cause, causes, 'cause')
  const change = readChange(source.change)
  if (change && cause !== 'automation')
    throw new InvalidAnswer('A resposta propõe mudar o teste, mas não aponta falha da automação.')
  return {
    cause,
    explanation: sentence(source, 'explanation'),
    evidence: sentences(source, 'evidence'),
    gaps: sentences(source, 'gaps'),
    change,
  }
}
