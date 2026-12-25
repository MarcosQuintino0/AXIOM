import { isDeepStrictEqual } from 'node:util'

import { isRecord } from '../../../contracts/record.js'
import type { RodadaDeTela } from '../../../contracts/screen-compare.js'
import type { Braco } from '../../../contracts/screen-joint.js'
import type { VisitaMedida } from '../../../contracts/screen-measure.js'
import { dependentOf } from '../joint/assemble.js'
import { orderOf } from '../joint/order.js'
import { JOINT_FOLDER } from '../joint/prepare.js'
import { type ArmVisits, computeJoint } from '../joint/result.js'
import { completeBlocks, completeDependentBlocks, type JointState } from '../joint/session.js'
import type { Arms } from '../screen/compare/measures.js'
import { insideFile } from './files.js'
import { loadChange } from './integrity.js'
import { armsOf, isDependent, roundOfBlock, type WholeComparison } from './joint-arms.js'
import { readJson } from './read.js'
import { type Check, checkComplete, checkRound, INCOMPLETE } from './screen-evidence.js'
import { Problems } from './shape.js'

/** A whole screen measurement that still matches the visits it was computed from. */
export interface JointEvidence {
  comparison: WholeComparison
  /** The original against itself. */
  stability: Arms
  /** Visits of each round, by folder name such as `par-1-A`. */
  visits: ReadonlyMap<string, VisitaMedida[]>
}

const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const same = (left: unknown, right: unknown) => isDeepStrictEqual(stored(left), stored(right))
const differs = ({ context, where }: Check, message: string) => context.problems.add(where, message)

/** The progress file must say the run finished, with these blocks and these behaviour checks. */
async function readProgress(check: Check, found: WholeComparison): Promise<Arms | null> {
  const relative = `${JOINT_FOLDER}/${check.id}/andamento.json`
  const file = await insideFile(check.context.folder, relative)
  const value = file && (await readJson(file, relative, check.context.problems))
  if (!isRecord(value)) {
    differs(check, `não há ${relative}`)
    return null
  }
  if (value.completo !== true) differs(check, INCOMPLETE)
  // type rationale: a progress file with another shape fails the comparisons below.
  const state = value as unknown as JointState
  const blocks = isDependent(found)
    ? completeDependentBlocks(state)
    : completeBlocks(state, orderOf)
  if (!same(blocks, found.blocos)) differs(check, 'os blocos não são os gravados durante a medição')
  if (!same(state.comportamento ?? null, found.comportamento))
    differs(check, 'o comportamento não é o gravado durante a medição')
  if (!same(state.comportamentoApi ?? null, found.comportamento_so_api))
    differs(check, 'o comportamento só com a API não é o gravado durante a medição')
  return state.estabilidade
}

function versionOf(found: WholeComparison, arm: Braco): string {
  const { tela } = found.versoes
  return arm === 'C' || arm === 'D' ? tela.alterada : tela.original
}

async function checkArm(check: Check, found: WholeComparison, round: RodadaDeTela) {
  if (round.versao !== found.versoes.tela.original)
    differs(check, 'a estabilidade precisa ser da versão original')
  await checkRound(check, round, round.pasta.split('/').at(-1)!)
}

async function checkRounds(check: Check, found: WholeComparison, arms: Arms) {
  for (const [index, block] of found.blocos.entries())
    for (const arm of armsOf(found)) {
      if (roundOfBlock(block, arm).versao !== versionOf(found, arm))
        differs(check, `o bloco ${index + 1} não mede a versão certa no braço ${arm}`)
      await checkRound(check, roundOfBlock(block, arm), `par-${index + 1}-${arm}`)
    }
  for (const arm of ['a', 'b'] as const)
    for (const round of arms[arm]) await checkArm(check, found, round)
  await checkComplete(check)
}

function visitsByArm(check: Check, found: WholeComparison): ArmVisits {
  const of = (arm: Braco) =>
    found.blocos.flatMap((_, index) => check.visits.get(`par-${index + 1}-${arm}`) ?? [])
  return { A: of('A'), B: of('B'), C: of('C'), D: of('D') }
}

/** Everything the file states is recomputed with the rules of the comparison command. */
function checkResults(check: Check, found: WholeComparison, arms: Arms): void {
  const computed = computeJoint(found, {
    blocos: found.blocos,
    stability: arms,
    visits: visitsByArm(check, found),
  })
  // type rationale: a dependent record is the full one without the situation that cannot exist.
  const full = { ...found, ...computed } as Parameters<typeof dependentOf>[0]
  const expected: object = isDependent(found) ? dependentOf(full) : computed
  // type rationale: computed is the object computeJoint just built, so it has no other keys.
  for (const name of Object.keys(computed) as (keyof typeof computed)[])
    // type rationale: a dependent record keeps every computed field, under the same name.
    if (!same(found[name], (expected as typeof computed)[name]))
      differs(check, `"${name}" não é o que as visitas gravadas sustentam`)
}

async function checkDiffs(check: Check, found: WholeComparison): Promise<void> {
  const context = {
    folder: check.context.folder,
    erroMaximoPercentual: 0,
    problems: check.context.problems,
  }
  for (const side of ['api', 'tela'] as const) {
    const mudanca = found.mudancas[side]
    const expected = `${JOINT_FOLDER}/${check.id}.${side}.diff`
    if (mudanca.arquivo !== expected) differs(check, `"mudancas.${side}" deveria ser ${expected}`)
    await loadChange(context, { id: check.id, mudanca }, check.where)
  }
}

function checkVersions(check: Check, found: WholeComparison, api: ReadonlySet<string>): void {
  const { versions } = check.context
  const { tela } = found.versoes
  const unknown = [
    ...[tela.original, tela.alterada].filter((name) => !versions.has(name)),
    ...[found.versoes.api.original, found.versoes.api.alterada].filter((name) => !api.has(name)),
  ]
  for (const name of unknown)
    differs(check, `a versão "${name}" não é desta missão: comparação de outra missão`)
}

const hasShape = (value: unknown, id: string): value is WholeComparison =>
  isRecord(value) &&
  /^performance-comparacao-conjunto(?:-dependente)?-v1$/.test(String(value.formato)) &&
  value.id === id &&
  Array.isArray(value.blocos) &&
  [value.versoes, value.resumo, value.medidas, value.veredito, value.mudancas].every(isRecord)

export interface JointContext {
  folder: string
  /** Frontend versions declared by the mission. */
  screens: ReadonlySet<string>
  /** Backend versions declared by the mission. */
  apis: ReadonlySet<string>
  problems: Problems
}

async function verify(
  check: Check,
  found: WholeComparison,
  context: JointContext,
): Promise<Arms | null> {
  checkVersions(check, found, context.apis)
  const arms = await readProgress(check, found)
  await checkDiffs(check, found)
  if (!arms) return null
  await checkRounds(check, found, arms)
  checkResults(check, found, arms)
  return arms
}

/** Read one whole screen measurement; null, with the problems, when it cannot be trusted. */
export async function loadJointEvidence(
  context: JointContext,
  id: string,
): Promise<JointEvidence | null> {
  const where = `${JOINT_FOLDER}/${id}.json`
  const problems = new Problems()
  const check: Check = {
    context: { folder: context.folder, versions: context.screens, problems },
    where,
    id,
    root: JOINT_FOLDER,
    visits: new Map(),
  }
  let stability: Arms | null = null
  const file = await insideFile(context.folder, where)
  const value = file === null ? null : await readJson(file, where, problems)
  if (file === null) problems.add(where, 'a comparação conjunta não existe')
  else if (!hasShape(value, id)) problems.add(where, 'não é uma comparação conjunta com este id')
  else {
    try {
      stability = await verify(check, value, context)
    } catch {
      problems.add(where, 'faltam campos para conferir a comparação')
    }
  }
  context.problems.list.push(...problems.list)
  if (problems.list.length || !stability) return null
  // type rationale: hasShape and verify passed, or a problem would have returned null above.
  return { comparison: value as WholeComparison, stability, visits: check.visits }
}
