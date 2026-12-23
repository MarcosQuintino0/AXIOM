import { setTimeout as wait } from 'node:timers/promises'

import type { TicketEvidence } from '../../context/evidence-types.js'
import { advise } from './advisor.js'
import { type Analysis, analyze, verdict } from './analysis.js'
import type { Profile, Scope } from './config.js'
import { Journal } from './journal.js'
import { examples, type Snapshot } from './lab.js'
import { verify } from './probes.js'
import { syncSources } from './sources.js'

interface Session {
  id: string
  paused: boolean
  controller: AbortController
}
interface Options {
  folder: string
  demo: boolean
  allowAssistant: boolean
  delay: number
  advisor?: typeof advise
}

function annotations(index: number, data: Analysis) {
  if (index === 1 && data.advice) return ['Sugestão de IA · ' + data.advice]
  if (index === 4 && !data.version) return ['Aguardando versão. Nenhum teste foi disparado.']
  return []
}
function analysis(ticket: TicketEvidence, scope: Scope): Analysis {
  return {
    title: ticket.title,
    description: ticket.description ?? '',
    criteria: ticket.acceptanceCriteria,
    version: scope.version,
    changes: scope.changes,
    coverage: scope.coverage,
    scenarios: scope.probes.map((check) => check.name),
    advice: '',
    observations: [],
  }
}
async function checkpoint(session: Session, delay: number) {
  do {
    await wait(delay, undefined, { signal: session.controller.signal })
  } while (session.paused)
}
/** The queue only accepts the server's configured probes, never instructions from tickets. */
export class Workspace {
  readonly journal: Journal
  snapshot: Snapshot = { tickets: [], pipelines: [], gaps: [] }
  updated = ''
  active: Session | undefined
  private task: Promise<void> | undefined
  private syncing = false
  constructor(
    readonly profile: Profile,
    readonly options: Options,
  ) {
    const { teamId, projectId, sprintId, host } = profile.sources.zoho
    this.journal = new Journal(
      options.folder,
      JSON.stringify([options.demo, profile.product, teamId, projectId, sprintId, host]),
    )
  }
  async sync() {
    if (this.syncing) return
    this.syncing = true
    try {
      this.snapshot = this.options.demo ? examples() : await syncSources(this.profile.sources)
      this.updated = new Date().toISOString()
    } finally {
      this.syncing = false
    }
  }
  signature(ticket: TicketEvidence) {
    const scope = this.profile.scopes.find((entry) => entry.id === ticket.id)
    return JSON.stringify([ticket, scope, this.options.demo ? 'demo' : this.profile.base])
  }
  status(id: string, stored: string) {
    return this.active?.id === id ? (this.active.paused ? 'paused' : 'running') : stored
  }
  control(id: string, op: string) {
    const session = this.active
    if (!session || session.id !== id) return false
    if (op === 'cancel') session.controller.abort()
    else session.paused = op === 'pause'
    return true
  }
  launch(item: string, client: string) {
    if (this.active || this.syncing) return
    const ticket = this.snapshot.tickets.find((entry) => entry.id === item)
    const scope = this.profile.scopes.find((entry) => entry.id === item)
    if (!ticket || !scope) return
    if (
      client !== 'local' &&
      (!this.options.allowAssistant || (client !== 'codex' && client !== 'claude'))
    )
      return
    const id = this.journal.start(item, ticket.title, client, this.signature(ticket))
    const session = { id, paused: false, controller: new AbortController() }
    this.active = session
    this.task = this.execute(session, analysis(ticket, scope), scope, client)
      .catch(() =>
        this.journal.finish(id, session.controller.signal.aborted ? 'cancelled' : 'error'),
      )
      .finally(() => {
        this.active = undefined
      })
    return id
  }
  private async inspect(client: 'claude' | 'codex', data: Analysis, signal: AbortSignal) {
    const { title, description, criteria, changes } = data
    return (this.options.advisor ?? advise)(
      client,
      JSON.stringify({ title, description, criteria, changes }),
      signal,
    )
  }
  private async execute(
    session: Session,
    data: Analysis,
    scope: Scope,
    client: 'local' | 'claude' | 'codex',
  ) {
    const { id, controller } = session
    const { signal } = controller
    for (let index = 0; index < 8; index++) {
      await checkpoint(session, this.options.delay)
      if (index === 1 && client !== 'local') {
        data.advice = await this.inspect(client, data, signal)
      }
      if (index === 4 && scope.version) {
        data.observations = await verify(this.profile.base, scope.probes, signal)
      }
      signal.throwIfAborted()
      const stage = analyze(data)[index]
      if (!stage) throw new Error('Missing analysis stage')
      stage.lines.push(...annotations(index, data))
      this.journal.append(id, stage, index)
    }
    this.journal.finish(id, verdict(data))
  }
  async close() {
    this.active?.controller.abort()
    await this.task
    this.journal.close()
  }
}
