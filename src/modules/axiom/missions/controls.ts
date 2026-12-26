import { acceptCeiling } from './agent-ceiling.js'
import { checkTeam } from './commands.js'
import { type AgentClient, Refusal, type Team } from './model.js'
import { findPublication } from './publications.js'
import type { Queue } from './queue.js'
import { type Attempt, isLive, loadAttempt, patchAttempt } from './store-attempts.js'
import { addGuidance, questionState, saveQuestion } from './store-records.js'
import { agentTeam, teamOf } from './team.js'
import { applyWish, log, now, type Ports, sameEnvironment } from './worker-context.js'

/** What the actions of a person need. */
export interface Desk {
  ports: Ports
  queue: Queue
}

function live(desk: Desk, id: string): Attempt {
  const attempt = loadAttempt(desk.ports.store, id)
  if (!isLive(attempt.status)) throw new Refusal('Esta tentativa já terminou.')
  return attempt
}

/** Pause at once when nobody holds the attempt, otherwise at the end of the step. */
export function pauseAttempt(desk: Desk, id: string): void {
  const attempt = live(desk, id)
  if (attempt.status === 'paused' || attempt.wish === 'cancel') return
  if (desk.queue.holds(id)) patchAttempt(desk.ports.store, id, { wish: 'pause' })
  else applyWish(desk.ports, attempt, 'pause')
}

/** Put a paused attempt back in the queue, or forget a pause that was not applied yet. */
export function resumeAttempt(desk: Desk, id: string): void {
  const attempt = live(desk, id)
  if (attempt.wish === 'pause') patchAttempt(desk.ports.store, id, { wish: '' })
  if (attempt.status !== 'paused') return
  patchAttempt(desk.ports.store, id, { status: 'queued', waitingFor: 'slot' })
  log(desk.ports, attempt, 'Motor', 'Tentativa retomada.')
}

/** Cancel at once when nobody holds the attempt, otherwise at the end of the step. */
export function cancelAttempt(desk: Desk, id: string): void {
  if (loadAttempt(desk.ports.store, id).status === 'cancelled') return
  const attempt = live(desk, id)
  if (!desk.queue.holds(id)) {
    applyWish(desk.ports, attempt, 'cancel')
    return
  }
  patchAttempt(desk.ports.store, id, { wish: 'cancel' })
  desk.queue.abort(id)
}

/** Rehearse a crash: the current session loses the right to write. */
export function dropSession(desk: Desk, id: string): void {
  const attempt = live(desk, id)
  const working = attempt.status === 'running' || attempt.status === 'recovering'
  if (!working || !desk.queue.holds(id))
    throw new Refusal('Só uma execução em andamento pode ser derrubada.')
  desk.ports.store.transaction(() => {
    patchAttempt(desk.ports.store, id, { session: attempt.session + 1, status: 'recovering' })
    const text = `Sessão ${attempt.session} encerrada. A nova sessão vai conferir o laboratório antes de repetir.`
    log(desk.ports, attempt, 'Motor', text)
  })
  desk.queue.abort(id)
}

/** Keep guidance for the next step. It never adds an operation or a permission. */
export function guideAttempt(desk: Desk, id: string, text: string): void {
  live(desk, id)
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.length > 2000)
    throw new Refusal('A orientação precisa ter de 1 a 2000 caracteres.')
  addGuidance(desk.ports.store, id, trimmed, now(desk.ports))
}

/** Answer the open question of one attempt. The rule itself does not change. */
export function answerQuestion(desk: Desk, id: string, decision: 'keep' | 'decide'): void {
  const attempt = live(desk, id)
  if (questionState(desk.ports.store, id)?.state !== 'open')
    throw new Refusal('Não há pergunta aberta nesta tentativa.')
  const state = decision === 'decide' ? 'decided' : 'kept'
  saveQuestion(desk.ports.store, id, state, now(desk.ports))
  const text =
    state === 'decided'
      ? 'Decisão registrada para esta tentativa.'
      : 'Divergência mantida: o caso fica sem conclusão.'
  log(desk.ports, attempt, 'Motor', text)
}

/** Record that a person read the result. Repeating it keeps the first time. */
export function markRead(desk: Desk, id: string): void {
  const { ports } = desk
  if (isLive(loadAttempt(ports.store, id).status))
    throw new Refusal('Esta investigação ainda não terminou.')
  ports.store.run('INSERT OR IGNORE INTO readings VALUES(?,?)', id, now(ports))
}

function reopen(desk: Desk, attempt: Attempt): void {
  const { ports } = desk
  const report = findPublication(ports, attempt.id, 'report')
  if (report && report.state !== 'draft')
    throw new Refusal('O relato já foi aprovado. Abra outra tentativa.')
  const note = findPublication(ports, attempt.id, 'note')
  if (note && note.state !== 'draft')
    throw new Refusal('A RN já foi aprovada. Abra outra tentativa.')
  if (!sameEnvironment(ports, attempt))
    throw new Refusal('O laboratório mudou desde esta tentativa. Abra outra.')
  ports.store.run('DELETE FROM publications WHERE attempt=?', attempt.id)
  ports.store.run('DELETE FROM readings WHERE attempt=?', attempt.id)
  patchAttempt(ports.store, attempt.id, {
    status: 'queued',
    phase: 'review',
    outcome: undefined,
    ended: '',
    waitingFor: 'slot',
    done: attempt.done.filter((phase) => phase !== 'review' && phase !== 'verdict'),
  })
}

/** Add an independent reviewer to a light attempt, keeping all evidence. */
export function raiseEffort(desk: Desk, id: string, client: AgentClient): void {
  const { store } = desk.ports
  store.transaction(() => {
    const attempt = loadAttempt(store, id)
    const concluded = attempt.status === 'ended' && attempt.reason === ''
    if (attempt.team.effort !== 'light' || (!isLive(attempt.status) && !concluded))
      throw new Refusal('Só uma tentativa leve e não interrompida pode subir para Moderado.')
    const real = attempt.team.mode === 'agents'
    // The person authorizes this exact client. Another choice is never replaced by a paid one.
    if (real && client !== 'claude')
      throw new Refusal(
        'Nesta investigação, o revisor precisa ser o Claude. Atualize a página e autorize de novo.',
      )
    const reviewer = real ? agentTeam('moderate') : teamOf('moderate', { reviewer: client })
    const team: Team = {
      ...reviewer,
      roles: [...attempt.team.roles, ...reviewer.roles.filter((role) => role.kind === 'reviewer')],
    }
    checkTeam(desk.ports, team)
    if (concluded) reopen(desk, attempt)
    else if (attempt.phase === 'verdict') patchAttempt(store, id, { phase: 'review' })
    patchAttempt(store, id, { team, review: 'pending' })
    acceptCeiling(desk.ports, id, team)
    log(desk.ports, attempt, 'Motor', 'Esforço elevado para Moderado, com revisor independente.')
  })
}
