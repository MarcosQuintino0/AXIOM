/*
 * Impact of a mission read from authorized sources: a real Git difference, code and documents of
 * the exact version of the attempt. It exists only with the proofs and with an explicit profile.
 */
import type { Attempt } from '../missions/store-attempts.js'
import type { Ports } from '../missions/worker-context.js'
import { collect, type Findings, hasRemote } from './impact/collect.js'
import { decodeDossier } from './impact/decode.js'
import type { ImpactDossier, ImpactReading } from './impact/model.js'
import { type ImpactProfile, loadImpactProfile } from './impact/profile.js'
import { signalsOf } from './impact/signals.js'
import { gapOf, limits, notice } from './impact/wording.js'
import type { ProofVault } from './vault.js'

type Reader = Pick<ProofVault, 'recall'>
/** What the analysis needs from the engine. */
interface Desk extends Pick<Ports, 'catalog' | 'clock'> {
  proofs?: { vault: Pick<ProofVault, 'recall' | 'keep'>; impactProfile?: string | undefined }
}
type Subject = Pick<Attempt, 'id' | 'ticketNumber' | 'version'>
type Result = Findings & Pick<ImpactDossier, 'state'>

/** What the sources said about one attempt. Undefined when they were never analysed. */
export function readDossier(vault: Reader, attempt: string): ImpactReading | undefined {
  try {
    const body = vault.recall('impact', attempt)
    if (body === undefined) return undefined
    const dossier = decodeDossier(body)
    return dossier.attempt === attempt ? { state: 'kept', dossier } : { state: 'damaged' }
  } catch {
    return { state: 'damaged' }
  }
}

const nothing = (state: 'no-version' | 'unavailable', code: string): Result => ({
  state,
  repositories: [],
  files: [],
  changes: [],
  reaches: [],
  risks: [],
  rules: [],
  gaps: [gapOf(code)],
})

async function analyse(ports: Desk, attempt: Subject, profile: ImpactProfile): Promise<Result> {
  const sources = profile.versions.find((entry) => entry.version === attempt.version)
  if (!sources) return nothing('no-version', 'version-not-authorized')
  const ticket = ports.catalog.tickets.find((entry) => entry.number === attempt.ticketNumber)
  if (!ticket) return nothing('unavailable', 'analysis-failed')
  try {
    if (await hasRemote(profile.folder, sources)) return nothing('unavailable', 'remote-refused')
  } catch {
    return nothing('unavailable', 'git-unavailable')
  }
  const findings = await collect(profile.folder, sources, {
    ticket,
    rules: ports.catalog.rules(attempt.ticketNumber),
  })
  // A partial scope would look like a complete one, so every repository is required.
  const complete = findings.repositories.length === sources.repositories.length
  return complete ? { state: 'ready', ...findings } : nothing('unavailable', 'git-unavailable')
}

async function examine(ports: Desk, attempt: Subject, file: string): Promise<ImpactDossier> {
  const profile = await loadImpactProfile(file).catch(() => undefined)
  const result = profile
    ? await analyse(ports, attempt, profile).catch(() => nothing('unavailable', 'analysis-failed'))
    : nothing('unavailable', 'profile-refused')
  return {
    attempt: attempt.id,
    ticketNumber: attempt.ticketNumber,
    version: attempt.version,
    captured: new Date(ports.clock()).toISOString(),
    origin: {
      title: profile?.title ?? '',
      authorization: profile?.authorization ?? '',
      notice,
      profile: profile?.digest ?? '',
    },
    ...result,
    limits: [...limits],
  }
}

function summaryOf(reading: ImpactReading): string {
  if (reading.state === 'damaged')
    return 'A análise de fontes guardada mudou e não será usada nesta tentativa.'
  const { state, version, changes, reaches, gaps } = reading.dossier
  if (state !== 'ready') return `Fontes locais sem análise. ${gaps[0]?.text ?? ''}`.trim()
  const direct = reaches.filter((entry) => entry.reach === 'direct').length
  return `Fontes sintéticas locais da versão ${version}: arquivos alterados ${changes.length}, ligações diretas ${direct}, indiretas ${reaches.length - direct}, lacunas ${gaps.length}.`
}

/**
 * Analyse the sources of an attempt once and keep the result. A restart reads the same dossier.
 * Returns a sentence for the record of the mission, or undefined when nothing was authorized.
 */
export async function attachImpact(ports: Desk, attempt: Subject): Promise<string | undefined> {
  const { vault, impactProfile } = ports.proofs ?? {}
  if (!vault || !impactProfile) return undefined
  const kept = readDossier(vault, attempt.id)
  if (kept) return summaryOf(kept)
  const dossier = await examine(ports, attempt, impactProfile)
  try {
    vault.keep('impact', attempt.id, JSON.stringify(dossier))
  } catch {
    return 'A análise de fontes não pôde ser guardada e não será usada nesta tentativa.'
  }
  return summaryOf({ state: 'kept', dossier })
}

/** Signals of the sources for the agents of an attempt. Empty without a usable dossier. */
export function sourceSignals(ports: Desk, attempt: Subject) {
  const reading = ports.proofs && readDossier(ports.proofs.vault, attempt.id)
  if (reading?.state !== 'kept' || reading.dossier.state !== 'ready') return {}
  return { sinaisDasFontes: signalsOf(reading.dossier) }
}
