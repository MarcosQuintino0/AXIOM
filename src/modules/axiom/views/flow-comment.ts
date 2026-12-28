import { statusOf } from '../design/status.js'
import { type Check, checks } from '../evidence.js'
import { plural } from '../format.js'
import type { RecordView } from '../journal.js'
import {
  consistency,
  gapsIn,
  passingTest,
  resultState,
  scope,
  sentence,
  type Verdict,
  version,
} from './flow-record.js'

/** Below the field limit of 4000, because the browser sends each line break as two characters. */
const limit = 3800
const order: Check['status'][] = ['failed', 'unknown', 'passed']

const flat = (text: string) => text.replaceAll(/\s+/g, ' ').trim()

function returned(value: string) {
  if (value === passingTest) return 'o teste passou'
  return value === 'não informado' ? 'sem resultado' : flat(value)
}

function outcome({ expected, actual, repeat }: Check) {
  if (expected === passingTest && actual === expected && repeat === expected)
    return 'o teste passou nas duas rodadas'
  const wanted = expected === passingTest ? 'o teste passar' : flat(expected)
  const again = repeat === actual ? '' : `, na repetição ${returned(repeat)}`
  return `esperado ${wanted}, retornado ${returned(actual)}${again}`
}

const line = (check: Check) =>
  `- ${flat(check.name)} (${statusOf('check', check.status).label}): ${outcome(check)}.`

/** As many whole lines as fit. What is left out is counted, never dropped in silence. */
function fitting(lines: string[], room: number) {
  const kept: string[] = []
  let size = 0
  for (const text of lines) {
    size += text.length + 1
    if (size > room) break
    kept.push(text)
  }
  const missing = lines.length - kept.length
  if (missing)
    kept.push(`- Mais ${plural(missing, 'verificação', 'verificações')} no registro completo.`)
  return kept
}

function head(run: RecordView, verdict: Verdict) {
  const kind = run.item.startsWith('SIM-') ? 'Chamado simulado' : 'Chamado'
  return [
    `Teste de QA: ${flat(run.title).slice(0, 300)}`,
    `${kind} ${flat(run.item)}`,
    `Versão: ${version(run) ?? 'não informada'}`,
    `Parecer: ${statusOf('run', resultState(run, verdict)).label}`,
    sentence(run, verdict),
  ]
}

function limits(run: RecordView) {
  const review = consistency(run)
  const pending = review === 'Sem falhas' ? [] : [`Revisão dos registros: ${flat(review)}.`]
  const gaps = gapsIn(run).length
  const open = gaps
    ? [`Este resultado não aprova o chamado. Lacunas no registro completo: ${gaps}.`]
    : []
  return ['', ...pending, `Limites: ${scope(run)}`, ...open]
}

/** Comment ready to paste in the ticket, built only from the recorded evidence. */
export function readyComment(run: RecordView, verdict: Verdict) {
  const start = head(run, verdict)
  const end = limits(run)
  const sorted = (checks(run) ?? []).toSorted(
    (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
  )
  // Room left after the fixed lines, the section title and the line that counts the rest.
  const room = limit - [...start, ...end].join('\n').length - 100
  const list = sorted.length ? ['', 'Verificações:', ...fitting(sorted.map(line), room)] : []
  return [...start, ...list, ...end].join('\n').slice(0, limit)
}
