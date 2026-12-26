import type { RunDetail } from '../github.js'
import type { TestResult } from '../junit.js'
import { sha256 } from '../missions/store.js'
import type { Pipeline } from '../sources.js'
import type { PipelineRecord, TestRun, TestSpec } from './model.js'
import { digestOf } from './specs.js'

/** Name of the synthetic automation in the panel. It is not a repository. */
export const project = 'mercado-demo/automacao-web'

const prepareJob = (pipeline: number) => pipeline * 10
/** Job that runs the tests of a pipeline. */
export const testJob = (pipeline: number) => pipeline * 10 + 1

const sameSpec = (test: TestRun) => (spec: TestSpec) =>
  spec.id === test.spec && digestOf(spec) === test.digest

/** The specification that this test really used, proved by its digest, or undefined. */
export const specOf = (run: PipelineRecord, test: TestRun): TestSpec | undefined =>
  run.suite?.find(sameSpec(test))

/**
 * Complete a record from before the specifications were kept. The current suite is only accepted
 * when it has the digest of every test that ran. Undefined means that there is nothing to keep.
 */
export function completed(run: PipelineRecord, current: TestSpec[]): PipelineRecord | undefined {
  const proved = run.tests.length > 0 && run.tests.every((test) => current.some(sameSpec(test)))
  return run.suite || !proved ? undefined : { ...run, suite: current }
}

/**
 * Identifies the tested content: the suite and the version of the screen. It is not a commit. It
 * comes only from the record, so a later change in the automation never renames an old run.
 */
function contentOf({ screen, version, suite, tests }: PipelineRecord) {
  const content = suite ?? tests.map((test) => test.digest)
  return sha256(JSON.stringify([screen, version, content])).slice(0, 7)
}

/** Summary of a run, in the contract that the panel uses for every pipeline. */
export function pipelineOf(run: PipelineRecord): Pipeline {
  return {
    project,
    id: run.id,
    number: run.id,
    status: run.status,
    ref: 'tela-' + run.screen,
    sha: contentOf(run),
    started: run.started,
    updated: run.ended || run.started,
    title: `Testes de tela na versão ${run.version}, tela ${run.screen}`,
  }
}

/** Without the original specification only its identifier is known, and nothing is guessed. */
function resultOf(run: TestRun, spec: TestSpec | undefined): TestResult {
  const failed = run.status === 'failed'
  return {
    name: spec?.title ?? run.spec,
    file: spec?.file ?? '',
    status: run.status,
    seconds: run.ms / 1000,
    message: failed ? run.observed : '',
    expected: failed ? run.expected : '',
    received: failed ? run.observed : '',
    detail: failed ? linesOf(run).join('\n') : '',
  }
}

/** Jobs and tests of a run. Everything comes from what the browser recorded. */
export function detailOf(run: PipelineRecord): RunDetail {
  const blocked = run.tests.length > 0 && run.tests.every((test) => test.kind === 'environment')
  const opened = run.tests.length === 0 ? run.status : blocked ? 'failed' : 'success'
  const job = (id: number, name: string, status: string, step: string) => ({
    id,
    name,
    status,
    started: run.started,
    ended: run.ended,
    steps: [{ name: step, status }],
  })
  return {
    jobs: [
      job(prepareJob(run.id), 'Preparar', opened, 'Abrir o navegador'),
      job(testJob(run.id), 'Testes de tela', run.status, 'Rodar os testes'),
    ],
    tests:
      run.status === 'running'
        ? undefined
        : run.tests.map((test) => resultOf(test, specOf(run, test))),
    gap: '',
  }
}

const marks = { passed: 'ok', failed: 'FALHOU', skipped: 'não executado' }
function linesOf(run: TestRun): string[] {
  const steps = run.steps.map((step) => `  ${marks[step.status]} · ${step.text} (${step.ms} ms)`)
  if (run.status === 'passed') return steps
  return [...steps, `  Esperado: ${run.expected}`, `  Obtido: ${run.observed}`]
}

/** Text log of a run, written from its records. */
export function logOf(run: PipelineRecord): string {
  const head = [
    `Mercado Demo ${run.version}, tela ${run.screen}`,
    run.browser || 'Navegador ainda não aberto',
  ]
  const tests = run.tests.flatMap((test) => [
    `${marks[test.status]} · ${specOf(run, test)?.title ?? test.spec}`,
    ...linesOf(test),
  ])
  return [...head, ...tests].join('\n')
}
