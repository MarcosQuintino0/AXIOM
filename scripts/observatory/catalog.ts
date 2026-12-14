import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { Ajv } from 'ajv'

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

function verifyExamples(folder: string, cases: SkillCase[], side: 'input' | 'output') {
  const path = join(folder, side + '.schema.json')
  const ajv = new Ajv({ strict: true, ownProperties: true })
  const validate = ajv.compile(contractFile(path))
  const examples = cases.filter((entry) => entry.kind === 'behavior')
  for (const entry of examples) {
    if (!validate(entry[side]))
      throw new Error(path + ' ' + entry.id + ' ' + ajv.errorsText(validate.errors))
  }
  if (validate({}) || validate(null)) throw new Error('Empty examples accepted in ' + path)
  return examples.length
}

function skill(root: string, name: string, names: string[]): SkillDetail {
  const folder = join(root, 'skills', name, 'contracts')
  const path = join(folder, 'capabilities.json')
  const profile = checked<SkillProfile>(loadData(path), profileSchema, path)
  if (profile.name !== name) throw new Error('Capability name mismatch in ' + path)
  const cases = loadCases(root, name, names)
  const input = verifyExamples(folder, cases, 'input')
  const output = verifyExamples(folder, cases, 'output')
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
        detail: input + ' exemplo(s) válido(s), vazio e nulo rejeitados',
      },
      {
        name: 'Saída',
        passed: true,
        detail: output + ' exemplo(s) válido(s), vazio e nulo rejeitados',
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
