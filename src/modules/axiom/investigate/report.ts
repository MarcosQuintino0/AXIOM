/** The opinion for a person. Only what ran appears as proof. */
import { basename, dirname, join, relative } from 'node:path'

import type { Spent } from './agent.js'
import type { Ran } from './bench.js'
import type { Change } from './changes.js'
import type { Check, Step } from './kit.js'
import type { Accusation, Kind, PlanItem, Verdict } from './plan.js'
import {
  explained,
  failedIn,
  failures,
  isAsked,
  type Origin,
  originOf,
  reproduced,
  type Results,
  type Situation,
  situationOf,
  type TestResult,
  twin,
} from './review.js'
import type { Delivery, Room } from './room.js'

export interface Evidence {
  test: string
  title: string
  steps: Pick<Step, 'label' | 'who' | 'status' | 'sent'>[]
  before: unknown
  after: unknown
  wanted: unknown
  /** The screen where it failed and its film, when the test was looking at one. */
  picture?: string
  video?: string
  /** Every picture and video of the test, relative to the folder of the investigation. */
  files: string[]
}
export interface Defect extends Accusation {
  /** Whether it is something that the request demands. */
  asked: boolean
  origin: Origin
  evidence: Evidence | undefined
}
export interface TestLine {
  id: string
  title: string
  before: string
  after: string
  runs: number
  /** Pictures and videos of the two versions, the delivered one first. */
  files: string[]
}
export interface Report {
  product: string
  request: string
  /** Undefined when the investigation ended before the plan. */
  kind: Kind | undefined
  verdict: Verdict
  /** What the investigator wrote, when the record did not support it. */
  written: Verdict | undefined
  summary: string
  understood: string
  deliveries: Delivery[]
  items: (PlanItem & { situation: Situation; tests: string[]; note: string })[]
  defects: Defect[]
  /** Harm that an older rule of the product already announces. A person decides. */
  cautions: Defect[]
  /** Tests that the investigator refused, with the reason. */
  discarded: { id: string; title: string; why: string }[]
  differences: { key: string; why: string }[]
  /** What AXIOM doubted along the way and how the investigator answered. */
  doubts: string[]
  tests: TestLine[]
  changes: number
  /** Changed files that no test goes through. */
  unexercised: { file: string; why: string }[]
  untested: string[]
  /** What the product tried to reach on the internet and AXIOM refused. */
  refused: string[]
  turnedOff: string[]
  notes: string[]
  spent: Spent
  at: string
}

const stateOf = (checks: readonly Check[], error: string) => {
  const failed = checks.filter(({ passed }) => !passed).length
  if (error) return 'parou antes do fim'
  const [total, one] = [checks.length, checks.length === 1]
  if (failed) return `${failed} de ${total} ${failed === 1 ? 'falhou' : 'falharam'}`
  return `${total} ${one ? 'passou' : 'passaram'}`
}

const fileOf = (root: string, { folder }: Ran, name: string) =>
  relative(root, join(folder, name)).replaceAll('\\', '/')
const filesOf = ({ before, after }: TestResult, root: string) =>
  [after, ...(before ? [before] : [])].flatMap((ran) =>
    [...ran.steps.flatMap(({ picture }) => picture ?? []), ...ran.videos].map((name) =>
      fileOf(root, ran, name),
    ),
  )

/** The screen of the step where it failed, or a close one. Another screen would mislead a person. */
export function screenOf(
  ran: Ran,
  { after }: Check,
  root: string,
): Pick<Evidence, 'picture' | 'video'> {
  const far = ({ n }: Step) => Math.abs(n - after)
  const near = ran.steps
    .filter((step) => step.picture && far(step) <= 2)
    .toSorted((one, two) => far(one) - far(two))
  const shown = near.find(({ picture }) => picture?.startsWith('marcada')) ?? near[0]
  if (!shown?.picture) return {}
  const picture = fileOf(root, ran, shown.picture)
  return { picture, ...(shown.video && { video: fileOf(root, ran, shown.video) }) }
}

/** The first thing that failed, and something new before something old. */
function evidenceOf(accusation: Accusation, results: Results, root: string): Evidence | undefined {
  const shown = failedIn(accusation, results)
  const isNew = ({ result, check }: (typeof shown)[number]) => twin(result, check)?.passed
  const found = shown.find(isNew) ?? shown[0]
  if (!found) return undefined
  const { result, check: after } = found
  const before = twin(result, after)
  return {
    test: result.id,
    title: result.title,
    steps: result.after.steps
      .filter(({ n, kind }) => n <= after.after && kind === 'pedido')
      .map(({ label, who, status, sent }) => ({
        label,
        who,
        ...(status !== undefined && { status }),
        sent,
      })),
    before: before ? before.got : undefined,
    after: after.got,
    wanted: after.wanted,
    ...screenOf(result.after, after, root),
    files: filesOf(result, root),
  }
}

function line(result: TestResult, { room, root }: Ending): TestLine {
  const { id, title, before, after } = result
  return {
    id,
    title,
    before: before ? stateOf(before.checks, before.error) : 'sem versão anterior',
    after: stateOf(after.checks, after.error),
    runs: room.history.filter((run) => run.id === id).length,
    files: filesOf(result, root),
  }
}

interface Ending {
  room: Room
  product: string
  request: string
  root: string
  spent: Spent
  refused: string[]
  turnedOff: string[]
  /** Whether the original repositories are as they were before the investigation. */
  untouched: boolean
}

function notesOf({ room, spent, untouched }: Ending) {
  const compared = room.deliveries.some(({ before }) => before)
  const ticket = room.plan?.kind === 'chamado'
  const notes: [boolean, string][] = [
    [Boolean(spent.problem), `A conversa terminou antes do fim: ${spent.problem}`],
    [
      !compared && room.plan?.kind !== 'pergunta',
      'Sem versão anterior, a regressão não foi comparada.',
    ],
    [
      ticket && compared && !reproduced(room.results),
      'Nenhum teste mostrou o problema do pedido na versão anterior.',
    ],
    [!untouched, 'O repositório original mudou durante a investigação.'],
  ]
  return [
    ...room.pending.map((it) => `Ficou sem resolver: ${it}`),
    ...notes.filter(([holds]) => holds).map(([, text]) => text),
    ...suspicious(room),
  ]
}

const mentions = (text: string, id: string) => text.split(/[^\p{L}\p{N}_-]+/u).includes(id)

/** A test that was good before and is bad now deserves a second look before it is thrown away. */
const suspicious = ({ opinion, results }: Room) =>
  Object.entries(opinion?.discarded ?? {}).flatMap(([id, why]) => {
    const result = results.get(id)
    const broke = result && failures(result).some((check) => twin(result, check)?.passed)
    return broke
      ? [
          `O teste "${result.title}" passava na anterior, falhou na entregue e foi descartado: ${why}`,
        ]
      : []
  })

/** The answers to the doubts of AXIOM, in words for a person. */
function doubtTexts({ opinion, results }: Room) {
  const titleOf = (id: string) => results.get(id)?.title ?? id
  const about: Readonly<Record<string, (id: string) => string>> = {
    sumiu: (id) => `Uma verificação de "${titleOf(id)}" falhou e depois foi trocada`,
    instavel: (id) => `Em "${titleOf(id)}", algo falhou uma vez e depois passou`,
    recusa: (id) => `Em "${titleOf(id)}", o sistema recusou um passo antes da falha`,
    plano: () => 'Uma exigência saiu do plano',
    reproducao: () => 'O problema do pedido não apareceu na versão anterior',
  }
  return Object.entries(opinion?.doubts ?? {}).map(([key, why]) => {
    const [kind = '', id = ''] = key.split(/ (.*)/s)
    return `${about[kind]?.(id) ?? key}: ${why}`
  })
}

/** What the investigator concluded, with the evidence of each accusation. */
function conclusions({ opinion, plan, results }: Room, root: string) {
  if (!opinion) return { items: [], defects: [], cautions: [], discarded: [], differences: [] }
  const detailed = (it: Accusation): Defect => ({
    ...it,
    asked: isAsked(it, { plan, results, opinion }),
    origin: originOf(it, results),
    evidence: evidenceOf(it, results, root),
  })
  return {
    items: (plan?.items ?? []).map((item) => {
      const given = opinion.answers[item.id]
      const tests = [...new Set((given?.proofs ?? []).map(({ test }) => test))]
      return { ...item, situation: situationOf(given, results), tests, note: given?.note ?? '' }
    }),
    defects: opinion.defects.map(detailed),
    cautions: opinion.cautions.map(detailed),
    discarded: Object.entries(opinion.discarded).map(([id, why]) => {
      return { id, title: results.get(id)?.title ?? id, why }
    }),
    differences: Object.entries(opinion.differences)
      .filter(([, why]) => !/^defeito\b/i.test(why))
      .map(([key, why]) => ({ key, why })),
  }
}

/** Changed files that the opinion names without any test that ran. */
const unexercised = (real: readonly Change[], { opinion, results }: Room) =>
  real.flatMap(({ file }) => {
    const why = explained(file, opinion?.changes ?? {})
    return why && ![...results.keys()].some((id) => mentions(why, id)) ? [{ file, why }] : []
  })

/** The opinion never concludes more than the record supports. */
function answerOf({ opinion, plan, pending }: Room) {
  const verdict = opinion && !pending.length ? opinion.verdict : 'inconclusivo'
  return {
    kind: plan?.kind,
    verdict,
    written: opinion?.verdict === verdict ? undefined : opinion?.verdict,
    summary: opinion?.summary ?? 'A investigação terminou sem parecer.',
    understood: plan?.understood ?? '',
  }
}

/** The whole report, from the record of the room. */
export function reportOf(ending: Ending): Report {
  const { room, product, request, root, spent, refused, turnedOff } = ending
  const { opinion, results, changes, deliveries } = room
  const real = changes.filter((it) => !it.test && !it.generated)
  return {
    product,
    request,
    ...answerOf(room),
    deliveries,
    ...conclusions(room, root),
    doubts: doubtTexts(room),
    tests: [...results.values()].map((it) => line(it, ending)),
    changes: real.length,
    unexercised: unexercised(real, room),
    untested: opinion?.untested ?? [],
    refused,
    turnedOff,
    notes: notesOf(ending),
    spent,
    at: new Date().toISOString(),
  }
}

const verdictText: Readonly<Record<Verdict, string>> = {
  aprovar: 'Aprovado',
  reprovar: 'Reprovado',
  responder: 'Respondido',
  inconclusivo: 'Inconclusivo',
}
/** How the origin of a defect is said to a person. */
export const originText: Readonly<Record<Origin, string>> = {
  entrega: 'novo, nasceu nesta entrega',
  antes: 'já existia antes',
  mudou: 'antes também estava errado, com outro resultado',
  indeterminada: 'não deu para comparar com a versão anterior',
}
/** An approval that only saw the delivered version cannot say that nothing broke. */
const isUncompared = ({ verdict, deliveries }: Pick<Report, 'verdict' | 'deliveries'>) =>
  verdict === 'aprovar' && !deliveries.some(({ before }) => before)
/** How many things a person still has to decide before trusting an approval. */
export const pendingOf = (
  report: Pick<Report, 'verdict' | 'deliveries' | 'cautions' | 'defects'>,
) =>
  report.cautions.length +
  Number(isUncompared(report)) +
  // It was already wrong and is wrong in another way. Whether it became worse is for a person.
  (report.verdict === 'aprovar'
    ? report.defects.filter(({ origin }) => origin === 'mudou').length
    : 0)

type Named = Pick<Report, 'kind' | 'verdict' | 'cautions' | 'defects' | 'deliveries'>

/** Title of the opinion. An approval with something for a person to decide says so. */
export function verdictName(report: Named) {
  const { kind, verdict, defects } = report
  if (isUncompared(report)) return 'Aprovado sem comparar com a versão anterior'
  if (verdict === 'aprovar' && pendingOf(report)) return 'Aprovado com ressalva'
  if (verdict !== 'responder' || kind !== 'busca') return verdictText[verdict]
  if (!defects.length) return 'Nenhum defeito encontrado'
  return defects.length === 1 ? '1 defeito encontrado' : `${defects.length} defeitos encontrados`
}

const show = (value: unknown) => '`' + (JSON.stringify(value ?? null) ?? 'null').slice(0, 300) + '`'

/** The same step many times in a row is one line, with how many times each answer came. */
export interface StepGroup {
  label: string
  who: string
  sent: unknown
  times: number
  answers: { status: number | undefined; times: number }[]
}
/** Group the steps of one proof, in their order. */
export function stepGroups(steps: Evidence['steps']): StepGroup[] {
  const groups: StepGroup[] = []
  for (const { label, who, status, sent } of steps) {
    const last = groups.at(-1)
    const same = last?.label === label && last.who === who
    const group = same ? last : { label, who, sent, times: 0, answers: [] }
    if (!same) groups.push(group)
    group.times++
    const answer = group.answers.find((it) => it.status === status)
    if (answer) answer.times++
    else group.answers.push({ status, times: 1 })
  }
  return groups
}

function stepText({ label, who, sent, times, answers }: StepGroup) {
  const answered = answers.map((it) => `${it.status ?? ''}${times > 1 ? ` (${it.times})` : ''}`)
  return `${label}${who ? ` como ${who}` : ''}${sent ? ` ${show(sent)}` : ''}${times > 1 ? `, ${times} vezes` : ''} → ${answered.join(', ')}`
}

function defectText({ title, effect, rule, origin, asked, evidence }: Defect, index: number) {
  const lines = [
    `### ${index + 1}. ${title}`,
    '',
    `${effect} (${asked ? 'é o pedido, ' : ''}${originText[origin]})`,
  ]
  if (rule) lines.push('', `Regra: ${rule}`)
  if (!evidence) return lines.join('\n')
  const steps = stepGroups(evidence.steps)
  lines.push(
    '',
    ...steps.map((it, at) => `${at + 1}. ${stepText(it)}`),
    '',
    `Esperado ${show(evidence.wanted)}. Obtido ${show(evidence.after)}.`,
  )
  if (evidence.before !== undefined) lines.push(`Na versão anterior: ${show(evidence.before)}.`)
  const shown = [evidence.picture, evidence.video].filter((file) => file !== undefined)
  lines.push('', ...shown.map((file) => `- [${basename(file)}](${file})`))
  const [other] = evidence.files.filter((file) => !shown.includes(file))
  if (other) lines.push(`- Outras telas e vídeos do teste em ${dirname(dirname(other))}`)
  return lines.join('\n').trimEnd()
}

/** The same explanation appears once, with every step that it covers. */
export function byReason(differences: Report['differences']) {
  const found = new Map<string, string[]>()
  for (const { key, why } of differences) found.set(why, [...(found.get(why) ?? []), key])
  return [...found].map(([why, keys]) => ({ why, keys }))
}

const section = (title: string, lines: readonly string[]) =>
  lines.length ? [`## ${title}`, '', ...lines, ''] : []

/** The same opinion as a text file. */
export function reportText(report: Report) {
  const { items, tests, untested, notes, refused, turnedOff, defects, cautions, spent } = report
  const proven = items.filter(({ situation }) => situation === 'provado' || situation === 'falhou')
  const open = items.filter(({ situation }) => !['provado', 'falhou'].includes(situation))
  return [
    `# ${verdictName(report)} · ${report.product}`,
    '',
    report.summary,
    '',
    `Entendi: ${report.understood}`,
    '',
    ...section('Defeitos', defects.map(defectText)),
    ...section('Para decidir', cautions.map(defectText)),
    ...section(
      'O que foi conferido',
      proven.map((it) => `- ${it.situation === 'provado' ? 'Funciona' : 'FALHOU'}: ${it.text}`),
    ),
    ...section(
      'O que mudou e por que está certo',
      byReason(report.differences).map(({ keys, why }) => `- ${why} (${keys.join(', ')})`),
    ),
    ...section('O que não foi testado', [
      ...open.map((it) => `- ${it.text}: ${it.note || 'sem resposta'}`),
      ...untested.map((it) => `- ${it}`),
      ...report.unexercised.map(
        ({ file, why }) => `- Mudou e nenhum teste passa por ele, \`${file}\`: ${why}`,
      ),
      ...report.discarded.map(({ title, why }) => `- Teste descartado, ${title}: ${why}`),
      ...turnedOff.map((it) => `- Desligado no laboratório: ${it}`),
      ...(refused.length
        ? [`- O produto tentou acessar a internet e foi barrado: ${refused.join(', ')}`]
        : []),
    ]),
    ...section(
      'Dúvidas que a AXIOM levantou',
      report.doubts.map((text) => `- ${text}`),
    ),
    ...section(
      'Atenção',
      notes.map((note) => `- ${note}`),
    ),
    ...section('Testes', [
      '| Teste | Anterior | Entregue |',
      '| --- | --- | --- |',
      ...tests.map((it) => `| ${it.title.replaceAll('|', '/')} | ${it.before} | ${it.after} |`),
    ]),
    `Tempo: ${Math.round(spent.ms / 1000)} s. Ações: ${spent.turns}. Custo estimado: ${spent.costUsd === undefined ? 'não informado' : `US$ ${spent.costUsd.toFixed(2)}`}.`,
    '',
  ].join('\n')
}
