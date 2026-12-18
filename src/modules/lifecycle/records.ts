import { existsSync, lstatSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { writeArtifact } from '../../core/persistence/artifacts.js'
import { read, save } from '../../core/persistence/json.js'
import { hasErrorCode, isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { now } from '../../core/shared/clock.js'
import { cleanText } from '../lifecycle-regression.js'
import type { confirmed } from './evidence.js'
import { failureAt, fileHash, findingId, readVerifiedJson } from './evidence.js'

interface HistoryEntry {
  at: string
  action: string
  status: string
  receipt?: string
  receiptHash?: string
  test?: string | undefined
}

interface HandoffEvidence {
  id: string
  resultHash?: string
}

interface StoredHandoff extends Record<string, unknown> {
  evidence: HandoffEvidence[]
}

/** A local finding and the directory that owns its sealed lifecycle history. */
export interface ActiveBug {
  dir: string
  bug: BugRecord
}

export interface BugRecord {
  finding: string
  reportHash: string
  status: string
  fingerprint?: string
  handoff: StoredHandoff
  confirmation: Record<string, unknown>
  history: HistoryEntry[]
}

export interface CycleReceipt extends Record<string, unknown> {
  status: string
}

export interface VersionTarget {
  version: string
  url: string
}

interface EvidenceReference {
  evidence: string
  resultHash: string
}

/** Look up an artifact without treating a missing path as a filesystem error. */
export function optionalStat(path: string) {
  try {
    return lstatSync(path)
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error
    return undefined
  }
}

/** Allow only ordinary directories at the lifecycle output paths. */
export function checkDirectory(path: string): void {
  const stat = optionalStat(path)
  check(!stat || stat.isDirectory(), 'Os registros locais precisam usar diretórios da missão')
}

/** Read an operator-supplied label or reject missing and overly long values. */
export function textRequired(value: unknown, label: string, max = 4000): string {
  check(
    typeof value === 'string' && value.trim() && value.length <= max,
    `Preencha ${label} (até ${max} caracteres)`,
  )
  return value.trim()
}

function historyEntry(value: unknown): value is HistoryEntry {
  return (
    isRecord(value) &&
    typeof value.at === 'string' &&
    typeof value.action === 'string' &&
    typeof value.status === 'string' &&
    (value.receipt === undefined || typeof value.receipt === 'string') &&
    (value.receiptHash === undefined || typeof value.receiptHash === 'string')
  )
}

function bugHistory(value: unknown): value is HistoryEntry[] {
  return Array.isArray(value) && value.every(historyEntry)
}

function handoffEvidence(value: unknown): value is HandoffEvidence {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    (value.resultHash === undefined || typeof value.resultHash === 'string')
  )
}

function storedBug(value: unknown): value is BugRecord {
  return (
    isRecord(value) &&
    typeof value.finding === 'string' &&
    typeof value.reportHash === 'string' &&
    typeof value.status === 'string' &&
    (value.fingerprint === undefined || typeof value.fingerprint === 'string') &&
    isRecord(value.handoff) &&
    Array.isArray(value.handoff.evidence) &&
    value.handoff.evidence.every(handoffEvidence) &&
    isRecord(value.confirmation) &&
    bugHistory(value.history)
  )
}

/** Read a bug record without altering additional fields stored by earlier versions. */
export function readBug(dir: string): BugRecord | undefined {
  const file = join(dir, 'bug.json')
  if (!existsSync(file)) return undefined
  const bug = read(file)
  check(storedBug(bug), 'Chamado local inválido')
  return bug
}

function redactStrings(value: unknown): unknown {
  if (typeof value === 'string') return cleanText(value)
  if (Array.isArray(value)) return value.map(redactStrings)
  if (isRecord(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactStrings(item)]),
    )
  return value
}

function literal(value: unknown): string {
  return String(value ?? '')
    .split(/\r\n?|\n/)
    .map((line) => `    ${line}`)
    .join('\n')
}

function markdown(bug: BugRecord): string {
  const { handoff, confirmation, history } = bug
  const sections: [string, unknown][] = [
    ['Como reproduzir', handoff.steps],
    ['Preparação', handoff.setup],
    ['Resultado esperado', handoff.expected],
    ['Resultado observado', handoff.observed],
    ['Origem da regra', handoff.source],
    ['Impacto', handoff.impact],
    [
      'Validação independente',
      `${String(confirmation.reviewer)} em ${String(confirmation.at)}\n${String(confirmation.reason)}\n${String(confirmation.reproduction)}`,
    ],
  ]
  return [
    `# Chamado local ${bug.finding}`,
    '',
    literal(handoff.title),
    '',
    `Estado **${bug.status}** · Sessão \`${String(handoff.session)}\``,
    '',
    'Versão e ambiente',
    '',
    literal(`${String(handoff.version)} · ${String(handoff.environment)}`),
    '',
    ...sections.flatMap(([title, body]) => [`## ${title}`, '', literal(body), '']),
    '## Evidências',
    '',
    ...handoff.evidence.map(
      ({ id, resultHash }) =>
        `- ${id} · [Plano](../../${id}/plan.json) · [Resultado](../../${id}/result.json) · SHA-256 \`${resultHash}\``,
    ),
    '',
    '## Histórico',
    '',
    ...history.map(
      ({ at, action, status, receipt }) =>
        `- ${at} · ${action} · ${status}${receipt ? ` · [Registro](${receipt})` : ''}`,
    ),
    '',
  ].join('\n')
}

/** Write the machine record and the matching human-readable bug report. */
export function writeBug(dir: string, bug: BugRecord): void {
  const machine = join(dir, 'bug.json')
  const document = join(dir, 'bug.md')
  for (const file of [machine, document]) {
    const stat = optionalStat(file)
    check(!stat || stat.isFile(), 'O chamado e o histórico precisam usar arquivos da missão')
  }
  save(machine, bug)
  writeArtifact(document, markdown(bug))
}

function checkDuplicate(dir: string, fingerprint: string, reportHash: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !findingId.test(entry.name)) continue
    const existing = readBug(join(dir, entry.name))
    if (!existing) continue
    check(
      existing.finding === entry.name && existing.reportHash === reportHash,
      'Chamado local pertence a outra revisão do relatório',
    )
    check(
      existing.fingerprint !== fingerprint,
      `Já existe um chamado para a mesma falha: ${entry.name}`,
    )
  }
}

/** Open a bug once for the recorded failing assertion and redact the exported report. */
export function openBug(
  dir: string,
  finding: string,
  data: ReturnType<typeof confirmed>,
): BugRecord {
  const parent = dirname(dir)
  mkdirSync(parent, { recursive: true })
  const failure = failureAt(data.main.plan, data.main.result)
  const fingerprint = failure
    ? `${data.main.run.replayOf ?? data.main.run.id}:${failure.step}`
    : undefined
  if (fingerprint) checkDuplicate(parent, fingerprint, data.decision.reportHash)
  const createdAt = now()
  const bug = {
    schema: 1,
    finding,
    fingerprint,
    reportHash: data.decision.reportHash,
    createdAt,
    status: 'open',
    handoff: redactStrings(data.item),
    confirmation: redactStrings(data.decision),
    history: [{ at: createdAt, action: 'bug', status: 'open' }],
  }
  check(storedBug(bug), 'Chamado local inválido')
  mkdirSync(dir, { recursive: true })
  writeBug(dir, bug)
  return bug
}

function persistReceipt(dir: string, attempt: string, name: string, data: CycleReceipt) {
  const receipt = `${attempt}/${name}.json`
  const file = join(dir, receipt)
  save(file, data)
  return { receipt, receiptHash: fileHash(file) }
}

/** Start a new attempt, then persist its finished outcome before returning its receipt. */
export function beginAttempt<Details extends object>(
  dir: string,
  bug: BugRecord,
  kind: 'retest' | 'automate',
  details: Details,
) {
  const group = kind === 'retest' ? 'retests' : 'automation'
  checkDirectory(join(dir, group))
  mkdirSync(join(dir, group), { recursive: true })
  let index = 1
  while (optionalStat(join(dir, group, String(index)))) index++
  const attempt = `${group}/${index}`
  const attemptDir = join(dir, attempt)
  mkdirSync(attemptDir)
  const start = { ...details, at: now(), status: 'started' }
  bug.history.push({
    at: start.at,
    action: kind,
    status: start.status,
    ...persistReceipt(dir, attempt, 'started', start),
  })
  if (kind === 'retest') bug.status = 'retesting'
  writeBug(dir, bug)
  function finish<Result extends object>(status: string, result: Result & { test?: string }) {
    const record = { ...start, ...result, status, finished: now() }
    const reference = persistReceipt(dir, attempt, 'receipt', record)
    bug.history.push({ at: record.finished, action: kind, status, ...reference, test: result.test })
    writeBug(dir, bug)
    return { ...record, ...reference }
  }
  return { attemptDir, finish }
}

/** Verify the recorded receipt and return its resolved file together with the persisted result. */
export function readReceipt(dir: string, entry: HistoryEntry) {
  check(
    entry.receipt &&
      /^(?:retests|automation)\/[1-9]\d*\/(?:started|receipt)\.json$/.test(entry.receipt),
    'Referência de registro inválida',
  )
  const file = join(dir, entry.receipt)
  const record = readVerifiedJson(file, entry.receiptHash, 'Registro do ciclo alterado')
  check(isRecord(record) && typeof record.status === 'string', 'Registro do ciclo inválido')
  const receipt: CycleReceipt = { ...record, status: record.status }
  return { file, record: receipt }
}

/** Find the last attempt of the selected kind and verify its receipt. */
export function latestReceipt(dir: string, bug: { history: HistoryEntry[] }, kind: string) {
  const entry = bug.history.findLast((item) => item.action === kind)
  return entry ? readReceipt(dir, entry).record : null
}

/** Check the version and URL fields stored for either side of a retest. */
export function versionTarget(value: unknown): value is VersionTarget {
  return isRecord(value) && typeof value.version === 'string' && typeof value.url === 'string'
}

function evidenceReference(value: unknown): value is EvidenceReference {
  return (
    isRecord(value) && typeof value.evidence === 'string' && typeof value.resultHash === 'string'
  )
}

function checkStarted(dir: string, history: HistoryEntry[], record: CycleReceipt) {
  const attempts = history.filter((item) => item.action === 'retest')
  const end = attempts.at(-1)
  const begin = attempts.at(-2)
  const message = 'O recibo não corresponde ao início do reteste'
  check(
    end?.status === 'fixed' &&
      end.receipt &&
      /^retests\/[1-9]\d*\/receipt\.json$/.test(end.receipt),
    message,
  )
  check(
    begin?.status === 'started' &&
      begin.receipt === end.receipt.replace('receipt.json', 'started.json'),
    message,
  )
  const start = readReceipt(dir, begin).record
  check(start.status === 'started' && start.at === begin.at && end.at === record.finished, message)
  for (const key of ['at', 'baseline', 'fixed', 'prerequisites', 'comparison', 'effectRule']) {
    check(isDeepStrictEqual(start[key], record[key]), message)
  }
}

/**
 * Require matching start and completion receipts for the current approved retest.
 *
 * Use `recheckedRetest` before granting permanent credit.
 */
export function readApprovedRetestReceipts(dir: string, bug: unknown) {
  check(
    isRecord(bug) && bug.status === 'fixed' && bugHistory(bug.history),
    'Automatização permanente exige reteste vigente aprovado',
  )
  const entry = bug.history.findLast(({ action }) => action === 'retest')
  const receipt = entry && readReceipt(dir, entry)
  check(
    receipt?.record.status === 'fixed',
    'Automatização permanente exige reteste vigente aprovado',
  )
  const { record, file } = receipt
  checkStarted(dir, bug.history, record)
  const { baseline, fixed, verification, prepared, comparison, prerequisites } = record
  check(
    versionTarget(baseline) &&
      versionTarget(fixed) &&
      evidenceReference(verification) &&
      Array.isArray(prepared) &&
      prepared.every(evidenceReference),
    'Registro do reteste inválido',
  )
  const retestDir = dirname(file)
  return {
    ...record,
    effectRule: record.effectRule,
    effect: record.effect,
    baseline,
    fixed,
    verification,
    prepared,
    comparison,
    prerequisites,
    attemptDir: retestDir,
  }
}
