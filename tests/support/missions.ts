import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import type { Advisor } from '../../src/modules/axiom/advisor.js'
import { type MissionOptions, Missions } from '../../src/modules/axiom/missions/engine.js'
import type {
  AttemptView,
  BaseName,
  CaseSpec,
  Catalog,
  Destination,
  Installation,
  LabOperation,
  Laboratory,
  LabReader,
  LabReceipt,
  Publication,
  Scenario,
  Team,
  TicketSpec,
} from '../../src/modules/axiom/missions/model.js'
import { teamOf } from '../../src/modules/axiom/missions/team.js'

/** Behaviour of one scripted case. */
export interface FakeCase {
  id: string
  priority?: CaseSpec['priority']
  question?: boolean
  /** The cancellation is sent twice at the same time. */
  twice?: boolean
  loseAnswerAt?: string
  fails?: (version: string, role: 'executor' | 'reviewer') => boolean
}

/** Fails on the version with the defect, passes on the corrected one. */
export const defect = (version: string) => version === '1.0.0'

const ticket = (number: string, base: BaseName): TicketSpec => ({
  number,
  title: `Chamado ${number}`,
  summary: 'Resumo',
  description: 'Descrição',
  area: 'Vendas',
  kind: 'Defeito',
  priority: 'high',
  base,
  version: '1.0.0',
  criteria: ['Um estorno por pagamento'],
})

interface Hold {
  reached: Promise<void>
  release: () => void
}

/** In-memory laboratory that counts every execution and can delay an answer. */
export class FakeLab implements Laboratory {
  readonly effects = new Map<string, LabReceipt>()
  readonly executed: { base: BaseName; key: string }[] = []
  onExecute: ((operation: LabOperation) => void) | undefined
  private readonly installed: Record<BaseName, Installation> = {
    A: { base: 'A', version: '1.0.0', generation: 1 },
    B: { base: 'B', version: '1.0.0', generation: 1 },
  }
  private waiting: { match: (key: string) => boolean; wait: () => Promise<void> } | undefined

  /** Delay the answer of the first matching operation, after its effect. */
  hold(match: (key: string) => boolean = () => true): Hold {
    let release = () => {}
    let arrive = () => {}
    const reached = new Promise<void>((resolve) => (arrive = resolve))
    const gate = new Promise<void>((resolve) => (release = resolve))
    this.waiting = {
      match,
      wait: () => {
        arrive()
        return gate
      },
    }
    return { reached, release }
  }

  installation(base: BaseName) {
    return this.installed[base]
  }
  install(base: BaseName, version: string) {
    const generation = this.installed[base].generation + 1
    this.installed[base] = { base, version, generation }
    return this.installed[base]
  }
  reader(): LabReader {
    return {
      sale: () => undefined,
      refunds: () => [],
      movements: () => [],
      history: () => [],
      salesBetween: () => [],
      search: () => [],
      receipts: () => [],
    }
  }
  async execute(base: BaseName, operation: LabOperation) {
    const { key } = operation
    this.executed.push({ base, key })
    this.onExecute?.(operation)
    const receipt = this.effects.get(key) ?? {
      key,
      sale: `V-${this.effects.size + 1}`,
      time: '2026-01-01T00:00:00.000Z',
      text: operation.kind,
    }
    this.effects.set(key, receipt)
    const held = this.waiting
    if (held?.match(key)) {
      this.waiting = undefined
      await held.wait()
    }
    return receipt
  }
  find(_base: BaseName, key: string) {
    return this.effects.get(key)
  }
  close() {}
}

function scenario(lab: FakeLab, base: BaseName, entry: FakeCase, spec: CaseSpec): Scenario {
  return {
    spec,
    ...(entry.loseAnswerAt === undefined ? {} : { loseAnswerAt: entry.loseAnswerAt }),
    async run(tools) {
      const [created] = await tools.act('create', [
        { kind: 'create-sale', cents: 100, installments: 1, date: '2026-01-01' },
      ])
      const sale = created?.sale ?? ''
      const cancel = { kind: 'cancel-sale' as const, sale }
      await tools.act('cancel', entry.twice ? [cancel, cancel] : [cancel])
      const role = created?.key.includes(':reviewer:') ? 'reviewer' : 'executor'
      const failed = entry.fails?.(lab.installation(base).version, role) ?? false
      return {
        subject: `Venda ${sale}`,
        expected: 'Um estorno',
        observed: failed ? 'Dois estornos' : 'Um estorno',
        matches: !failed,
        timeline: [],
      }
    },
  }
}

/** Catalog with three tickets and the scripted cases. */
function fakeCatalog(lab: FakeLab, cases: FakeCase[]): Catalog {
  const tickets = [ticket('4521', 'A'), ticket('4522', 'A'), ticket('4523', 'B')]
  const specs = cases.map((entry): CaseSpec => ({
    id: entry.id,
    title: `Cenário ${entry.id}`,
    origin: 'Critério 1',
    priority: entry.priority ?? 'normal',
    rule: 'R-1',
    ...(entry.question ? { question: 'Q-1' } : {}),
  }))
  return {
    tickets,
    fixedVersion: '1.0.1',
    manifest: (version) => ({
      version,
      commits: [{ sha: 'abc123', repository: 'api', module: 'vendas', summary: 'Ajuste' }],
    }),
    rules: () => [
      { id: 'R-1', title: 'Estorno', text: 'Um por pagamento', state: 'approved', source: 'KC' },
    ],
    question: () =>
      cases.some((entry) => entry.question)
        ? {
            id: 'Q-1',
            caseId: cases.find((entry) => entry.question)?.id ?? '',
            title: 'Prazo',
            sources: [],
            decision: 'Dois dias',
          }
        : undefined,
    impact: () => ({
      items: [{ from: 'vendas', to: 'Fechamento', reason: 'Sem massa.', reach: 'outside' }],
      factors: [],
      score: 7,
      priority: 'high',
    }),
    plans: () => [
      { version: 1, reason: 'Chamado e regras.', cases: specs.slice(0, 1) },
      { version: 2, reason: 'Commit pede repetição.', cases: specs },
    ],
    scenario: (number, caseId) => {
      const index = cases.findIndex((entry) => entry.id === caseId)
      const entry = cases[index]
      const spec = specs[index]
      const base = tickets.find((item) => item.number === number)?.base ?? 'A'
      return entry && spec ? scenario(lab, base, entry, spec) : undefined
    },
    suggestion: (_number, role) => `Sugestão para ${role}`,
    releaseText: () => 'Correção do estorno duplicado.',
  }
}

/** Destination that counts deliveries. */
class FakeDestination implements Destination {
  readonly posts = new Map<string, { receipt: string; digest: string }>()
  deliveries = 0
  deliver(operation: string, publication: Publication) {
    this.deliveries += 1
    const post = this.posts.get(operation) ?? {
      receipt: `Z-${this.posts.size + 1}`,
      digest: publication.digest,
    }
    this.posts.set(operation, post)
    return post
  }
  find(operation: string) {
    return this.posts.get(operation)
  }
  close() {}
}

const standard: FakeCase[] = [{ id: 'CT-1', fails: defect, priority: 'critical' }, { id: 'CT-2' }]

export interface BenchOptions {
  cases?: FakeCase[]
  advisor?: Advisor
  allowAssistant?: boolean
  clock?: () => number
  proofs?: MissionOptions['proofs']
}

/** A temporary folder with fakes. `open` can be called again to restart the panel. */
export async function bench(t: TestContext, options: BenchOptions = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'axiom-missions-'))
  const lab = new FakeLab()
  const catalog = fakeCatalog(lab, options.cases ?? standard)
  const destination = new FakeDestination()
  const opened: Missions[] = []
  const settings: MissionOptions = {
    folder,
    catalog,
    laboratory: lab,
    destination,
    allowAssistant: options.allowAssistant ?? false,
    delay: 0,
    ...(options.advisor ? { advisor: options.advisor } : {}),
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.proofs ? { proofs: options.proofs } : {}),
  }
  const open = (allowAssistant = settings.allowAssistant) => {
    const missions = new Missions({ ...settings, allowAssistant })
    opened.push(missions)
    return missions
  }
  t.after(async () => {
    for (const missions of opened) await missions.close()
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  return { folder, lab, destination, catalog, open, missions: open() }
}

/** Receive ticket 4521 and start its first attempt. */
export function begin(missions: Missions, team: Team = teamOf('light')): string {
  const [arrival] = missions.receive('one')
  return missions.start(arrival?.id ?? '', 1, team)
}

/** The view of an attempt that must exist. */
export function view(missions: Missions, id: string): AttemptView {
  const found = missions.attempt(id)
  if (!found) throw new Error(`Unknown attempt ${id}`)
  return found
}

/** Wait for an observable condition. */
export async function until(condition: () => boolean): Promise<void> {
  for (let turn = 0; turn < 2000; turn += 1) {
    if (condition()) return
    await sleep(2)
  }
  throw new Error('Condition not reached')
}

/** Keys executed more than once. */
export const repeated = (lab: FakeLab) =>
  lab.executed.map((entry) => entry.key).filter((key, index, keys) => keys.indexOf(key) !== index)
