/** One case, from the question to the evidence. The list and the page of the case share it. */
import { code, esc, href, lucide, notice, v2Link } from '../design/components.js'
import { disclosure, records } from '../design/v2-detail.js'
import { plural } from '../format.js'
import type { CaseProgram } from '../missions/agent-model.js'
import type {
  AttemptView,
  CaseResult,
  CaseSpec,
  CaseStatus,
  CaseView,
  Evidence,
} from '../missions/model.js'
import { money } from '../missions/money.js'
import type { Proof } from '../proofs/model.js'
import { findingOf } from './case-findings.js'
import { isWhole, type Reading, readingsOf, saleName, salesIn, saleText } from './case-readings.js'
import { caseMark, conclusive, decisive } from './case-shared.js'
import { plannedChecks, programSteps } from './mission-program.js'
import { clock, isOpen, missionHref } from './mission-shared.js'

/** What other parts of the page know about a case. Everything is optional while it runs. */
export interface CaseExtras {
  params?: URLSearchParams
  /** Proof of the execution that explains the result. */
  proof?: Proof | undefined
  /** Rule or acceptance criterion that gives the expected result. */
  basis?: { text: string; linkHtml: string } | undefined
  /** Executions, images and video of this case. Trusted markup. */
  evidenceHtml?: string
}

const row = ({ label, expected, observed, differs, weak }: Reading, colored: boolean) => {
  const off = differs && colored && !weak
  const doubt = weak ? '<small>Sem apoio nas regras. Não sustenta a conclusão.</small>' : ''
  const sign = off ? `${lucide('circle-x', 15)}<span class="sr">Diferente: </span>` : ''
  return `<tr${off ? ' class="v2-differs"' : ''}><th scope="row">${esc(label)}${doubt}</th><td>${esc(expected || 'Não informado')}</td><td${off ? ' class="v2-off"' : ''}>${sign}${esc(observed || 'Não informado')}</td></tr>`
}

function table(caption: string, rowsHtml: string[]) {
  const title = caption ? `<caption>${esc(caption)}</caption>` : ''
  return `<table class="v2-readings">${title}<thead><tr><th scope="col">Verificação</th><th scope="col">Esperado</th><th scope="col">Obtido</th></tr></thead><tbody>${rowsHtml.join('')}</tbody></table>`
}

/**
 * Every check of one execution, with one table for each sale, whose number is written once. A
 * difference has a colour only when `colored`, because it may not support a conclusion.
 */
export function readingsTable(
  compared: Pick<Evidence, 'subject' | 'expected' | 'observed' | 'matches' | 'caution'>,
  colored: boolean,
  plan?: number | CaseProgram,
) {
  const readings = readingsOf(compared, plan)
  const bySale = Map.groupBy(readings, (item) => item.sale)
  return [...bySale]
    .map(([sale, items]) =>
      table(
        saleName(sale) || saleText(compared.subject),
        items.map((item) => row(item, colored)),
      ),
    )
    .join('')
}

/** Expected and observed of one scenario. */
export function comparison(item: CaseView) {
  const evidence = decisive(item)?.evidence
  if (!evidence) return ''
  return readingsTable(evidence, conclusive(item, evidence), item.spec.program)
}

/** The checks of a case that did not run have no obtained value, and the table says so. */
function plannedTable({ program }: CaseSpec) {
  if (!program) return ''
  const checks = plannedChecks(program)
  const several = new Set(checks.map(({ sale }) => sale)).size > 1
  const rows = checks.map(({ sale, label, expected }) =>
    row(
      {
        sale,
        label: several ? `${label} (${sale})` : label,
        expected,
        observed: 'Ainda não executado',
        differs: false,
      },
      false,
    ),
  )
  return table('', rows)
}

const created = ({ program }: CaseSpec) =>
  (program?.steps ?? []).filter((step) => step.action === 'create-sale')

/** Name of each sale of the program after the laboratory numbered it. */
function saleNames(spec: CaseSpec, subject: string) {
  const steps = created(spec)
  const ids = salesIn(subject)
  const known = ids.length === steps.length
  if (steps.length === 1) return () => 'a venda'
  const names = new Map(
    steps.map(({ sale }, at) => [sale, known ? saleName(ids[at] ?? '').toLowerCase() : sale]),
  )
  return (alias: string) => `a ${names.get(alias) ?? alias}`
}

const saleData = (name: string, cents: number, installments: number, date: string) =>
  `${name}: ${money(cents)}, ${plural(installments, 'parcela', 'parcelas')}, data ${date.split('-').reverse().join('/')}`

/** The synthetic sales of the case, from its program or from what was recorded. */
function dataOf(spec: CaseSpec, subject: string, proof: Proof | undefined): string[] {
  const steps = created(spec)
  const ids = salesIn(subject)
  if (steps.length)
    return steps.map(({ cents, installments, date }, at) => {
      const name = ids.length === steps.length ? saleName(ids[at] ?? '') : `Venda ${at + 1}`
      return saleData(name, cents, installments, date)
    })
  const states = new Map((proof?.steps ?? []).flatMap(({ after }) => after).map((s) => [s.id, s]))
  return ids.map((id) => {
    const state = states.get(id)
    return state
      ? saleData(saleName(id), state.cents, state.installments.length, state.date)
      : saleName(id)
  })
}

function stepsOf(spec: CaseSpec, subject: string, proof: Proof | undefined) {
  if (spec.program) return programSteps(spec.program, saleNames(spec, subject))
  return (proof?.steps ?? []).filter(({ origin }) => origin !== 'read').map(stepLabel)
}
/** A recorded step with the number of the sale as a person says it. */
export const stepLabel = ({ label }: Pick<Proof['steps'][number], 'label'>) => saleText(label)

const list = (items: string[], tag: 'ol' | 'ul') =>
  `<${tag}>${items.map((item) => `<li class="v2-literal">${esc(item)}</li>`).join('')}</${tag}>`
const section = (title: string, bodyHtml: string) =>
  bodyHtml ? `<section><h3>${title}</h3>${bodyHtml}</section>` : ''

/** Why the case exists: the rule in full and the words of who proposed it. */
function objective({ spec }: CaseView, { basis }: CaseExtras) {
  const who = spec.author ? `, segundo ${spec.author}` : ''
  const reason = spec.reason
    ? `<p class="v2-quiet">Por que testar${esc(who)}: <span class="v2-literal">${esc(spec.reason)}</span></p>`
    : ''
  // The origin is only a code such as `Regra FIN-018`, so it gives its place to the sentence.
  const text = basis ? `<p>${esc(basis.text)}</p>` : `<p>${esc(spec.origin)}</p>`
  return section('O que este teste confere', text + reason + (basis?.linkHtml ?? ''))
}

/** What happened, in one sentence. A case without conclusion never tells a raw difference. */
function outcomeText(item: CaseView, proof: Proof | undefined) {
  const result = decisive(item)
  if (!result) return `<p>${esc(item.note || 'Este caso não foi executado.')}</p>`
  const { evidence } = result
  if (item.status === 'failed') {
    const finding = findingOf({ spec: item.spec, evidence, proof })
    return finding ? `<p class="v2-finding">${finding.detailHtml}</p>` : ''
  }
  const checks = readingsOf(evidence, item.spec.program).length
  return item.status === 'passed'
    ? `<p>${checks === 1 ? 'A verificação deu o resultado esperado.' : `As ${checks} verificações deram o resultado esperado.`}</p>`
    : ''
}

/** What limits the conclusion. The same sentence is not repeated. */
function warnings(item: CaseView) {
  const evidence = decisive(item)?.evidence
  const told = new Set<string>()
  const say = (text: string | undefined, lead: string) => {
    if (!text || told.has(text) || [...told].some((other) => other.includes(text))) return ''
    told.add(text)
    return notice('warn', saleText(text), { lead })
  }
  const notes = evidence
    ? [
        say(item.note, item.status === 'unknown' ? 'Sem conclusão.' : 'Observação da revisão.'),
        say(evidence.inconclusive, 'Sem conclusão.'),
        say(evidence.caution, 'O que a evidência não prova.'),
      ].join('')
    : ''
  return notes && `<div class="v2-notices">${notes}</div>`
}

const eventTime = (time: string) => (/^\d{4}-/.test(time) ? clock(time) : time)

function resultRecord(result: CaseResult, real: boolean) {
  const agent = `${result.agent}${real ? '' : ' simulado'}`
  return `<li>${esc(agent)}, rodada ${Number(result.round)}, ${esc(result.evidence.subject)}, ${esc(clock(result.time))} · ${code(result.digest.slice(0, 12))}</li>`
}

/** Identifiers, raw sequence and digests, for who has to audit the case. */
function technical(
  attempt: AttemptView,
  item: CaseView,
  isPage: boolean,
  params?: URLSearchParams,
) {
  const { spec, results } = item
  const { rule, id } = spec
  const link = isPage
    ? ''
    : v2Link({
        href: missionHref(attempt.id, id, params),
        label: 'Abrir página do caso',
        icon: 'arrow-right',
        kind: 'link',
        name: `Abrir página do caso ${id}`,
      })
  const real = attempt.team.mode === 'agents'
  const executions = results.map((result) => resultRecord(result, real)).join('')
  const timeline = decisive(item)?.evidence.timeline ?? []
  const events = timeline.map((entry) => ({ ...entry, time: eventTime(entry.time) }))
  return disclosure(
    { id: `case-records-${id}`, label: 'Detalhes técnicos', kind: 'more' },
    `<p class="v2-quiet">Caso ${esc(id)} · ${esc(spec.origin)} · Base ${esc(rule)}</p>${executions && `<h3>Execuções registradas</h3><ul>${executions}</ul>`}${events.length ? `<h3>Sequência observada</h3>${records(events)}` : ''}${link}`,
  )
}

/** Everything about one case. `isPage` leaves out the link to the page that is already open. */
export function caseBody(
  attempt: AttemptView,
  item: CaseView,
  extras: CaseExtras = {},
  isPage = false,
) {
  const { proof, evidenceHtml = '' } = extras
  const { spec } = item
  const subject = decisive(item)?.evidence.subject ?? ''
  const data = dataOf(spec, subject, proof)
  const steps = stepsOf(spec, subject, proof)
  const checks = item.results.length ? comparison(item) : plannedTable(spec)
  return [
    outcomeText(item, proof),
    warnings(item),
    '<div class="v2-case-plan">',
    objective(item, extras),
    section('Dados usados', data.length ? list(data, 'ul') : ''),
    section('Passos', steps.length ? list(steps, 'ol') : ''),
    '</div>',
    section('Esperado e obtido', checks),
    section('Evidências', evidenceHtml),
    technical(attempt, item, isPage, extras.params),
  ].join('')
}

/** One line below the title: the first difference, the reason or how many checks were right. */
function brief(item: CaseView) {
  const evidence = decisive(item)?.evidence
  if (!evidence) return item.note || 'Ainda sem resultado'
  if (item.status === 'unknown') return item.note || 'A evidência não basta para concluir.'
  const readings = readingsOf(evidence, item.spec.program)
  const different = readings.filter(({ differs }) => differs)
  const first = different.find(({ weak }) => !weak)
  if (different.length && !first) return 'Diferença com ressalva. Abra o caso para conferir.'
  if (!first) return plural(readings.length, 'verificação certa', 'verificações certas')
  const label = isWhole(first) ? '' : `${first.label}: `
  const doubt = readings.some(({ weak }) => weak) ? ' · com ressalva' : ''
  return `${label}esperado ${first.expected}, obtido ${first.observed}${doubt}`
}

const tones: Partial<Record<CaseStatus, string>> = { failed: ' v2-case-failed' }

/** One case of the list. It opens in the same place, and its ID keeps it open on a refresh. */
export function caseEntry(attempt: AttemptView, item: CaseView, extras: CaseExtras = {}) {
  const { spec, status } = item
  const isReviewer = (attempt.reviewCases ?? []).includes(item)
  const who = isReviewer ? '<small class="v2-case-who">Caso do revisor</small>' : ''
  const now = status === 'running' ? ' v2-case-now' : ''
  const summary = `<span class="v2-case-name"><strong>${esc(spec.title)}</strong><small>${esc(brief(item))}</small>${who}</span>${caseMark(status, isOpen(attempt))}`
  return `<details class="v2-case${tones[status] ?? ''}${now}" id="case-${esc(spec.id)}"><summary>${summary}</summary><div class="v2-case-body" id="${esc(caseAnchor(spec.id))}">${caseBody(attempt, item, extras)}</div></details>`
}

/** Target inside the case, so that the browser opens it when a link leads there. */
const caseAnchor = (id: string) => `caso-${id}`
/** Address of a case in the complete list of its investigation. */
export const caseHref = (attempt: string, id: string, params?: URLSearchParams) =>
  `${missionHref(attempt, undefined, params)}#${caseAnchor(id)}`
/** Address of the page of a rule. */
export const ruleHref = (rule: string, ticket: string) => href('rule', { id: rule, ticket })
