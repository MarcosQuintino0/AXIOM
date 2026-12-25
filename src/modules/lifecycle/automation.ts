import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { safeRelative } from '../../context/safety.js'
import type { ExperimentStepInput } from '../../contracts/experiment-input.js'
import { save } from '../../core/persistence/json.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext } from '../../core/types.js'
import {
  loopbackUrl,
  runRegression,
  validateFixture,
  validateSteps,
} from '../lifecycle-regression.js'
import type { confirmed } from './evidence.js'
import {
  collectResult,
  comparisonSource,
  compatibleTarget,
  failureAt,
  fileHash,
  readVerifiedJson,
  sameFailure,
  successAt,
} from './evidence.js'
import type { GuardMatch, SealedVerification } from './guards.js'
import { guardCoverage, refreshGuards } from './guards.js'
import { recheckedRetest } from './recheck.js'
import type { ActiveBug, CycleReceipt, VersionTarget } from './records.js'
import { beginAttempt, optionalStat, readReceipt, textRequired, versionTarget } from './records.js'

type Confirmed = ReturnType<typeof confirmed>
type VerifiedRetest = ReturnType<typeof recheckedRetest>

// Tests approved before the project was renamed import the former package and never change.
const packages = ['axiom-qa', 'qa-intelligence'] as const
type Package = (typeof packages)[number]

/** Import name that the QA project can load: one installed under the former name keeps it. */
function installedPackage(root: string): Package {
  const { resolve } = createRequire(join(root, 'package.json'))
  const loads = (name: Package) => {
    try {
      return !!resolve(name + '/regression')
    } catch {
      return false
    }
  }
  return packages.find(loads) ?? packages[0]
}

/** Emit a standalone ESM test that invokes the public regression runner. */
function testSource(title: string, steps: readonly ExperimentStepInput[], from: Package) {
  validateFixture(title)
  validateSteps(steps)
  return `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { runRegression } from '${from}/regression'\n\nconst steps = ${JSON.stringify(steps, null, 2)}\n\ntest(${JSON.stringify(title)}, async () => {\n  const result = await runRegression({ baseUrl: process.env.QA_BASE_URL, steps })\n  assert.equal(result.status, 'passed',\n    \`Regressão: \${result.status} na etapa \${result.error?.step ?? '?'} (\${result.error?.action ?? '?'})\`)\n})\n`
}

function prepareOutput(root: string, output: unknown, finding: string) {
  const relative = safeRelative(output ?? `qa-regressions/${finding.toLowerCase()}.test.mjs`)
  check(
    relative &&
      relative.startsWith('qa-regressions/') &&
      !relative.split('/').some((name) => name.startsWith('.')) &&
      relative.endsWith('.test.mjs'),
    'Gere testes .test.mjs somente em qa-regressions/ na pasta de QA',
  )
  const parents = relative.split('/').slice(0, -1)
  let directory = root
  for (const name of parents) {
    directory = join(directory, name)
    const stat = optionalStat(directory)
    if (!stat) break
    check(stat.isDirectory(), 'A saída precisa usar diretórios do projeto')
  }
  const file = join(root, relative)
  const stat = optionalStat(file)
  check(!stat || stat.isFile(), 'A saída precisa ser um arquivo do projeto')
  return { relative, file, exists: !!stat, parent: join(root, ...parents) }
}

function availableOutput(root: string, path: unknown, finding: string) {
  const output = prepareOutput(root, path, finding)
  check(!output.exists, 'Já existe um arquivo na saída indicada')
  return output
}

function writeGeneratedTest(output: ReturnType<typeof prepareOutput>, source: string): void {
  mkdirSync(output.parent, { recursive: true })
  writeFileSync(output.file, source, { flag: 'wx' })
}

/** Read the latest validated automation receipt and verify its declarative input and generated source. */
export function validatedAutomation(
  file: string,
  record: CycleReceipt,
  purpose: 'restore' | 'suite',
) {
  const { status, title, test, testHash, stepsHash } = record
  check(
    status === 'validated' &&
      typeof title === 'string' &&
      typeof test === 'string' &&
      typeof testHash === 'string' &&
      typeof stepsHash === 'string',
    'Registro da automação inválido',
  )
  const stepsFile = join(dirname(file), 'steps.json')
  const steps = readVerifiedJson(
    stepsFile,
    stepsHash,
    purpose === 'suite' ? 'Plano da regressão alterado' : 'Passos da regressão alterados',
  )
  validateSteps(steps)
  const source = packages
    .map((name) => testSource(title, steps, name))
    .find((text) => digest(text) === testHash)
  check(
    source,
    purpose === 'suite' ? 'Teste gerado alterado' : 'O teste não corresponde à automação validada',
  )
  return { title, test, testHash, steps, source }
}

const guardsDropped =
  'The regression must repeat the behavioral guard assertions of the original verification, with the same observation sources and order, before the central assertion'
const staleAutomation =
  'The validated automation omits behavioral guard assertions of the original verification and was not restored; validate new steps that keep them, using an unused output if the old test file remains'

/**
 * Return the latest validated automation, restoring its generated test when missing.
 *
 * An automation validated before guards were enforced is reported as `current: false` and its
 * test is neither returned nor restored, so a new automation must replace it.
 */
function publishedAutomation(ctx: RunContext, { dir, bug }: ActiveBug, sealed: SealedVerification) {
  const entry = bug.history.findLast(
    ({ action, status }) => action === 'automate' && status === 'validated',
  )
  if (!entry) return undefined
  const { record, file } = readReceipt(dir, entry)
  const automation = validatedAutomation(file, record, 'restore')
  if (!guardCoverage(sealed, automation.steps).preserved) return { record, current: false }
  const output = prepareOutput(ctx.root, automation.test, bug.finding)
  if (output.exists) check(fileHash(output.file) === automation.testHash, 'Teste gerado alterado')
  else writeGeneratedTest(output, automation.source)
  return { record, current: true }
}

function automationDetails(input: Record<string, unknown>) {
  const title = textRequired(input.title, 'título da regressão', 180)
  const reviewer = textRequired(input.reviewer, 'revisor da regressão', 180)
  const rationale = textRequired(input.rationale, 'por que a comparação representa o defeito')
  const fixture = textRequired(input.fixture, 'como restaurar a massa sintética')
  check(input.synthetic === true, 'Confirme synthetic=true após a revisão da massa e dos passos')
  validateFixture({ title, reviewer, rationale, fixture })
  const steps = input.steps
  validateSteps(steps)
  return { title, reviewer, rationale, fixture, steps }
}

function automationTarget(value: unknown, expected: VersionTarget, message: string) {
  const target = value ?? expected
  check(versionTarget(target), message)
  const url = compatibleTarget(target.url, loopbackUrl(expected.url))
  check(target.version === expected.version, message)
  return { version: target.version, url }
}

function automationVersions(input: Record<string, unknown>, retest: VerifiedRetest) {
  const baseline = automationTarget(
    input.baseline,
    retest.baseline,
    'Use a mesma versão defeituosa registrada na investigação',
  )
  const fixed = automationTarget(
    input.fixed,
    retest.fixed,
    'Use a versão corrigida registrada no reteste',
  )
  check(
    baseline.url.origin !== fixed.url.origin,
    'Mantenha versões defeituosa e corrigida em origens locais distintas para a validação',
  )
  return { baseline, fixed }
}

async function validateRegression(
  dir: string,
  url: URL,
  name: string,
  steps: readonly ExperimentStepInput[],
) {
  const outDir = join(dir, name)
  const result = await runRegression({ baseUrl: url.href, steps, outDir })
  return { result, evidence: { ...collectResult(outDir, result), path: `${name}/result.json` } }
}

type Validation = Awaited<ReturnType<typeof validateRegression>>

type OriginalFailure = NonNullable<ReturnType<typeof failureAt>>

function provesCentralFailure(
  data: Confirmed,
  original: OriginalFailure,
  steps: readonly ExperimentStepInput[],
  { broken, healthy }: { broken: Validation; healthy: Validation },
): boolean {
  const failure = failureAt({ steps }, broken.result)
  return (
    failure?.step === steps.length &&
    isDeepStrictEqual(
      comparisonSource(steps, failure.step),
      comparisonSource(data.main.plan.steps, original.step),
    ) &&
    sameFailure(failure, { ...original, step: steps.length }) &&
    successAt(healthy.result, failure)
  )
}

type RegressionProof =
  | { proven: true; guards: GuardMatch[] }
  | { proven: false; rejection: { reason: string; missingGuards?: number[] } }

/** Require the original central failure, the fixed pass and every sealed behavioral guard. */
function provesRegression(
  data: Confirmed,
  original: OriginalFailure,
  steps: readonly ExperimentStepInput[],
  runs: { broken: Validation; healthy: Validation },
): RegressionProof {
  if (!provesCentralFailure(data, original, steps, runs))
    return {
      proven: false,
      rejection: {
        reason:
          'A regressão deve reproduzir a falha original na asserção central e passar na versão corrigida',
      },
    }
  const coverage = guardCoverage(sealedVerification(data, original), steps)
  if (!coverage.preserved)
    return { proven: false, rejection: { reason: guardsDropped, missingGuards: coverage.missing } }
  return { proven: true, guards: coverage.guards }
}

function sealedVerification(data: Confirmed, original: OriginalFailure): SealedVerification {
  return { plan: data.main.plan, result: data.main.result, central: original.step }
}

function reviewedSteps(data: Confirmed, original: OriginalFailure, input: Record<string, unknown>) {
  const details = automationDetails(input)
  const steps = refreshGuards(sealedVerification(data, original), details.steps)
  validateSteps(steps)
  return { ...details, steps }
}

/** Validate a regression against both sealed versions, then write or restore the standalone test. */
export async function automate(
  ctx: RunContext,
  active: ActiveBug,
  data: Confirmed,
  input: Record<string, unknown>,
) {
  const { dir, bug } = active
  const retest = recheckedRetest(ctx, data, dir, bug)
  const originalFailure = failureAt(data.main.plan, data.main.result)
  check(originalFailure, 'Evidência de falha original incompatível com o reteste')
  const published = publishedAutomation(ctx, active, sealedVerification(data, originalFailure))
  if (published?.current) return published.record
  if (published)
    check(
      input.steps !== undefined && !prepareOutput(ctx.root, input.output, bug.finding).exists,
      staleAutomation,
    )
  const { title, reviewer, rationale, fixture, steps } = reviewedSteps(data, originalFailure, input)
  const output = availableOutput(ctx.root, input.output, bug.finding)
  const { baseline, fixed } = automationVersions(input, retest)
  const session = beginAttempt(dir, bug, 'automate', {
    baseline: { version: baseline.version, url: baseline.url.href },
    fixed: { version: fixed.version, url: fixed.url.href },
    reviewer,
    rationale,
    fixture,
    title,
    synthetic: true,
    intendedOutput: output.relative,
  })
  const stepsPath = join(session.attemptDir, 'steps.json')
  save(stepsPath, steps)
  const broken = await validateRegression(session.attemptDir, baseline.url, 'baseline', steps)
  const healthy = await validateRegression(session.attemptDir, fixed.url, 'fixed', steps)
  const validation = { baseline: broken.evidence, fixed: healthy.evidence }
  const proof = provesRegression(data, originalFailure, steps, { broken, healthy })
  if (!proof.proven) return session.finish('validation-failed', { validation, ...proof.rejection })

  availableOutput(ctx.root, output.relative, bug.finding)
  const source = testSource(title, steps, installedPackage(ctx.root))
  const completed = session.finish('validated', {
    validation,
    guards: proof.guards,
    test: output.relative,
    testHash: digest(source),
    stepsHash: fileHash(stepsPath),
  })
  writeGeneratedTest(output, source)
  return completed
}
