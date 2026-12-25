import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../../contracts/record.js'
import { checkStandards } from '../../standards/check.js'
import { selectProject } from '../../standards/files.js'
import { inventoryCases } from '../../standards/inventory.js'
import { PARAMETER_CODES } from '../../standards/parameters.js'
import { MECHANISM, sameAsTemplate, suiteHash } from '../files.js'
import { INVARIANTS } from '../invariants.js'
import { type Plan, readPlan } from '../plan.js'
import { checkActions } from './actions.js'
import { checkCode } from './assertions.js'
import { checkCases } from './cases.js'
import { checkConditions } from './conditions.js'
import { checkLocators } from './locators.js'
import { alert, blocker, type Issue } from './model.js'
import { checkSources } from './sources.js'
import { checkStructure } from './structure.js'

const TABLE =
  'Use uma constante com nome e um laço simples: const CASOS = [{ titulo: "… [ID]", … }] e ' +
  'for (const caso of CASOS) { test(caso.titulo, …) }, sem outro comando dentro do laço.'

/** Standards rules that the plan replaces: the structured spec header. */
const REPLACED = new Set(['QA-02'])

function codeFiles(suite: string, folder: string): string[] {
  if (!existsSync(join(suite, folder))) return []
  return readdirSync(join(suite, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder + '/' + entry.name
    if (entry.isDirectory()) return codeFiles(suite, path)
    return entry.isFile() && /\.[cm]?tsx?$/.test(entry.name) ? [path] : []
  })
}

function codeIssues(suite: string, plan: Plan) {
  const invariant = new Set(
    plan.casos.filter(({ regra }) => Object.hasOwn(INVARIANTS, regra)).map(({ id }) => id),
  )
  const files = [...codeFiles(suite, 'tests'), ...codeFiles(suite, 'src')].map((file) => ({
    file,
    text: readFileSync(join(suite, file), 'utf8'),
  }))
  const specs = files.filter(({ file }) => file.endsWith('.spec.ts'))
  return [
    ...files.flatMap(({ file, text }) => checkCode(file, text, invariant)),
    ...files.flatMap(({ file, text }) => checkConditions(file, text)),
    ...files.flatMap(({ file, text }) => checkLocators(file, text)),
    ...checkActions(plan, specs),
    ...checkStructure(specs, invariant),
  ]
}

function standardsIssues(suite: string) {
  const selection = selectProject(suite, { path: '.', profile: 'playwright' })
  return checkStandards(selection)
    .findings.filter(({ severity, rule }) => severity === 'blocker' && !REPLACED.has(rule))
    .map(({ code, file, message }) => blocker('padrao:' + code, file, message))
}

function mechanismIssues(suite: string) {
  return MECHANISM.filter((path) => !sameAsTemplate(suite, path)).map((path) =>
    blocker(
      'mecanismo-alterado',
      path,
      'Restaure o arquivo do modelo. Sem ele a prova não vale: crie a suíte de novo e copie-o.',
    ),
  )
}

/** Scratch scripts written while exploring or cleaning up are not part of the delivery. */
function looseFiles(suite: string) {
  return readdirSync(suite, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:[cm]?[jt]s|sql|sh|ps1|py)$/.test(entry.name))
    .filter(({ name }) => !/\.config\.[cm]?[jt]s$/.test(name))
    .map(({ name }) => blocker('arquivo-solto', name, 'Apague o rascunho ou leve-o a src.'))
}

function staleProof(suite: string): Issue[] {
  const file = join(suite, 'evidencias', 'prova.json')
  if (!existsSync(file)) return []
  const proof: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (isRecord(proof) && proof.hash === suiteHash(suite)) return []
  return [
    alert('prova-velha', 'evidencias/prova.json', 'A suíte mudou depois da prova. Rode prove.'),
  ]
}

function planIssues(suite: string): Issue[] {
  let plan: Plan
  try {
    plan = readPlan(suite)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return [blocker('plano-invalido', 'plano.json', error.message)]
  }
  const inventory = inventoryCases(suite, { path: '.', profile: 'playwright' })
  return [
    ...checkSources(suite, plan),
    ...checkCases(plan, inventory.cases),
    ...inventory.problems
      .filter(({ code }) => PARAMETER_CODES.has(code))
      .map(({ file, line }) => blocker('tabela-ilegivel', `${file}:${line ?? 1}`, TABLE)),
    ...codeIssues(suite, plan),
  ]
}

/** Static review of a web suite. Nothing from the suite is executed or imported. */
export function checkSuite(suite: string) {
  const issues = [
    ...planIssues(suite),
    ...mechanismIssues(suite),
    ...looseFiles(suite),
    ...standardsIssues(suite),
    ...staleProof(suite),
  ]
  const unique = [...new Map(issues.map((item) => [item.codigo + item.onde, item])).values()]
  const blockers = unique.filter(({ nivel }) => nivel === 'bloqueio').length
  return {
    status: blockers ? 'bloqueado' : 'liberado',
    bloqueios: blockers,
    alertas: unique.length - blockers,
    achados: unique,
  }
}
