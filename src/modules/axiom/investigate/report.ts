/** The opinion for a person. Only what ran appears as proof. */
import { join, relative } from 'node:path'

import { goodProofs } from './affected.js'
import type { Spent } from './agent.js'
import type { Ran } from './bench.js'
import { wasDenied } from './compare.js'
import type { Delivery } from './deliveries.js'
import type { Check, Step } from './kit.js'
import type { Accusation, Depth, Kind, Suspicion, Verdict } from './opinion.js'
import {
  alreadyWorked,
  failedIn,
  hasLoss,
  isAsked,
  isBlamed,
  leftRequest,
  leftSuspicion,
  lossKind,
  type Origin,
  originOf,
  regressions,
  reproduced,
  type Results,
  type Situation,
  situationOf,
  type TestResult,
  twin,
} from './review.js'
import type { Room } from './room.js'

export interface Evidence {
  test: string
  title: string
  steps: Pick<Step, 'label' | 'who' | 'status' | 'sent' | 'old'>[]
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
  /** Old, and the previous version also had something that this one does not have. */
  reduced: boolean
  /** What else the previous version had in the same tests and nobody explained as right. */
  lost: string[]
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
  /** It came from another investigation. */
  saved: boolean
}
export interface Report {
  product: string
  request: string
  /** Undefined when the investigation ended without an opinion. */
  kind: Kind | undefined
  verdict: Verdict
  /** What the investigator wrote, when the record did not support it. */
  written: Verdict | undefined
  summary: string
  understood: string
  deliveries: Delivery[]
  /** What the request asks for. `already` means that it also worked in the previous version. */
  items: { text: string; situation: Situation; already: boolean; note: string }[]
  /** Where the delivery reaches, and whether a test went there or only the code was read. */
  affected: { where: string; tested: boolean; depth?: Depth | undefined; note: string }[]
  defects: Defect[]
  /** Harm that an older rule of the product already announces. A person decides. */
  cautions: Defect[]
  /** Problems that were seen and that no test proves. */
  suspicions: Suspicion[]
  /** Tests that the investigator refused, with the reason and whether it was good before. */
  discarded: { id: string; title: string; why: string; broke: boolean }[]
  /** What the investigator explained, by the step of the test, and what left the request. */
  explained: { key: string; why: string }[]
  /** What AXIOM doubted along the way and how the investigator answered. */
  doubts: string[]
  tests: TestLine[]
  /** How many files the delivery changed, without tests and generated ones. */
  changes: number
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
      .map(({ label, who, status, sent, old }) => ({
        label,
        who,
        ...(old && { old }),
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
    saved: Boolean(result.saved),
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
  const kind = room.opinion?.kind
  const close = room.extent.others.slice(0, room.extent.close)
  const notes: [boolean, string][] = [
    [Boolean(spent.problem), `A conversa terminou antes do fim: ${spent.problem}`],
    [!compared && kind !== 'pergunta', 'Sem versão anterior, a regressão não foi comparada.'],
    [
      kind === 'chamado' && compared && !reproduced(room.results),
      'Nenhum teste mostrou o problema do pedido na versão anterior.',
    ],
    [!untouched, 'O repositório original mudou durante a investigação.'],
    [
      kind === 'chamado' && close.length > 0,
      `A mudança chega em muitos lugares. Mais ${close.length} arquivos usam nomes que mudaram e ninguém conferiu: ${close.slice(0, 10).join(', ')}${close.length > 10 ? ' e outros' : ''}.`,
    ],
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

/** A test that was good before and is bad now deserves a second look before it is thrown away. */
const discardedOf = ({ opinion, results }: Room) =>
  Object.entries(opinion?.discarded ?? {}).map(([id, why]) => {
    const result = results.get(id)
    const broke = Boolean(result && regressions(result).length)
    return { id, title: result?.title ?? id, why, broke }
  })

/** What left the opinion has its own place, beside what left the answers of the product. */
const departures: readonly string[] = [leftRequest, leftSuspicion]

/** The answers to the doubts of AXIOM, in words for a person. */
function doubtTexts({ opinion, results }: Room) {
  const titleOf = (id: string) => results.get(id)?.title ?? id
  const about: Readonly<Record<string, (id: string) => string>> = {
    sumiu: (id) => `Uma verificação de "${titleOf(id)}" falhou e depois foi trocada`,
    instavel: (id) => `Em "${titleOf(id)}", algo falhou uma vez e depois passou`,
    reproducao: () => 'O problema do pedido não apareceu na versão anterior',
  }
  return Object.entries(opinion?.explanations ?? {}).flatMap(([key, why]) => {
    const [kind = '', id = ''] = key.split(/ (.*)/s)
    return key.includes('#') || departures.includes(key)
      ? []
      : [`${about[kind]?.(id) ?? key}: ${why}`]
  })
}

/** The same thing gone in other tests, when the investigator said that it is an effect of this. */
function effectsOf(tests: readonly string[], { opinion, results }: Room) {
  const losses = [...results.values()].flatMap(({ id, differences }) =>
    differences.filter(({ lost }) => lost.length).map((it) => ({ ...it, id, kind: lossKind(it) })),
  )
  const own = new Set(losses.filter(({ id }) => tests.includes(id)).map(({ kind }) => kind))
  return losses
    .filter(({ id, kind }) => !tests.includes(id) && own.has(kind))
    .filter(({ id, step }) => isBlamed(opinion?.explanations[`${id}#${step}`]))
    .flatMap(({ label, lost }) => lost.map((line) => `${label}: ${line}`))
}

/** What is gone in the tests of one accusation, unless the investigator explained it as right. */
function lostIn({ proofs }: Accusation, room: Room) {
  const { opinion, results } = room
  const tests = [...new Set(proofs.map(({ test }) => test))]
  const lines = tests.flatMap((id) =>
    (results.get(id)?.differences ?? []).flatMap(({ step, lost }) => {
      const why = opinion?.explanations[`${id}#${step}`]
      return why && !isBlamed(why) ? [] : lost
    }),
  )
  return [...new Set([...lines, ...effectsOf(tests, room)])]
}

/** Old, but in one of its tests something left and the investigator says that it is right. */
const reduced = (it: Accusation, { results }: Room) =>
  originOf(it, results) === 'antes' &&
  it.proofs.some(({ test }) =>
    results.get(test)?.differences.some((found) => found.lost.length && !wasDenied(found)),
  )

/** What the investigator concluded, with the evidence of each accusation. */
function conclusions(room: Room, root: string) {
  const { opinion, results } = room
  if (!opinion)
    return {
      items: [],
      affected: [],
      defects: [],
      cautions: [],
      suspicions: [],
      discarded: [],
      explained: [],
    }
  const detailed = (it: Accusation): Defect => ({
    ...it,
    asked: isAsked(it, { results, opinion }),
    origin: originOf(it, results),
    reduced: reduced(it, room),
    lost: lostIn(it, room),
    evidence: evidenceOf(it, results, root),
  })
  return {
    items: opinion.demands.map((demand) => ({
      text: demand.text,
      situation: situationOf(demand, results),
      already: alreadyWorked(demand, results),
      note: demand.note,
    })),
    affected: opinion.affected.map((item) => ({
      where: item.where,
      tested: goodProofs(item, results, opinion).length > 0,
      depth: item.depth,
      note: item.note,
    })),
    defects: opinion.defects.map(detailed),
    cautions: opinion.cautions.map(detailed),
    suspicions: opinion.suspicions,
    discarded: discardedOf(room),
    explained: Object.entries(opinion.explanations)
      .filter(([key, why]) =>
        key.includes('#') ? !isBlamed(why) || !hasLoss(key, results) : departures.includes(key),
      )
      .map(([key, why]) => ({ key, why })),
  }
}

/** The opinion never concludes more than the record supports. */
function answerOf({ opinion, pending }: Room) {
  const verdict = opinion && !pending.length ? opinion.verdict : 'inconclusivo'
  return {
    kind: opinion?.kind,
    verdict,
    written: opinion?.verdict === verdict ? undefined : opinion?.verdict,
    summary: opinion?.summary ?? 'A investigação terminou sem parecer.',
    understood: opinion?.understood ?? '',
  }
}

/** The whole report, from the record of the room. */
export function reportOf(ending: Ending): Report {
  const { room, product, request, root, spent, refused, turnedOff } = ending
  const { opinion, results, extent, deliveries } = room
  return {
    product,
    request,
    ...answerOf(room),
    deliveries,
    ...conclusions(room, root),
    doubts: doubtTexts(room),
    tests: [...results.values()].map((it) => line(it, ending)),
    changes: extent.changes.filter((it) => !it.test && !it.generated).length,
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
  const { verdict, cautions, defects, discarded } = report
  if (verdict !== 'aprovar') return cautions.length
  const open = [
    // A small new defect or one in the request, or something that was wrong and is wrong in another way.
    ...defects.filter(({ origin, reduced: less, asked }) => asked || origin !== 'antes' || less),
    ...discarded.filter(({ broke }) => broke),
  ]
  return cautions.length + Number(isUncompared(report)) + open.length
}

type Named = Pick<Report, 'kind' | 'verdict' | 'cautions' | 'defects' | 'deliveries' | 'discarded'>

/** Title of the opinion. An approval with something for a person to decide says so. */
export function verdictName(report: Named) {
  const { kind, verdict, defects } = report
  if (isUncompared(report)) return 'Aprovado sem comparar com a versão anterior'
  if (verdict === 'aprovar' && pendingOf(report)) return 'Aprovado com ressalva'
  if (verdict !== 'responder' || kind !== 'procura') return verdictText[verdict]
  if (!defects.length) return 'Nenhum defeito encontrado'
  return defects.length === 1 ? '1 defeito encontrado' : `${defects.length} defeitos encontrados`
}
