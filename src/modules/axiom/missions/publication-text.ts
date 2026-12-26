/*
 * Report of a real investigation, written for the developer who will reproduce it. It is built
 * only from the recorded program and evidence. It tells no cause and counts no defects.
 */
import { plural } from '../format.js'
import { publicText } from '../proofs/capture/records.js'
import { reviewCasesOf } from './agent-cases.js'
import type { CaseProgram, ProgramStep } from './agent-model.js'
import type { CaseResult, CaseSpec, Evidence } from './model.js'
import { money } from './money.js'
import type { Attempt } from './store-attempts.js'
import { casesOf, resultsOf } from './store-records.js'
import type { Ports } from './worker-context.js'
import { specsOf } from './worker-run.js'

/** What the publication already decided about the text. */
interface ReportFrame {
  /** Sentences about the scope, which are never left out. */
  notices: string[]
  review: string
  limits: string[]
  /** Largest number of characters of the whole text. */
  max: number
}

interface FailedCase {
  spec: CaseSpec
  results: CaseResult[]
  first: Evidence
  /** Objection of the reviewer, when there is one. */
  note: string
}

const limitsRoom = 900
/** Room to name the cases that may be left out. Nothing is kept when every case has its place. */
const omittedRoom = (cases: number) => (cases === 0 ? 0 : 75 + cases * 'CT-01, '.length)

/** One protected line. The protection comes before the cut, so half of a secret is never left. */
function line(text: string, max = 200): string {
  const safe = publicText(text).replace(/\r?\n/g, String.raw`\n`)
  if (safe.length <= max) return safe
  return `${safe.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')}… (cortado aqui)`
}

function failedCases(ports: Ports, attempt: Attempt): FailedCase[] {
  const specs = specsOf(ports, attempt)
  const results = resultsOf(ports.store, attempt.id)
  const planned = casesOf(ports.store, attempt.id).flatMap(({ caseId, status, note }) => {
    const spec = specs.get(caseId)
    const own = results.filter((result) => result.caseId === caseId)
    return spec ? [{ spec, status, note, results: own }] : []
  })
  return [...planned, ...reviewCasesOf(ports.store, attempt.id)].flatMap((item) => {
    const first = item.results.find((result) => result.status === 'failed')?.evidence
    const { spec, note } = item
    return item.status === 'failed' && first ? [{ spec, note, results: item.results, first }] : []
  })
}

function stepText(step: ProgramStep): string {
  switch (step.action) {
    case 'create-sale': {
      const parts = plural(step.installments, 'parcela', 'parcelas')
      return `Criar ${step.sale}: ${money(step.cents)}, ${parts}, data ${step.date}.`
    }
    case 'cancel-sale':
      return step.simultaneous === 1
        ? `Cancelar ${step.sale}.`
        : `Enviar ${step.simultaneous} pedidos de cancelamento de ${step.sale} ao mesmo tempo.`
    case 'edit-note':
      return `Salvar na observação de ${step.sale}: "${line(step.note, 120)}"`
    case 'send-receipt':
      return `Pedir o envio do comprovante de ${step.sale}.`
  }
}

/** Real numbers of the sales that the steps call by a name. Sales are listed as created. */
function salesText({ steps }: CaseProgram, { subject }: Evidence): string[] {
  const names = steps.flatMap((step) => (step.action === 'create-sale' ? [step.sale] : []))
  const ids = subject.replace(/^Vendas? /, '').split(', ')
  if (ids.length !== names.length) return []
  const pairs = names.map((name, index) => `${name} é ${ids[index]}`)
  return [line(`Nos resultados abaixo, ${pairs.join(', ')}.`, 300)]
}

const label = (reading: string) => reading.split(': ', 1).join('')
const valueOf = (reading: string) => reading.slice(label(reading).length + 2)

/** Both sides of a comparison. When one has to be hidden, the other could reveal it. */
function sides(expected: string, observed: string, max: number): string {
  return `Esperado: ${line(expected, max)}. Observado: ${line(observed, max)}.`
}

/** Tell each check that differed apart from the ones that matched. */
function comparisonText({ expected, observed }: Evidence, checks: number): string[] {
  // A search entry can contain the same colon as a label. Protect the whole reading first.
  const isPrivate = (text: string) => publicText(text) !== text.slice(0, 1000)
  if (isPrivate(expected) || isPrivate(observed))
    return ['Esperado e observado ocultos pela proteção de dados.']
  const wanted = expected.split('; ')
  const found = observed.split('; ')
  // A text of the test may have the separator. Then the two sides are shown whole.
  if (wanted.length !== checks || found.length !== checks) return [sides(expected, observed, 350)]
  const equal = wanted.filter((reading, index) => reading === found[index]).map(label)
  return [
    'Diferenças encontradas:',
    ...wanted.flatMap((reading, index) => {
      const read = found[index] ?? ''
      if (reading === read) return []
      return [`- ${line(label(reading), 100)}. ${sides(valueOf(reading), valueOf(read), 80)}`]
    }),
    ...(equal.length > 0 ? [`Conferido sem diferença: ${line(equal.join('; '), 250)}.`] : []),
  ]
}

function ruleText(ports: Ports, attempt: Attempt, { rule, origin }: CaseSpec): string {
  const ticket = ports.catalog.tickets.find((entry) => entry.number === attempt.ticketNumber)
  const text =
    ports.catalog.rules(attempt.ticketNumber).find((entry) => entry.id === rule)?.text ??
    ticket?.criteria.find((_text, index) => rule === `aceite-${index + 1}`)
  return line(text === undefined ? origin : `${origin}: ${text}`, 250)
}

function executionsText({ results }: FailedCase): string {
  const failures = results.filter((result) => result.status === 'failed')
  const total = plural(results.length, 'execução', 'execuções')
  const list = failures.map(({ agent, evidence }) => `${evidence.subject} (${agent})`).join(', ')
  return `Falhou em ${failures.length} de ${total}, cada uma com dados novos: ${line(list, 250)}.`
}

/** Everything about one case. Without room for the steps, it tells where they are. */
function caseText(item: FailedCase, withSteps: boolean): string[] {
  const { spec, first, note } = item
  const steps = spec.program?.steps ?? []
  const numbered = steps.map((step, index) => `${index + 1}. ${stepText(step)}`)
  return [
    `${spec.id}${spec.id.startsWith('RV-') ? ', caso escrito pelo revisor' : ''}`,
    `Cenário testado (objetivo do teste, não a falha): ${line(spec.title)}`,
    ...(withSteps ? ['Passos para reproduzir:', ...numbered] : ['Passos: veja na investigação.']),
    ...(spec.program ? salesText(spec.program, first) : []),
    ...comparisonText(first, spec.program?.checks.length ?? 0),
    executionsText(item),
    ...(first.caution === undefined ? [] : [`Atenção: ${line(first.caution, 300)}`]),
    ...(note === '' ? [] : [`Observação da revisão: ${line(note, 250)}`]),
  ]
}

/** Cases under the rule that each one checks, while there is room. None disappears in silence. */
function casesText(ports: Ports, attempt: Attempt, items: FailedCase[], room: number): string[] {
  const rules = [...new Set(items.map(({ spec }) => spec.rule))]
  const ordered = rules.flatMap((rule) => items.filter(({ spec }) => spec.rule === rule))
  const texts: string[] = []
  const omitted: string[] = []
  let left = room
  let current: string | undefined
  for (const [index, item] of ordered.entries()) {
    const reserved = omittedRoom(omitted.length + ordered.length - index - 1)
    const { rule, id } = item.spec
    const heading =
      rule === current ? [] : ['', `Regra citada. ${ruleText(ports, attempt, item.spec)}`]
    const text = [true, false]
      .map((withSteps) => [...heading, '', ...caseText(item, withSteps)].join('\n'))
      .find((option) => option.length + reserved < left)
    if (text === undefined) {
      omitted.push(id)
      continue
    }
    texts.push(text)
    left -= text.length + 1
    current = rule
  }
  if (omitted.length === 0) return texts
  const names = line(omitted.join(', '), 140)
  return [...texts, '', `Também falharam, sem espaço neste texto: ${names}. Veja na investigação.`]
}

/** Limits of the attempt, without the failures of the reviewer that the text already tells. */
function limitsText(limits: string[], items: FailedCase[]): string[] {
  const told = items.map(({ spec }) => `${spec.id}, caso do revisor, falhou: `)
  const open = limits.filter((limit) => !told.some((start) => limit.startsWith(start)))
  const shown: string[] = []
  let left = limitsRoom
  for (const limit of open) {
    const text = `- ${line(limit, 260)}`
    if (text.length > left) break
    shown.push(text)
    left -= text.length + 1
  }
  const rest = open.length - shown.length
  if (rest > 0) shown.push(`- Há mais ${plural(rest, 'limite', 'limites')} na investigação.`)
  return shown.length > 0 ? ['', 'Limites:', ...shown] : []
}

/** Write the report of a failed attempt of real agents, within `max` characters. */
export function agentReport(ports: Ports, attempt: Attempt, frame: ReportFrame): string {
  const items = failedCases(ports, attempt)
  const ticket = ports.catalog.tickets.find((entry) => entry.number === attempt.ticketNumber)
  const count = plural(items.length, 'cenário terminou', 'cenários terminaram')
  const head = [
    `Chamado #${attempt.ticketNumber}: ${line(ticket?.title ?? '')}`,
    `Versão ${attempt.version}, base ${attempt.base}. Laboratório local, com dados sintéticos.`,
    '',
    `Pedido do chamado (relato recebido, não é resultado de teste): ${line(ticket?.summary ?? '', 250)}`,
    ...frame.notices,
    '',
    `Comprovado nos testes: ${count} com resultado diferente do que a regra pede. Cenários diferentes podem mostrar a mesma falha, por isso este número não conta defeitos. A causa não foi comprovada.`,
  ]
  const tail = ['', `Revisão: ${frame.review}.`, ...limitsText(frame.limits, items)]
  const room = frame.max - [...head, ...tail].join('\n').length - 1
  return [...head, ...casesText(ports, attempt, items, room), ...tail].join('\n')
}
