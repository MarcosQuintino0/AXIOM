import type { PreparedSource } from './sources.js'

const batchBytes = 4 * 1024 * 1024
const maxSources = 80
/** The knowledge batch limits the raw files and, separately, their serialized records. */
const budget = { records: 10000, bytes: batchBytes, weight: batchBytes - 1024 }
const measures = ['records', 'bytes', 'weight'] as const
const kindOrder = ['document', 'test', 'code'] as const
const genericFolders = new Set(
  (
    'src app apps lib libs packages modules features pages screens views components routes ' +
    'controllers services models docs doc documentation test tests __tests__ spec specs e2e ' +
    'cypress unit integration main java kotlin com br org server client api frontend backend'
  ).split(' '),
)
const genericFiles = new Set('readme index main app changelog contributing'.split(' '))
const roles =
  /(?:[-_. ](?:controller|service|repository|tests?|spec|page|screen|view|component|routes?))+$/
const commonWords = new Set('para como com quando onde sobre esta este pela pelo'.split(' '))

export interface Journey {
  /** Suggested from names only. It is a reading order, never a confirmed product rule. */
  name: string
  titles: string[]
  matchesObjective: boolean
  sources: PreparedSource[]
}

function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function areaOf(path: string) {
  // Split camel case first, so "RefundService" and "refund.test" suggest the same journey.
  const names = fold(path.replace(/([a-z\d])([A-Z])/g, '$1-$2')).split('/')
  const file = names.pop() ?? ''
  const folder = names.find((name) => !genericFolders.has(name))
  if (folder) return folder
  const stem = file.replace(/\.[^.]+$/, '').replace(/^test_/, '')
  const area = stem.replace(roles, '')
  return !area || genericFiles.has(area) ? 'geral' : area
}

/** Compare short prefixes so that "cancelar" also finds "cancelamento". */
function objectiveTerms(objective: string) {
  const words = fold(objective).match(/[\p{L}\p{N}]{4,}/gu) ?? []
  return words.filter((word) => !commonWords.has(word)).map((word) => word.slice(0, 6))
}

/** Group by folder or file name, with the journeys related to the objective first. */
export function suggestJourneys(sources: PreparedSource[], objective: string): Journey[] {
  const terms = objectiveTerms(objective)
  const areas = new Map<string, PreparedSource[]>()
  for (const source of sources) {
    const area = areaOf(source.path)
    const members = areas.get(area)
    if (members) members.push(source)
    else areas.set(area, [source])
  }
  const journeys = [...areas].map(([name, members]) => {
    const words = fold(members.map(({ path, title }) => path + ' ' + title).join(' '))
    return {
      name,
      titles: [...new Set(members.flatMap(({ title }) => title || []))].slice(0, 3),
      matchesObjective: terms.some((term) => words.includes(term)),
      sources: members,
    }
  })
  return journeys.sort(
    (left, right) =>
      Number(right.matchesObjective) - Number(left.matchesObjective) ||
      (left.name < right.name ? -1 : 1),
  )
}

/** Take a document, a test and a code file from each journey before repeating a kind. */
function readingOrder(journeys: Journey[]) {
  const turns = journeys.flatMap(({ sources, matchesObjective }, position) =>
    kindOrder.flatMap((kind, rank) =>
      sources
        .filter((source) => source.kind === kind)
        .map((source, index) => ({
          source,
          key: [Number(!matchesObjective), index * kindOrder.length + rank, position] as const,
        })),
    ),
  )
  return turns
    .sort(
      ({ key: left }, { key: right }) =>
        left[0] - right[0] || left[1] - right[1] || left[2] - right[2],
    )
    .map(({ source }) => source)
}

/** Fit whole files in one knowledge batch. Whatever does not fit is reported, never truncated. */
export function sample(journeys: Journey[]) {
  const selected: PreparedSource[] = []
  const outside: PreparedSource[] = []
  const used = { records: 0, bytes: 0, weight: 0 }
  for (const source of readingOrder(journeys)) {
    const fits =
      selected.length < maxSources &&
      measures.every((measure) => used[measure] + source[measure] <= budget[measure])
    if (!fits) {
      outside.push(source)
      continue
    }
    selected.push(source)
    for (const measure of measures) used[measure] += source[measure]
  }
  return { selected, outside }
}
