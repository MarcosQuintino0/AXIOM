import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { digest } from '../../src/core/shared/hash.js'
import { validateBudget } from '../measurements/campaign.js'
import { loadCatalog } from '../observatory/catalog.js'
import { semanticInputIssues } from '../observatory/semantics.js'
import { taskContract } from '../observatory/task-contract.js'
import { checked, closed, contractFile, textValue } from '../observatory/validation.js'
import { skillFolder } from '../skill-sources.js'
import type { LabTarget } from './decision.js'

interface Trial {
  skill: string
  id: string
  request: string
  input: unknown
  expectation: string
  critical: boolean
  capability: string
}
const trial = closed({
  skill: textValue,
  id: textValue,
  request: textValue,
  input: { type: 'object' },
  expectation: textValue,
  critical: { type: 'boolean' },
  capability: textValue,
})

function materials(root: string, skill: string) {
  const folder = skillFolder(root, skill)
  return {
    instructions: readFileSync(join(folder, 'SKILL.md'), 'utf8').replaceAll('\r\n', '\n'),
    input: contractFile(join(folder, 'contracts/input.schema.json')),
    output: contractFile(join(folder, 'contracts/output.schema.json')),
  }
}

function development(root: string) {
  return loadCatalog(root).flatMap((skill) =>
    skill.cases
      .filter((entry) => entry.kind === 'behavior')
      .map((entry) => ({
        skill: skill.name,
        id: entry.id,
        request: entry.request,
        input: entry.input,
        expectation: entry.expectation,
        critical: true,
        capability: skill.metric,
      })),
  )
}

function normalize(request: string) {
  return request.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

function repeatsExample(row: Trial, example: Trial) {
  return (
    row.skill === example.skill &&
    normalize(row.expectation) === normalize(example.expectation) &&
    isDeepStrictEqual(row.input, example.input)
  )
}

function trials(root: string, reserve: unknown) {
  const examples = development(root)
  if (reserve === undefined) return examples
  const rows = checked<Trial[]>(
    reserve,
    { type: 'array', items: trial, minItems: 1 },
    'Reserved cases',
  )
  const known = new Set(examples.map((item) => item.skill))
  const catalog = loadCatalog(root).flatMap((skill) => skill.cases)
  for (const row of rows) {
    if (!known.has(row.skill)) throw new Error('Unknown skill')
    if (
      examples.some((entry) => repeatsExample(row, entry)) ||
      catalog.some(
        (item) => item.id === row.id || normalize(item.request) === normalize(row.request),
      )
    )
      throw new Error('Development overlap')
  }
  return rows
}

function prepareTask(root: string, item: Trial, repetition: number) {
  const { skill, id: caseId, capability, critical, request, input, expectation } = item
  const target: LabTarget = { skill, caseId, capability, critical, repetition, kind: 'behavior' }
  const { instructions, input: inputSchema, output } = materials(root, skill)
  const contract = taskContract(inputSchema, output)(input, caseId)
  const issues = semanticInputIssues(skill, input)
  if (issues.length) throw new Error('Invalid case input: ' + caseId + ' ' + issues.join('; '))
  const id = digest(JSON.stringify([skill, caseId, repetition])).slice(0, 16)
  return { target, expectation, task: { id, skill, request, input, contract, instructions } }
}

function conditions(value: unknown, stage: string) {
  if (value === undefined && stage === 'development')
    return { protocol: 'behavior-v1', participants: undefined }
  const { plan } = validateBudget(value)
  const { currency, maxTokens, maxCost, agents } = plan
  if (
    agents.length !== 2 ||
    agents.some((agent) => !agent.input || !agent.output) ||
    new Set(agents.map((agent) => agent.agent.toLowerCase())).size !== 2
  ) {
    throw new Error('Plan one executor and one independent reviewer with input and output')
  }
  const roles = agents.map(({ model, input, output, cached, pricing }) => ({
    model,
    input,
    output,
    cached,
    pricing,
  }))
  return {
    protocol: 'behavior-v1 / ' + digest(JSON.stringify([currency, maxTokens, maxCost, roles])),
    participants: agents,
  }
}

/** Keep the scoring criteria separate from the prompts delivered to the responding agent. */
export function prepareExercise(
  root: string,
  repetitions: number,
  reserve?: unknown,
  budget?: unknown,
) {
  if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 20)
    throw new Error('Invalid repetitions')
  const sample = trials(root, reserve)
  if (!sample.length || sample.length * repetitions > 2000) throw new Error('Invalid exercise size')
  if (new Set(sample.map((item) => normalize(item.request))).size !== sample.length)
    throw new Error('Repeated task request')
  const entries = sample.flatMap((item) =>
    Array.from({ length: repetitions }, (_, index) => prepareTask(root, item, index + 1)),
  )
  if (new Set(entries.map((entry) => entry.task.id)).size !== entries.length)
    throw new Error('Repeated trial')
  const tasks = entries
    .map((item) => item.task)
    .sort((left, right) => left.id.localeCompare(right.id))
  const version = digest(
    JSON.stringify(
      tasks.map(({ skill, instructions, contract }) => [skill, instructions, contract]),
    ),
  ).slice(0, 16)
  const stage = reserve === undefined ? ('development' as const) : ('holdout' as const)
  const { protocol, participants } = conditions(budget, stage)
  const key = {
    stage,
    version,
    repetitions,
    sample: digest(JSON.stringify(sample)),
    protocol,
  }
  return { bundle: { ...key, tasks }, entries, participants }
}
export type Exercise = ReturnType<typeof prepareExercise>
