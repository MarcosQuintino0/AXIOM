/** The opinion for a person. Only what ran appears as proof. */
import { join, relative } from 'node:path'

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
  isBlamed,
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
  /** Old, and the previous version also had something that this one does not have. The doubt tells. */
  reduced: boolean
  /** What the delivery changed in the same tests and the investigator explained as a defect. */
  changed: string[]
  evidence: Evidence | undefined
}
interface TestLine {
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
  /** Tests that the investigator refused, with the reason and whether it was good before. */
  discarded: { id: string; title: string; why: string; broke: boolean }[]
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
  const shown =
    near.find(({ n, picture }) => n >= after && picture?.startsWith('marcada')) ?? near[0]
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
    ...discardedOf(room)
      .filter(({ broke }) => broke)
      .map(
        ({ title, why }) =>
          `O teste "${title}" passava na anterior, falhou na entregue e foi descartado: ${why}`,
      ),
  ]
}

const mentions = (text: string, id: string) => text.split(/[^\p{L}\p{N}_-]+/u).includes(id)

/** A test that was good before and is bad now deserves a second look before it is thrown away. */
const discardedOf = ({ opinion, results }: Room) =>
  Object.entries(opinion?.discarded ?? {}).map(([id, why]) => {
    const result = results.get(id)
    const broke = Boolean(result && failures(result).some((check) => twin(result, check)?.passed))
    return { id, title: result?.title ?? id, why, broke }
  })

/** The answers to the doubts of AXIOM, in words for a person. */
function doubtTexts({ opinion, results }: Room) {
  const titleOf = (id: string) => results.get(id)?.title ?? id
  const about: Readonly<Record<string, (id: string) => string>> = {
    sumiu: (id) => `Uma verificação de "${titleOf(id)}" falhou e depois foi trocada`,
    piorou: (id) => `Em "${titleOf(id)}", a versão anterior tinha algo que a entregue não tem`,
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

/** Old, but in one of its tests something left and the investigator says that nobody lost anything. */
const reduced = (it: Accusation, { opinion, results }: Room) =>
  originOf(it, results) === 'antes' &&
  it.proofs.some(({ test }) => opinion?.doubts[`piorou ${test}`])

/** Lines shown with a defect before the less important ones become a count. */
const mostChanges = 5

/** One test may show two things at once, and the title of the defect may tell only one of them. */
function blamed({ proofs }: Accusation, { opinion, results }: Room) {
  const tests = [...new Set(proofs.map(({ test }) => test))]
  const all = tests
    .flatMap((id) => (results.get(id)?.differences ?? []).map((it) => ({ ...it, id })))
    .filter(({ id, step }) => isBlamed(opinion?.differences[`${id}#${step}`]))
  const named = (id: string) => (line: string) =>
    tests.length > 1 ? `${results.get(id)?.title ?? id}: ${line}` : line
  // What left and the first change of each step, which tells a refusal, are never cut.
  const lost = all.flatMap((it) => it.lost.map(named(it.id)))
  const first = all.flatMap((it) => it.changed.slice(0, 1).map(named(it.id)))
  const others = all.flatMap((it) => it.changed.slice(1).map(named(it.id)))
  const shown = others.slice(0, Math.max(0, mostChanges - lost.length - first.length))
  const rest = others.length - shown.length
  const more = rest > 1 ? [`e mais ${rest} mudanças nos mesmos passos`] : others.slice(shown.length)
  return [...lost, ...first, ...shown, ...more]
}

/** What the investigator concluded, with the evidence of each accusation. */
function conclusions(room: Room, root: string) {
  const { opinion, plan, results } = room
  if (!opinion) return { items: [], defects: [], cautions: [], discarded: [], differences: [] }
  const detailed = (it: Accusation): Defect => ({
    ...it,
    asked: isAsked(it, { plan, results, opinion }),
    origin: originOf(it, results),
    reduced: reduced(it, room),
    changed: blamed(it, room),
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
    discarded: discardedOf(room),
    differences: Object.entries(opinion.differences)
      .filter(([, why]) => !isBlamed(why))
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
const originTexts: Readonly<Record<Origin, string>> = {
  entrega: 'novo, nasceu nesta entrega',
  antes: 'já existia antes',
  mudou: 'antes também estava errado, com outro resultado',
  indeterminada: 'não deu para comparar com a versão anterior',
}
/** Something that the delivery has to meet may not even exist in the previous version. */
export const originText = ({ asked, origin }: Pick<Defect, 'asked' | 'origin'>) =>
  asked && origin === 'antes' ? 'falha nas duas versões' : originTexts[origin]

/** An approval that only saw the delivered version cannot say that nothing broke. */
const isUncompared = ({ verdict, deliveries }: Pick<Report, 'verdict' | 'deliveries'>) =>
  verdict === 'aprovar' && !deliveries.some(({ before }) => before)
/** How many things a person still has to decide before trusting an approval. */
export function pendingOf(report: Omit<Named, 'kind'>) {
  const { verdict, cautions, defects, items, discarded } = report
  if (verdict !== 'aprovar') return cautions.length
  const open = [
    // It was already wrong and is wrong in another way. Whether it became worse is for a person.
    ...defects.filter(({ origin, reduced: less }) => origin === 'mudou' || less),
    // The delivery does not make it worse, and it also does not do what it says.
    ...items.filter(({ id, situation }) => id.startsWith('E') && situation === 'falhou'),
    ...discarded.filter(({ broke }) => broke),
  ]
  return cautions.length + Number(isUncompared(report)) + open.length
}

type Named = Pick<
  Report,
  'kind' | 'verdict' | 'cautions' | 'defects' | 'deliveries' | 'items' | 'discarded'
>

/** Title of the opinion. An approval with something for a person to decide says so. */
export function verdictName(report: Named) {
  const { kind, verdict, defects } = report
  if (isUncompared(report)) return 'Aprovado sem comparar com a versão anterior'
  if (verdict === 'aprovar' && pendingOf(report)) return 'Aprovado com ressalva'
  if (verdict !== 'responder' || kind !== 'busca') return verdictText[verdict]
  if (!defects.length) return 'Nenhum defeito encontrado'
  return defects.length === 1 ? '1 defeito encontrado' : `${defects.length} defeitos encontrados`
}
