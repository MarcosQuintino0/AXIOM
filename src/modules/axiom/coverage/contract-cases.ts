/** Cases calculated from an API contract. A limit that the contract does not give has no case. */
import { type Doubt, openContract, type Request, requestOf } from './contract-request.js'
import {
  type Attempt,
  attemptsOf,
  describe,
  doubtsOf,
  type Field,
  type Location,
} from './contract-values.js'
import { type Area, type Case, idOf, type Rule } from './model.js'
import type { SourceFile } from './sources.js'

export { attemptsOf, type Field }

interface Answers {
  accept: string
  refuse: string
}
export interface Derived {
  rules: Rule[]
  cases: Case[]
}

/** The contract must give exactly one answer of each kind. Two answers are not a rule. */
export function answersOf(codes: readonly string[]): Answers {
  const only = (list: string[]) => (list.length === 1 ? (list[0] ?? '') : '')
  return {
    accept: only(codes.filter((code) => /^2\d\d$/.test(code))),
    refuse: only(codes.filter((code) => code === '400' || code === '422')),
  }
}

interface Operation {
  area: Area
  file: SourceFile
  answers: Answers
}

const title = (file: SourceFile) => file.path.split('/').at(-1) ?? file.path

/** Name of the place where each field travels. */
const placeNames: Record<Location, string> = {
  body: 'campo',
  formData: 'campo',
  query: 'parâmetro',
  header: 'cabeçalho',
  cookie: 'cookie',
  path: 'parâmetro do endereço',
}
const placeOf = (field: Field) => placeNames[field.location ?? 'body']

/** The place is part of the name, because the body and the address can repeat it. */
function ruleFor({ area, file }: Operation, text: string, field?: Field): Rule {
  const key = field ? `${area.id}#${field.location ?? 'body'}:${field.field}` : `${area.id}#`
  return {
    id: idOf('r', 'contract', key),
    key,
    text,
    file: file.key,
    title: title(file),
    line: lineOf(file.content, area.path),
    section: field ? `${area.detail} · ${placeOf(field)} ${field.field}` : area.detail,
    origin: 'contract',
  }
}
/** Line of the operation in the contract, or zero when it is written in another way. */
function lineOf(content: string, path: string) {
  const position = content.indexOf(JSON.stringify(path))
  return position < 0 ? 0 : content.slice(0, position).split('\n').length
}

const blank = {
  steps: [],
  expected: '',
  input: '',
  missing: '',
  next: '',
  observed: '',
  risk: 'medium',
  origin: 'derived',
} as const

/** A question about the contract. Nothing is expected until the contract answers it. */
function question(
  { area }: Operation,
  rule: Rule | undefined,
  text: { kind: string; title: string; missing: string },
): Case {
  return {
    ...blank,
    steps: [],
    id: idOf('c', rule?.id ?? area.id, text.kind),
    area: area.id,
    ...(rule && { rule: rule.id }),
    state: 'question',
    kind: text.kind,
    title: text.title,
    why: 'Sem essa informação, uma sugestão poderia transformar um erro atual em regra.',
    missing: text.missing,
    next: 'Complete o contrato da API ou confirme a regra com quem cuida do produto.',
  }
}

function fieldCase(operation: Operation, rule: Rule, field: Field, attempt: Attempt): Case {
  const { area, answers } = operation
  const code = attempt.accepted ? answers.accept : answers.refuse
  const name = `${placeOf(field)} ${field.field}`
  const save =
    area.method === 'GET' ? '' : ' Consulte o registro para conferir o que ficou gravado.'
  return {
    ...blank,
    id: idOf('c', rule.id, attempt.kind),
    area: area.id,
    rule: rule.id,
    state: 'defined',
    kind: attempt.kind,
    title: `${field.field} · ${attempt.title}`,
    why: attempt.why,
    steps: [
      `Prepare um pedido válido para ${area.detail}, com dados sintéticos.`,
      attempt.kind === 'absent'
        ? `Retire o ${name} do pedido.`
        : `Troque somente o ${name} por: ${attempt.input}.`,
      `Envie o pedido e confira o código da resposta.${save}`,
    ],
    input: attempt.input,
    expected: `${attempt.accepted ? 'Aceitar' : 'Recusar'} · ${code}`,
    risk: attempt.accepted ? 'medium' : 'high',
  }
}

/** Ask what the calculation left out of a field that has other cases. */
function restricted(operation: Operation, rule: Rule, field: Field): Case[] {
  const doubts = doubtsOf(field)
  if (!doubts.length) return []
  return [
    question(operation, rule, {
      kind: 'restricted',
      title: `Qual valor ${field.field} aceita com todas as restrições?`,
      missing: `Parte de ${field.field} ficou sem caso calculado. Motivo: ${doubts.join('; ')}.`,
    }),
  ]
}

function fieldCases(operation: Operation, field: Field): Derived {
  const { accept, refuse } = operation.answers
  // Only answers bring this field, so no request is wrong without it.
  if (field.readOnly) return { rules: [ruleFor(operation, describe(field), field)], cases: [] }
  const codes = [accept && `Aceito: ${accept}.`, refuse && `Recusado: ${refuse}.`].filter(Boolean)
  const rule = ruleFor(operation, [describe(field), ...codes].join(' '), field)
  if (field.review || !field.type) {
    const why = field.reasons?.length ? ` Motivo: ${field.reasons.join('; ')}.` : ''
    const missing = `O contrato descreve ${field.field} de um jeito que não dá para calcular limites.${why}`
    const text = { kind: 'compound', title: `Quais valores ${field.field} aceita?`, missing }
    return { rules: [rule], cases: [question(operation, rule, text)] }
  }
  const cases = attemptsOf(field)
    .filter((attempt) => (attempt.accepted ? accept : refuse))
    .map((attempt) => fieldCase(operation, rule, field, attempt))
  return { rules: [rule], cases: [...cases, ...restricted(operation, rule, field)] }
}

/** The documented answer of a complete request. */
function validCase(operation: Operation): Derived {
  const { area, answers } = operation
  const code = answers.accept
  const name = `${area.method} ${area.path}`
  const rule = ruleFor(operation, `${name} responde ${code} para um pedido válido.`)
  const valid: Case = {
    ...blank,
    id: idOf('c', rule.id, 'valid'),
    area: area.id,
    rule: rule.id,
    state: 'defined',
    kind: 'valid',
    title: 'Pedido válido',
    why: 'É o caminho principal da operação. Se ele falhar, ninguém conclui a tarefa.',
    steps: [
      `Prepare um pedido para ${area.detail} com todos os campos dentro do contrato.`,
      'Envie o pedido e confira o código da resposta.',
      'Compare os campos da resposta com o que o contrato descreve.',
    ],
    input: 'Todos os campos válidos',
    expected: `Aceitar · ${code}`,
    risk: 'high',
  }
  return { rules: [rule], cases: [valid] }
}

function answerQuestions(operation: Operation, fields: readonly Field[]): Case[] {
  const { accept, refuse } = operation.answers
  const list: Case[] = []
  if (!accept)
    list.push(
      question(operation, undefined, {
        kind: 'no-success',
        title: 'Qual código a operação devolve quando dá certo?',
        missing: 'O contrato não informa um único código de sucesso.',
      }),
    )
  if (!refuse && fields.some((field) => !field.readOnly))
    list.push(
      question(operation, undefined, {
        kind: 'no-refusal',
        title: 'Qual código a operação devolve para dados inválidos?',
        missing: 'O contrato não informa um único código de recusa entre 400 e 422.',
      }),
    )
  return list
}

const doubtTitles: Record<Doubt['kind'], string> = {
  'unread-body': 'Quais campos o pedido aceita?',
  'unread-parameters': 'Quais parâmetros a operação aceita?',
}

function operationCases(operation: Operation, { fields, doubts }: Request): Derived {
  const parts = [
    ...(operation.answers.accept ? [validCase(operation)] : []),
    ...fields.map((field) => fieldCases(operation, field)),
  ]
  const unread = doubts.map(({ kind, missing }) =>
    question(operation, undefined, { kind, title: doubtTitles[kind], missing }),
  )
  const cases = [...parts.flatMap((part) => part.cases), ...answerQuestions(operation, fields)]
  return { rules: parts.flatMap((part) => part.rules), cases: [...cases, ...unread] }
}

/** Calculate the cases of every documented operation. No agent takes part in it. */
export function contractCases(areas: readonly Area[], files: readonly SourceFile[]): Derived {
  const contracts = new Map(
    files
      .filter((file) => file.kind === 'contract')
      .map((file) => [file.key, { file, contract: openContract(file.content) }]),
  )
  const parts = areas.flatMap((area) => {
    const { file, contract } = contracts.get(area.file) ?? {}
    const request = contract && area.method && requestOf(contract, area.path, area.method)
    if (!file || !request) return []
    return [operationCases({ area, file, answers: answersOf(request.codes) }, request)]
  })
  return {
    rules: parts.flatMap((part) => part.rules),
    cases: parts.flatMap((part) => part.cases),
  }
}
