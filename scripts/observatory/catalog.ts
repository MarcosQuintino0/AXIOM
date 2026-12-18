import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { Ajv } from 'ajv'

import { semanticOutputIssues } from './semantics.js'
import { taskContract } from './task-contract.js'
import type { SkillCase, SkillDetail, SkillProfile } from './types.js'
import { checked, closed, contractFile, loadData, textValue } from './validation.js'

const descriptions = { type: 'array', items: textValue, minItems: 1, uniqueItems: true }
const profileSchema = closed({
  name: textValue,
  category: textValue,
  purpose: textValue,
  tools: descriptions,
  limits: descriptions,
  missingInput: textValue,
  metric: textValue,
})
const kinds = ['activation', 'handoff', 'behavior']
const caseSchema = closed(
  {
    id: textValue,
    kind: { enum: kinds },
    request: textValue,
    expectedSkill: textValue,
    expectation: textValue,
    input: { type: 'object' },
    output: { type: 'object' },
  },
  ['input', 'output'],
)

const caseList = { type: 'array', items: caseSchema }

function loadCases(root: string, name: string, names: string[]) {
  const path = join(root, 'evals', 'skills', name, 'cases.json')
  const cases = checked<SkillCase[]>(loadData(path), caseList, path)
  const ids = new Set(cases.map((item) => item.id))
  if (
    ids.size !== cases.length ||
    kinds.some((kind) => !cases.some((item) => item.kind === kind))
  ) {
    throw new Error('Duplicate ID or missing case category in ' + path)
  }
  for (const item of cases) {
    if (
      !names.includes(item.expectedSkill) ||
      (item.expectedSkill === name) === (item.kind === 'handoff')
    ) {
      throw new Error('Unexpected routing for ' + name + '/' + item.id)
    }
  }
  return cases
}

function verifyExamples(name: string, folder: string, cases: SkillCase[]) {
  const inputPath = join(folder, 'input.schema.json')
  const outputPath = join(folder, 'output.schema.json')
  const input = contractFile(inputPath)
  const output = contractFile(outputPath)
  const select = taskContract(input, output)
  const ajv = new Ajv({ strict: true, ownProperties: true })
  for (const schema of [input, output]) {
    const validate = ajv.compile(schema)
    if (validate({}) || validate(null)) throw new Error('Empty examples accepted in ' + folder)
  }
  const examples = cases.filter((entry) => entry.kind === 'behavior')
  for (const entry of examples) {
    const contract = select(entry.input, inputPath + ' ' + entry.id)
    if (!ajv.validate(output, entry.output) || !ajv.validate(contract, entry.output))
      throw new Error(outputPath + ' ' + entry.id + ' ' + ajv.errorsText(ajv.errors))
    const issues = semanticOutputIssues(name, entry.input, entry.output)
    if (issues.length) throw new Error(outputPath + ' ' + entry.id + ' ' + issues.join('; '))
  }
  return examples.length
}

function skill(root: string, name: string, names: string[]): SkillDetail {
  const folder = join(root, 'skills', name, 'contracts')
  const path = join(folder, 'capabilities.json')
  const profile = checked<SkillProfile>(loadData(path), profileSchema, path)
  if (profile.name !== name) throw new Error('Capability name mismatch in ' + path)
  const cases = loadCases(root, name, names)
  const count = verifyExamples(name, folder, cases)
  return {
    ...profile,
    cases,
    series: [],
    checks: [
      {
        name: 'Perfil',
        passed: true,
        detail: 'Nome, finalidade, ferramentas e limites declarados',
      },
      {
        name: 'Cenários',
        passed: true,
        detail: cases.length + ' casos com destino válido e IDs únicos',
      },
      {
        name: 'Entrada',
        passed: true,
        detail: count + ' exemplo(s) válido(s), vazio e nulo rejeitados',
      },
      {
        name: 'Saída',
        passed: true,
        detail: count + ' exemplo(s) válido(s), vazio e nulo rejeitados',
      },
    ],
  }
}

/** Read every installed skill, including ones added after this dashboard was built. */
export function loadCatalog(root: string): SkillDetail[] {
  const names = readdirSync(join(root, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  if (!names.length) throw new Error('The skill catalog cannot be empty')
  return names.map((name) => skill(root, name, names))
}
