/**
 * Which case each automated test checks, and how its last run ended. A test only counts when it
 * carries the mark of the case or when a person confirmed the link. A similar name is a hint.
 */
import { discoverInventory } from '../../product-map/inventory/index.js'
import { isOpen } from '../details.js'
import { automations, runDate, summaryStatus } from '../health.js'
import { readReport, type TestResult } from '../junit.js'
import type { Pipeline } from '../sources.js'
import type { Workspace } from '../workspace.js'
import { type Case, type CoverageMap, fold, type KnownTest, markerOf } from './model.js'
import type { SourceFile } from './sources.js'
import { comparisonsIn } from './test-comparisons.js'
import { type Assigned, assignResults, repositoryOf } from './test-results.js'
import { similarity } from './words.js'

interface CaseResult {
  /** Repeated observations can share a case without identifying a single attempt. */
  group?: Pick<TestResult, 'name' | 'file'>
  observation?: Pick<TestResult, 'name' | 'file'>
  status: TestResult['status']
  message: string
  expected: string
  received: string
  at: string
  /** Run of the panel with its details. A local report has none. */
  run?: Pipeline
  /** Name of the local report. */
  report?: string
}
export interface CaseTest {
  test: KnownTest
  by: 'mark' | 'person'
  /** The rule changed after this test was written. */
  outdated: boolean
  result?: CaseResult
}

interface ResultSource {
  /** Repository that ran the tests. Another one can have tests with the same title. */
  repository: string
  results: TestResult[]
  at: string
  run?: Pipeline
  report?: string
}

/** Tests declared in the read files. None of them runs here. */
export function findTests(files: readonly SourceFile[]): KnownTest[] {
  const byKey = new Map(files.filter(({ kind }) => kind === 'test').map((file) => [file.key, file]))
  const { items } = discoverInventory(
    [...byKey.values()].map(({ key, content, path }) => ({ id: key, kind: 'test', content, path })),
  )
  const compares = comparisonsIn([...byKey.values()])
  return items.flatMap((item) => {
    const file = byKey.get(item.sourceId)
    if (item.kind !== 'test' || !file) return []
    return [
      {
        ...{ file: file.key, path: file.path, digest: file.digest },
        ...{ title: item.title, line: item.line },
        skipped: item.mode === 'disabled',
        compares: compares(file.key, item.line, item.title),
      },
    ]
  })
}

/** Results of the newest finished run of each automation. Reading them never waits for GitHub. */
function runResults(space: Workspace): ResultSource[] {
  return automations(space).flatMap(({ project, runs }) => {
    const run = runs.find((item) => !isOpen(item) && space.details.get(item)?.tests?.length)
    const results = run && space.details.get(run)?.tests
    const repository = project.toLowerCase()
    return run && results ? [{ repository, results, at: runDate(run), run }] : []
  })
}

function localResults(files: readonly SourceFile[]): ResultSource[] {
  return files.flatMap((file) => {
    if (file.kind !== 'junit') return []
    try {
      const at = new Date(file.changed).toISOString()
      const repository = repositoryOf(file.key, file.path)
      return [{ repository, results: readReport(file.content), at, report: file.path }]
    } catch {
      return []
    }
  })
}

/** Every known result, newest first. */
export function resultSources(space: Workspace, files: readonly SourceFile[]): ResultSource[] {
  return [...runResults(space), ...localResults(files)].toSorted((a, b) => b.at.localeCompare(a.at))
}

interface Report extends ResultSource {
  assigned: Assigned
}

/** A repeated case can open the group, but has no individual message or comparison. */
function evidenceOf(first: TestResult, rows: readonly TestResult[]) {
  const { name, file, message, expected, received } = first
  if (rows.length === 1) return { observation: { name, file }, message, expected, received }
  const same = rows.every((row) => row.name === name && row.file === file)
  return {
    ...(same && { group: { name, file } }),
    message: '',
    expected: '',
    received: '',
  }
}

/** The newest report with the test decides. An unclear one never gives way to an older result. */
function resultOf(test: KnownTest, reports: readonly Report[]): CaseResult | undefined {
  for (const { assigned, at, run, report } of reports) {
    if (!assigned.has(test)) continue
    const found = assigned.get(test)
    // Retries and several browsers repeat the name. One failure is enough to look at it.
    if (!found?.[0]) return undefined
    return {
      status: summaryStatus(found),
      ...evidenceOf(found[0], found),
      at,
      ...(run && { run }),
      ...(report && { report }),
    }
  }
  return undefined
}

const titleKey = (file: string, title: string) => JSON.stringify([file, title])

export type TestIndex = ReadonlyMap<string, CaseTest[]>

/** Tests of each case, with the last result of each one. */
export function indexTests(map: CoverageMap, sources: readonly ResultSource[]): TestIndex {
  const confirmed = Map.groupBy(
    map.links.filter((link) => link.status === 'reviewed'),
    (link) => link.case,
  )
  const { tests } = map
  const reports = sources.map((source) => ({
    ...source,
    assigned: assignResults(tests, source.results, source.repository),
  }))
  const byTitle = new Map(tests.map((test) => [titleKey(test.file, test.title), test]))
  const marked = tests.filter((test) => /\[AX-[0-9a-f]{10}\]/i.test(test.title))
  const testsOf = (item: Case): CaseTest[] => {
    const mark = markerOf(item.id).toLowerCase()
    const own = marked.filter((test) => test.title.toLowerCase().includes(mark))
    const chosen = (confirmed.get(item.id) ?? []).flatMap(
      (link) => byTitle.get(titleKey(link.file, link.title)) ?? [],
    )
    return [...new Set([...own, ...chosen])].map((test) => {
      const result = resultOf(test, reports)
      return {
        test,
        by: own.includes(test) ? 'mark' : 'person',
        outdated: item.outdated?.[test.file] === test.digest,
        ...(result && { result }),
      }
    })
  }
  return new Map(map.cases.map((item) => [item.id, item.state === 'defined' ? testsOf(item) : []]))
}

/** Whether a linked test is automation of the case today. Failing does not matter. */
export const credits = ({ test, outdated }: CaseTest) => !outdated && !test.skipped && test.compares

export interface Hint {
  test: KnownTest
  /** An agent named this test. Otherwise only the words are similar. */
  agent: boolean
}

/** Tests that may check the case. Only the person turns a hint into a link. */
export function hintsOf(map: CoverageMap, item: Case): Hint[] {
  const links = map.links.filter((link) => link.case === item.id)
  const state = (test: KnownTest) =>
    links.find((link) => link.file === test.file && link.title === test.title)?.status
  const area = map.areas.find((entry) => entry.id === item.area)
  const subject = fold(`${item.title} ${area?.name ?? ''}`)
  return map.tests
    .filter((test) => !test.skipped && !/\[AX-/i.test(test.title))
    .map((test) => ({
      test,
      agent: state(test) === 'suggested',
      known: state(test),
      value: similarity(test.title, subject),
    }))
    .filter(({ agent, known, value }) => agent || (!known && value >= 0.3))
    .toSorted((a, b) => Number(b.agent) - Number(a.agent) || b.value - a.value)
    .slice(0, 5)
    .map(({ test, agent }) => ({ test, agent }))
}
