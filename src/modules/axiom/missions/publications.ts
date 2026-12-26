import { reviewCasesOf } from './agent-cases.js'
import { type Publication, type PublicationKind, Refusal } from './model.js'
import { agentReport } from './publication-text.js'
import { type Row, sha256 } from './store.js'
import { type Attempt, loadAttempt } from './store-attempts.js'
import { readStrings } from './store-decode.js'
import { casesOf, resultsOf, tamperedCases } from './store-records.js'
import { limitsOf } from './views-limits.js'
import { log, now, type Ports } from './worker-context.js'
import { specsOf } from './worker-run.js'

const LIMIT = 4000

const digestOf = (entry: Pick<Publication, 'target' | 'version' | 'text' | 'attachments'>) =>
  sha256(JSON.stringify([entry.target, entry.version, entry.text, entry.attachments]))

const decode = (row: Row): Publication => ({
  id: String(row.id),
  kind: row.kind === 'note' ? 'note' : 'report',
  attempt: String(row.attempt),
  ticketNumber: String(row.ticketNumber),
  version: String(row.version),
  target: String(row.target),
  text: String(row.text),
  attachments: readStrings(String(row.attachments)),
  digest: String(row.digest),
  state:
    row.state === 'sending' || row.state === 'uncertain' || row.state === 'confirmed'
      ? row.state
      : 'draft',
  approved: String(row.approved),
  receipt: String(row.receipt),
})

/** The text prepared for an attempt, when there is one. */
export function findPublication(
  ports: Ports,
  attempt: string,
  kind: PublicationKind,
): Publication | undefined {
  const row = ports.store.get(
    'SELECT * FROM publications WHERE attempt=? AND kind=?',
    attempt,
    kind,
  )
  return row && decode(row)
}

function load(ports: Ports, id: string): Publication {
  const row = ports.store.get('SELECT * FROM publications WHERE id=?', id)
  if (!row) throw new Refusal('Não encontrei esse texto.')
  return decode(row)
}

function save(ports: Ports, entry: Publication): Publication {
  ports.store.run(
    'INSERT OR REPLACE INTO publications VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    entry.id,
    entry.kind,
    entry.attempt,
    entry.ticketNumber,
    entry.version,
    entry.target,
    entry.text,
    JSON.stringify(entry.attachments),
    entry.digest,
    entry.state,
    entry.approved,
    entry.receipt,
  )
  return entry
}

const reviews: Readonly<Record<Attempt['review'], string>> = {
  none: 'sem revisor',
  pending: 'pendente',
  confirmed: 'confirmada por um revisor',
  diverged: 'com divergência do revisor',
}

function failureText(ports: Ports, attempt: Attempt): string[] {
  const results = resultsOf(ports.store, attempt.id)
  const specs = specsOf(ports, attempt)
  return casesOf(ports.store, attempt.id)
    .filter((row) => row.status === 'failed')
    .flatMap((row) => {
      const failures = results.filter(
        (result) => result.caseId === row.caseId && result.status === 'failed',
      )
      const first = failures[0]?.evidence
      if (!first) return []
      return [
        '',
        `Falha ${row.caseId}: ${specs.get(row.caseId)?.title ?? ''}`,
        `Esperado: ${first.expected}`,
        `Observado: ${first.observed}`,
        `Reproduções: ${failures.map((result) => result.evidence.subject).join(', ')}`,
        ...(first.caution === undefined ? [] : [`Atenção: ${first.caution}`]),
      ]
    })
}

function reportText(ports: Ports, attempt: Attempt): string {
  const limits = limitsOf(ports, attempt)
  const title = ports.catalog.tickets.find((entry) => entry.number === attempt.ticketNumber)?.title
  const own = reviewCasesOf(ports.store, attempt.id).map((item) => item.spec)
  const refunds = [...specsOf(ports, attempt).values(), ...own].some((spec) =>
    spec.program?.checks.some(({ check }) => check === 'refund-count' || check === 'refund-total'),
  )
  const scope =
    'O resultado se refere aos cenários executados. A falha pode ser diferente da relatada no chamado.'
  const payment = 'Pedidos de estorno não comprovam o recebimento de créditos pelo cliente.'
  if (attempt.team.mode === 'agents') {
    const symptom =
      'Falta do valor ou crédito em dobro para o cliente só se confirma com uma verificação específica.'
    return agentReport(ports, attempt, {
      notices: [scope, ...(refunds ? [payment, symptom] : [])],
      review: reviews[attempt.review],
      limits,
      max: LIMIT,
    })
  }
  return [
    `Chamado #${attempt.ticketNumber}: ${title ?? ''}`,
    `Versão ${attempt.version}, base ${attempt.base}.`,
    scope,
    ...(refunds ? [payment] : []),
    ...failureText(ports, attempt),
    '',
    `Revisão: ${reviews[attempt.review]}.`,
    ...(limits.length > 0 ? ['', 'Limites:', ...limits.map((limit) => `- ${limit}`)] : []),
  ]
    .join('\n')
    .slice(0, LIMIT)
}

function attachmentsOf(ports: Ports, id: string, kind: PublicationKind): string[] {
  const failedOnly = kind === 'report'
  const failed = new Set(
    casesOf(ports.store, id)
      .filter((row) => row.status === 'failed')
      .map((row) => row.caseId),
  )
  return resultsOf(ports.store, id)
    .filter((result) => !failedOnly || failed.has(result.caseId))
    .map((result) => `${result.caseId} ${result.agent} ${result.round}: ${result.evidence.subject}`)
}

function draft(ports: Ports, attempt: Attempt, kind: PublicationKind): void {
  const failedOnly = kind === 'report'
  const attachments = attachmentsOf(ports, attempt.id, kind)
  const content = {
    target: failedOnly
      ? `Zoho Sprints / Mercado Demo / #${attempt.ticketNumber}`
      : 'Portal de versões do Mercado Demo',
    version: attempt.version,
    text: failedOnly ? reportText(ports, attempt) : ports.catalog.releaseText(attempt.ticketNumber),
    attachments,
  }
  save(ports, {
    id: `${attempt.id}-${kind}`,
    kind,
    attempt: attempt.id,
    ticketNumber: attempt.ticketNumber,
    ...content,
    digest: digestOf(content),
    state: 'draft',
    approved: '',
    receipt: '',
  })
}

/** Prepare the report of a failure, or the note of a proved correction. */
export function draftPublications(ports: Ports, id: string): void {
  const attempt = loadAttempt(ports.store, id)
  const proved = attempt.kind === 'retest' && attempt.outcome === 'passed'
  if (attempt.outcome !== 'failed' && !proved) return
  if (tamperedCases(ports.store, id).length > 0) {
    log(ports, attempt, 'Motor', 'A evidência não confere com o registro. Nenhum texto preparado.')
    return
  }
  draft(ports, attempt, proved ? 'note' : 'report')
}

/** Change the text of a draft. The approval is bound to the new content. */
export function editPublication(ports: Ports, id: string, text: string): Publication {
  return ports.store.transaction(() => {
    const entry = load(ports, id)
    const trimmed = text.trim()
    if (entry.state !== 'draft') throw new Refusal('Só um rascunho pode ser editado.')
    if (trimmed.length === 0 || trimmed.length > LIMIT)
      throw new Refusal('O texto precisa ter de 1 a 4000 caracteres.')
    const changed = { ...entry, text: trimmed }
    return save(ports, { ...changed, digest: digestOf(changed) })
  })
}

const operationOf = (entry: Publication) => `${entry.id}:${entry.digest}`

/** Send exactly the approved content. A second approval never creates a second post. */
export function approvePublication(
  ports: Ports,
  id: string,
  digest: string,
  loseAnswer: boolean,
): Publication {
  const current = load(ports, id)
  if (current.digest !== digest || current.digest !== digestOf(current))
    throw new Refusal('O texto mudou desde a sua leitura. Revise e aprove de novo.')
  if (current.state === 'confirmed' || current.state === 'sending') return current
  if (current.state === 'uncertain')
    throw new Refusal('O envio ficou sem resposta. Confira o destino antes de reenviar.')
  const attachments = attachmentsOf(ports, current.attempt, current.kind)
  if (
    !attachments.length ||
    digestOf({ ...current, attachments }) !== digest ||
    tamperedCases(ports.store, current.attempt).length
  )
    throw new Refusal('A evidência mudou desde a prévia. Envio bloqueado.')
  const sending = save(ports, { ...current, state: 'sending', approved: now(ports) })
  try {
    const { receipt } = ports.destination.deliver(operationOf(sending), sending)
    if (loseAnswer) return save(ports, { ...sending, state: 'uncertain' })
    return save(ports, { ...sending, state: 'confirmed', receipt })
  } catch {
    save(ports, { ...sending, state: 'uncertain' })
    throw new Refusal('O destino não respondeu. Confira antes de reenviar.')
  }
}

/** Look at the destination for the receipt of a send without answer. */
export function checkPublication(ports: Ports, id: string): Publication {
  const entry = load(ports, id)
  if (entry.state !== 'uncertain') return entry
  const found = ports.destination.find(operationOf(entry))
  if (!found) return save(ports, { ...entry, state: 'draft', approved: '' })
  if (found.digest !== entry.digest)
    throw new Refusal('O destino tem um conteúdo diferente do aprovado. Confira à mão.')
  return save(ports, { ...entry, state: 'confirmed', receipt: found.receipt })
}
