/*
 * A permanent test as data: the closed steps and checks of the case, never a script. It runs in a
 * laboratory of its own, created and deleted here, so the bases of the missions are not touched.
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { isRecord } from '../../../../contracts/record.js'
import type { CaseProgram } from '../../missions/agent-model.js'
import { programScenario, readProgram } from '../../missions/agent-program.js'
import { openLaboratory } from '../../missions/laboratory.js'
import type { CaseSpec, CaseTools, Catalog, Laboratory, Scenario } from '../../missions/model.js'
import { oneOf } from '../../missions/store-decode.js'
import { protect } from '../protect.js'
import type { ProposalRun } from './model.js'
import { safeJson } from './privacy.js'

const format = 'axiom.regressao/1'

/** A test that proves itself: which result each version must give. */
export interface Regression {
  ticket: string
  caseId: string
  title: string
  rule: string
  /** Steps and checks written by an agent. Absent when the case belongs to the catalog. */
  program: CaseProgram | undefined
  versions: { version: string; wanted: ProposalRun['wanted'] }[]
}

/** Write the test as protected JSON. A program that protection would change is refused. */
export function writeRegression(test: Regression): string | undefined {
  const { program, ...shared } = test
  const kept = program === undefined || protect(JSON.stringify(program)) === JSON.stringify(program)
  return kept ? safeJson({ formato: format, ...shared, ...(program && { program }) }) : undefined
}

const invalid = () => new Error('Invalid regression')
function text(value: unknown): string {
  if (typeof value !== 'string' || value === '') throw invalid()
  return value
}

/** Read an exported test. Anything outside of the closed list of actions is refused. */
export function readRegression(content: string): Regression {
  const value: unknown = JSON.parse(content)
  if (!isRecord(value) || value.formato !== format || !Array.isArray(value.versions))
    throw invalid()
  return {
    ticket: text(value.ticket),
    caseId: text(value.caseId),
    title: text(value.title),
    rule: text(value.rule),
    program: value.program === undefined ? undefined : readProgram(value.program, 'program'),
    versions: value.versions.map((entry: unknown) => {
      if (!isRecord(entry)) throw invalid()
      return { version: text(entry.version), wanted: oneOf(entry.wanted, ['passed', 'failed']) }
    }),
  }
}

function scenarioOf(catalog: Catalog, test: Regression): Scenario | undefined {
  if (!test.program) return catalog.scenario(test.ticket, test.caseId)
  const { caseId: id, title, rule } = test
  const spec: CaseSpec = { id, title, rule, origin: 'Regressão', priority: 'high' }
  return programScenario(spec, test.program)
}

function toolsOf(laboratory: Laboratory): CaseTools {
  const run = randomUUID()
  return {
    lab: laboratory.reader('A'),
    act: async (step, requests) => {
      const sent = requests.map((request, index) =>
        laboratory.execute('A', { ...request, key: `${run}:${step}:${index}` }),
      )
      const settled = await Promise.allSettled(sent)
      return settled.map((entry) => {
        if (entry.status === 'rejected')
          throw new Error('Laboratory refused the operation', { cause: entry.reason })
        return entry.value
      })
    },
  }
}

async function runOn(
  laboratory: Laboratory,
  scenario: Scenario,
  version: string,
): Promise<Pick<ProposalRun, 'status' | 'expected' | 'observed'>> {
  try {
    laboratory.install('A', version)
    const evidence = await scenario.run(toolsOf(laboratory))
    const { matches, inconclusive, unsupported, expected, observed } = evidence
    const status = matches ? 'passed' : 'failed'
    return {
      status: inconclusive === undefined && !unsupported ? status : 'unknown',
      expected: protect(expected),
      observed: protect(observed),
    }
  } catch {
    return { status: 'unknown', expected: '', observed: 'O laboratório não concluiu o teste.' }
  }
}

/** Run the exported test on each version. `folder` receives a temporary laboratory. */
export async function runRegression(
  catalog: Catalog,
  content: string,
  folder: string,
): Promise<ProposalRun[]> {
  const test = readRegression(content)
  const scenario = scenarioOf(catalog, test)
  const own = await mkdtemp(join(folder, 'regression-'))
  try {
    const laboratory = openLaboratory(own)
    try {
      const runs: ProposalRun[] = []
      for (const { version, wanted } of test.versions) {
        const missing = { status: 'unknown', expected: '', observed: 'O caso não existe mais.' }
        const result = scenario ? await runOn(laboratory, scenario, version) : missing
        const status = oneOf(result.status, ['passed', 'failed', 'unknown'])
        runs.push({ ...result, status, version, wanted, time: new Date().toISOString() })
      }
      return runs
    } finally {
      laboratory.close()
    }
  } finally {
    await rm(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
