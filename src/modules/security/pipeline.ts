import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../contracts/record.js'
import type { Candidate, CandidatesFile } from '../../contracts/security.js'
import { type LoadedMission, writeJsonFile } from './mission.js'
import { normaliseNmap, normaliseNuclei, normaliseZap } from './normalize/dynamic.js'
import { normaliseGitleaks, normaliseSemgrep, normaliseTrivy } from './normalize/static.js'
import { containerTarget } from './runner.js'
import { collectSources } from './surface/walk.js'
import { summarise, triage } from './triage.js'

type Normaliser = (text: string) => Candidate[]

const OUTPUTS: readonly [RegExp, Normaliser][] = [
  [/^semgrep\.json$/, normaliseSemgrep],
  [/^gitleaks\.json$/, normaliseGitleaks],
  [/^trivy\.json$/, normaliseTrivy],
  [/^zap-(?:baseline|api).*\.json$/, normaliseZap],
  [/^nuclei\.jsonl$/, normaliseNuclei],
  [/^nmap.*\.xml$/, normaliseNmap],
]

function declared(data: unknown, key: string): string[] {
  const value = isRecord(data) ? data[key] : undefined
  return isRecord(value) ? Object.keys(value) : []
}

function manifestNames(text: string): { production: string[]; development: string[] } {
  try {
    const data: unknown = JSON.parse(text)
    return {
      production: declared(data, 'dependencies'),
      development: declared(data, 'devDependencies'),
    }
  } catch {
    return { production: [], development: [] }
  }
}

/** Names that appear only under devDependencies, so their advisories rarely reach production. */
function devOnlyPackages(sources: readonly string[], cwd: string): Set<string> {
  const production = new Set<string>()
  const development = new Set<string>()
  for (const manifest of collectSources(sources, cwd).manifests) {
    if (!manifest.path.endsWith('package.json')) continue
    const names = manifestNames(manifest.text)
    names.production.forEach((name) => production.add(name))
    names.development.forEach((name) => development.add(name))
  }
  return new Set([...development].filter((name) => !production.has(name)))
}

/** Show scanner findings with the address the operator knows, not the container-side one. */
function publicAddress(item: Candidate, loaded: LoadedMission): Candidate {
  const swap = (text: string) =>
    loaded.mission.urls.reduce((result, url, index) => {
      const inside = containerTarget(loaded.mission, index).url
      return result.replaceAll(inside, url.replace(/\/$/, ''))
    }, text)
  return {
    ...item,
    endpoint: item.endpoint && swap(item.endpoint),
    evidencia: swap(item.evidencia),
    descricao: swap(item.descricao),
  }
}

/** Read every raw tool output in the mission folder, normalise and triage it. */
export function runTriage(loaded: LoadedMission): { file: CandidatesFile; summary: string } {
  const toolsDir = join(loaded.dir, 'ferramentas')
  const names = existsSync(toolsDir) ? readdirSync(toolsDir).sort() : []
  const raw = names.flatMap((name) => {
    const normaliser = OUTPUTS.find(([pattern]) => pattern.test(name))?.[1]
    return normaliser ? normaliser(readFileSync(join(toolsDir, name), 'utf8')) : []
  })
  const file = triage(
    raw.map((item) => publicAddress(item, loaded)),
    { devOnlyPackages: devOnlyPackages(loaded.sources, loaded.cwd) },
  )
  writeJsonFile(join(loaded.dir, 'candidatos.json'), file)
  return { file, summary: summarise(file) }
}
