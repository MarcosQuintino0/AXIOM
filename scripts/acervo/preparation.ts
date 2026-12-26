import { join, resolve } from 'node:path'

import { selectProduct } from '../../src/context/knowledge/catalog.js'
import { preview } from '../../src/context/knowledge/onboarding.js'
import { readLocal } from '../../src/context/knowledge/paths.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { parseConfig, type PreparationConfig, separateRoots } from './config.js'
import { discover, type Omission } from './discovery.js'
import { type Journey, sample, suggestJourneys } from './journeys.js'
import { findSignals } from './signals.js'
import { type PreparedSource, readSources } from './sources.js'
import { publish } from './staging.js'

const examples = 20

function groupOmissions(omissions: Omission[]) {
  const groups = new Map<string, string[]>()
  for (const { path, reason } of omissions) {
    const paths = groups.get(reason)
    if (paths) paths.push(path)
    else groups.set(reason, [path])
  }
  return [...groups]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([reason, paths]) => ({
      reason,
      count: paths.length,
      paths: paths.sort().slice(0, examples),
    }))
}

function describeJourney(journey: Journey, chosen: Set<string>) {
  const { name, titles, matchesObjective, sources } = journey
  const count = (kind: PreparedSource['kind']) => sources.filter((row) => row.kind === kind).length
  return {
    name,
    titles,
    matchesObjective,
    documents: count('document'),
    tests: count('test'),
    code: count('code'),
    selected: sources.filter(({ id }) => chosen.has(id)).length,
  }
}

function knowledgeFiles(config: PreparationConfig, selected: PreparedSource[]) {
  const { component, revision, name } = config
  const { organization, product, version } = config.scope
  const scope = { ...config.scope, sources: selected.map(({ id }) => id).sort() }
  const sources = selected.map(({ id, kind, input }) => ({
    id,
    component,
    revision,
    kind,
    path: input,
  }))
  const catalog = { products: [{ organization, product, version, name, sources }] }
  // The generated pair must satisfy the same contract that will read it later.
  if (selected.length) selectProduct(scope, catalog)
  return { scope, catalog }
}

function summarize(selected: number, outside: number, omitted: number, blockers: number) {
  if (blockers) return 'Preparação bloqueada: a leitura ficou incompleta. Veja "blockers".'
  if (!selected) return 'Nenhum arquivo pode ser preparado. Veja "omissions".'
  return (
    `${selected} arquivo(s) prontos para preparar, ${outside} fora da amostra e ${omitted} ` +
    'omissão(ões). As jornadas são sugestões por nome, sem regra confirmada. Nada foi gravado.'
  )
}

async function build(qaRoot: string, originalRoot: string, configFile: string) {
  const config = parseConfig(readLocal(resolve(qaRoot), configFile))
  const { qa, original } = await separateRoots(resolve(qaRoot), resolve(originalRoot))
  const found = await discover(original, config.folders)
  const { sources, omissions, blockers } = await readSources(original, found, config)
  const journeys = suggestJourneys(sources, config.objective)
  const { selected, outside } = sample(journeys)
  const files = knowledgeFiles(config, selected)
  const chosen = new Set(selected.map(({ id }) => id))
  const report = {
    ...(config.provisional ? { provisional: true } : {}),
    identity: config.provisional ? { ...files.scope, version: null } : files.scope,
    authorization: {
      original,
      folders: config.folders.includes('.') ? 'all' : config.folders,
      component: config.component,
      revision: config.revision,
    },
    partial: blockers.length > 0 || outside.length > 0 || omissions.length > 0,
    blockers,
    journeys: journeys.map((journey) => describeJourney(journey, chosen)),
    sources: selected.map(({ id, path, input, kind, title, hash, records }) => {
      return { id, path, input, kind, title, hash, records }
    }),
    signals: findSignals(selected),
    outsideSample: outside.map(({ path }) => path).sort(),
    omissions: groupOmissions(omissions),
    summary: config.provisional
      ? 'Rascunho sem versão. Confirme a versão e repita a prévia antes de copiar ou sincronizar.'
      : summarize(selected.length, outside.length, omissions.length, blockers.length),
  }
  const ready = !config.provisional && blockers.length === 0 && selected.length > 0
  const inventory = sources.map(({ path, hash }) => [path, hash])
  // Both roots take part, so a reviewed token cannot be replayed into another QA folder.
  const token = ready ? digest(JSON.stringify({ qa, original, config, inventory, report })) : null
  const destination = token && join(qa, 'acervo-' + token.slice(0, 16))
  return { selected, files, proposal: { token, destination, ...report } }
}

type Build = Awaited<ReturnType<typeof build>>

/** Publish only a copy that the knowledge preview accepts, and return the token it issued. */
function emit(folder: string, { selected, files, proposal }: Build) {
  const json = (name: string, value: unknown): [string, string] => [
    name,
    JSON.stringify(value, null, 2) + '\n',
  ]
  const outputs = [
    ...selected.map(({ input, content }): [string, string] => [input, content]),
    json('preparation.json', proposal),
    json('scope.json', files.scope),
    json('catalog.json', files.catalog),
  ]
  return publish(folder, outputs, (staging) => {
    const { issues, token } = preview(staging, files.scope, 'catalog.json')
    const reasons = [...new Set(issues.map(({ reason }) => reason))].join(', ')
    requireThat(token, 'A cópia não passou na prévia do Acervo: ' + (reasons || 'sem registros'))
    return { issues, token }
  })
}

/** Inventory the granted folders and propose a collection without writing anything. */
export async function previewPreparation(qaRoot: string, originalRoot: string, configFile: string) {
  return (await build(qaRoot, originalRoot, configFile)).proposal
}

/**
 * Read the original again and write the copies only if every byte still matches the token. The
 * knowledge store stays untouched: importing remains a separate, explicit decision.
 */
export async function applyPreparation(
  qaRoot: string,
  originalRoot: string,
  configFile: string,
  token: string,
) {
  const current = await build(qaRoot, originalRoot, configFile)
  const { destination, token: expected } = current.proposal
  requireThat(
    expected && destination && token === expected,
    'Prévia incompleta ou alterada. Gere e revise uma nova prévia.',
  )
  const { issues, token: knowledgeToken } = emit(destination, current)
  return {
    folder: destination,
    scope: 'scope.json',
    catalog: 'catalog.json',
    sources: current.selected.length,
    partial: current.proposal.partial,
    imported: false,
    issues,
    knowledgeToken,
    next: 'Revise a pasta. Depois rode "scripts/knowledge.ts preview" e "apply" com scope.json e catalog.json.',
  }
}
