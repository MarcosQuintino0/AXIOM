import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AgentTurn } from '../../src/modules/axiom/missions/agent-model.js'
import type {
  AttemptView,
  CaseResult,
  Catalog,
  MissionReads,
  Publication,
  PublicationKind,
  TicketSpec,
  TicketView,
} from '../../src/modules/axiom/missions/model.js'
import { teamOf } from '../../src/modules/axiom/missions/team.js'
import { missionLive, missionScreens } from '../../src/modules/axiom/views/mission-screens.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'

const hostile = '"><img src=x onerror=alert(1)>'
const stamp = '2026-12-25T12:00:00.000Z'

const spec: TicketSpec = {
  number: '4521',
  title: hostile,
  summary: hostile,
  description: hostile,
  area: hostile,
  kind: hostile,
  priority: 'high',
  base: 'A',
  version: '4.18.2',
  criteria: [hostile],
}

const caseSpec = {
  id: 'CT-06',
  title: hostile,
  origin: hostile,
  priority: 'critical' as const,
  rule: 'FIN-018',
}

const result: CaseResult = {
  caseId: 'CT-06',
  role: 'executor',
  agent: 'Executor 1',
  round: 1,
  status: 'failed',
  digest: 'abcdef0123456789',
  time: stamp,
  evidence: {
    subject: hostile,
    expected: hostile,
    observed: hostile,
    matches: false,
    timeline: [{ time: stamp, source: hostile, text: hostile }],
    caution: hostile,
  },
}

function attemptOf(changes: Partial<AttemptView> = {}): AttemptView {
  return {
    id: 'a1',
    ticket: '4521-1',
    number: 1,
    kind: 'investigation',
    origin: '',
    title: hostile,
    ticketNumber: '4521',
    version: '4.18.2',
    base: 'A',
    generation: 1,
    team: teamOf('light'),
    status: 'running',
    wish: '',
    phase: 'run',
    outcome: undefined,
    reason: '',
    waitingFor: '',
    usedMs: 65_000,
    created: stamp,
    ended: '',
    review: 'none',
    counts: { passed: 0, failed: 1, unknown: 0, total: 1 },
    questionOpen: true,
    cases: [{ spec: caseSpec, status: 'failed', results: [result], note: hostile }],
    plans: [
      { version: 1, reason: hostile, cases: [] },
      { version: 2, reason: hostile, cases: [caseSpec] },
    ],
    events: [{ seq: 1, time: stamp, phase: 'ticket', source: hostile, text: hostile }],
    guidance: [{ text: hostile, sent: stamp, received: '', phase: '' }],
    question: {
      spec: {
        id: 'Q1',
        caseId: 'CT-06',
        title: hostile,
        sources: [{ name: hostile, text: hostile }],
        decision: hostile,
      },
      state: 'open',
      answered: '',
    },
    advice: [
      {
        role: { kind: 'executor', number: 1, client: 'simulated' },
        phase: 'run',
        state: 'interrupted',
        text: hostile,
        time: stamp,
      },
    ],
    impact: {
      items: [{ from: hostile, to: hostile, reason: hostile, reach: 'direct' }],
      factors: [{ label: hostile, points: 4 }],
      score: 8,
      priority: 'high',
    },
    done: ['ticket', 'sources', 'impact', 'plan'],
    limits: [hostile],
    ...changes,
  }
}

const ended = (changes: Partial<AttemptView> = {}) =>
  attemptOf({
    status: 'ended',
    outcome: 'failed',
    ended: stamp,
    phase: 'verdict',
    questionOpen: false,
    ...changes,
  })

const publicationOf = (changes: Partial<Publication> = {}): Publication => ({
  id: 'p1',
  kind: 'report',
  attempt: 'a1',
  ticketNumber: '4521',
  version: '4.18.2',
  target: hostile,
  text: hostile,
  attachments: [hostile],
  digest: 'digest-of-preview',
  state: 'draft',
  approved: '',
  receipt: hostile,
  ...changes,
})

const catalog: Catalog = {
  tickets: [spec],
  fixedVersion: '4.18.3',
  manifest: (version) => ({
    version,
    commits: [{ sha: hostile, repository: hostile, module: hostile, summary: hostile }],
  }),
  rules: () => [
    { id: 'FIN-047', title: hostile, text: hostile, state: 'divergent', source: hostile },
  ],
  question: () => undefined,
  impact: () => ({ items: [], factors: [], score: 0, priority: 'normal' }),
  plans: () => [],
  scenario: () => undefined,
  suggestion: () => '',
  releaseText: () => '',
}

interface Fake {
  attempts?: AttemptView[]
  publications?: Publication[]
  installed?: string
  allowAssistant?: boolean
}

function deskOf({ attempts = [attemptOf()], publications = [], ...rest }: Fake = {}): MissionReads {
  const ticket: TicketView = { id: '4521-1', sequence: 1, received: stamp, spec, attempts }
  return {
    tickets: () => [ticket],
    ticket: (id) => (id === ticket.id ? ticket : undefined),
    attempts: () => attempts,
    attempt: (id) => attempts.find((item) => item.id === id),
    publication: (attempt, kind: PublicationKind) =>
      publications.find((item) => item.attempt === attempt && item.kind === kind),
    installation: (base) => ({ base, version: rest.installed ?? '4.18.2', generation: 1 }),
    busy: () => attempts.some((item) => item.status === 'running'),
    catalog,
    allowAssistant: rest.allowAssistant ?? false,
  }
}

function render(view: string, desk: MissionReads, query: Record<string, string> = {}) {
  const params = new URLSearchParams({ view, ...query })
  const screen = missionScreens.get(view)
  assert.ok(screen, view)
  const space = { options: {} } as Workspace
  const props = { space, key: 'csrf', view, id: query['id'] ?? '', params, desk }
  return screen(props)
}

const retest = ended({ id: 'a2', number: 2, kind: 'retest', origin: 'a1', version: '4.18.3' })
const full = () =>
  deskOf({
    attempts: [retest, ended()],
    publications: [publicationOf(), publicationOf({ id: 'p2', kind: 'note', attempt: 'a2' })],
  })

const addresses: [string, Record<string, string>][] = [
  ['home', {}],
  ['activities', {}],
  ['ticket', { id: '4521-1' }],
  ['mission-team', { id: '4521-1' }],
  ['missions', {}],
  ['mission', { id: 'a1' }],
  ['mission', { id: 'a1', step: 'ticket' }],
  ['mission', { id: 'a1', tab: 'impact' }],
  ['mission', { id: 'a1', tab: 'plan' }],
  ['mission', { id: 'a1', tab: 'plan', compare: '1' }],
  ['mission', { id: 'a1', tab: 'evidence', case: 'CT-06' }],
  ['mission', { id: 'a1', tab: 'log' }],
  ['mission-guide', { id: 'a1' }],
  ['mission-question', { id: 'a1' }],
  ['mission-raise', { id: 'a1' }],
  ['mission-verdict', { id: 'a1' }],
  ['reports', {}],
  ['mission-report', { id: 'a1' }],
  ['mission-retest', { id: 'a2' }],
  ['mission-note', { id: 'a2' }],
  ['knowledge', {}],
  ['rule', { id: 'FIN-047' }],
]

function checkScreen(html: string, label: string) {
  assert.equal(html.match(/<h1[ >]/g)?.length, 1, label)
  assert.doesNotMatch(html, /<img/, label)
}

const childless = new Set(['input', 'br', 'img', 'hr'])

/** Opening tags still open at a position. External text is escaped, so it never has a tag. */
function openedAt(html: string, position: number) {
  const opened: string[] = []
  for (const [tag, end, name = ''] of html
    .slice(0, position)
    .matchAll(/<(\/?)([a-z][a-z0-9]*)[^>]*>/g)) {
    if (end) opened.pop()
    else if (!tag.endsWith('/>') && !childless.has(name)) opened.push(tag)
  }
  return opened
}

function checkField(html: string) {
  const field = html.indexOf('<textarea')
  assert.ok(field > 0, 'there is a field')
  const regions = openedAt(html, field).filter((tag) => tag.includes('data-part='))
  assert.deepEqual(regions, [], 'the field is inside a region')
}

/** The simulated executor, its suggestion and the warning must be in the same card. */
function checkLost(html: string) {
  const start = html.indexOf('<div class="v2-agent">')
  assert.ok(start >= 0, 'there is a card')
  const depth = openedAt(html, start).length
  const ends = [...html.matchAll(/<\/div>/g)].map((found) => found.index + found[0].length)
  const end = ends.find((position) => position > start && openedAt(html, position).length === depth)
  const card = html.slice(start, end)
  assert.match(card, /<strong>Executor simulado<\/strong>/)
  assert.match(card, /<small>Sugestão · Execução dos testes<\/small>/)
  assert.match(
    card,
    /<span class="badge tone-warn"><svg[^>]*>(?:(?!<\/svg>).)*<\/svg>Interrompida</,
  )
}

function checkOpened(html: string) {
  const tags = html.match(/<details[^>]*>/g) ?? []
  assert.ok(tags.length, 'something opens')
  const ids = tags.map((tag) => / id="([^"]+)"/.exec(tag)?.[1])
  assert.ok(!ids.includes(undefined), 'an open text without id closes on refresh')
  assert.equal(new Set(ids).size, ids.length, 'each id is used once')
}

test('every screen has one h1 and escapes external text, open or ended', () => {
  for (const desk of [deskOf(), full()])
    for (const [view, query] of addresses)
      checkScreen(render(view, desk, query), `${view} ${JSON.stringify(query)}`)
})

test('unknown items show an unavailable screen with a way back', () => {
  const views = addresses.filter(([, query]) => query['id'])
  for (const [view] of views) {
    const html = render(view, deskOf(), { id: 'nothing' })
    checkScreen(html, view)
    assert.match(html, /indisponível<\/h1>.*class="link"/, view)
  }
})

test('the ticket starts light by default with the expected attempt number', () => {
  const html = render('ticket', deskOf({ attempts: [ended()] }), { id: '4521-1' })
  assert.match(html, /value="light" checked/)
  assert.match(html, /name="expected" value="2"/)
  assert.match(html, /Simulação sem IA/)
  assert.doesNotMatch(html, /Sonnet|name="mode"|value="maximum"/)
  assert.doesNotMatch(html, /US\$|consome cota/, 'a simulation never announces a cost')
})

test('real agents are offered with their limit only when the operator enabled them', () => {
  const limitUsd = { light: 2, moderate: 4, high: 8, maximum: 12 }
  const desk = { ...deskOf({ attempts: [] }), realAgents: { limitUsd } }
  const ticket = render('ticket', desk, { id: '4521-1' })
  assert.match(ticket, /name="mode" value="agents" checked/)
  assert.match(ticket, /limite de US\$ 8,00/)
  const option = (value: string) =>
    new RegExp(`<label[^>]*><input[^>]*name="mode" value="${value}"[\\s\\S]*?</label>`).exec(
      ticket,
    )?.[0] ?? ''
  assert.match(option('agents'), /consome cota/)
  assert.match(option(''), /Simulação sem IA.*sem custo/)
  const team = render('mission-team', desk, { id: '4521-1', effort: 'moderate' })
  assert.match(team, /type="hidden" name="mode" value="agents"/)
  assert.match(team, /Investigar com esta equipe/, 'the simulation stays available')
  assert.equal(team.match(/value="moderate" checked/g)?.length, 2)
})

test('an open attempt replaces the start form on its ticket', () => {
  const html = render('ticket', deskOf(), { id: '4521-1' })
  assert.match(html, />Acompanhar investigação</)
  assert.doesNotMatch(html, /mission-start/)
})

test('real clients are disabled until the operator enables them', () => {
  const blocked = render('mission-team', deskOf(), { id: '4521-1' })
  assert.equal(blocked.match(/value="(claude|codex)" disabled/g)?.length, 6)
  assert.match(blocked, /AXIOM_AGENTS=1/)
  const allowed = render('mission-team', deskOf({ allowAssistant: true }), { id: '4521-1' })
  assert.doesNotMatch(allowed, /disabled/)
  assert.match(allowed, /o custo é desconhecido/)
})

test('the approval carries the digest of the preview shown', () => {
  const desk = deskOf({ attempts: [ended()], publications: [publicationOf()] })
  const html = render('mission-report', desk, { id: 'a1' })
  assert.equal(html.match(/name="digest" value="digest-of-preview"/g)?.length, 2)
  assert.equal(html.match(/name="lose" value="1"/g)?.length, 1)
  assert.match(html, />Aprovar e enviar na simulação</)
})

test('an uncertain sending only offers to check the destination', () => {
  const publications = [publicationOf({ state: 'uncertain' })]
  const html = render('mission-report', deskOf({ attempts: [ended()], publications }), { id: 'a1' })
  assert.match(html, />Conferir no destino</)
  assert.doesNotMatch(html, /mission-approve|mission-edit/)
})

test('a confirmed report first installs the fix and then offers the retest', () => {
  const publications = [publicationOf({ state: 'confirmed' })]
  const before = render('mission-report', deskOf({ attempts: [ended()], publications }), {
    id: 'a1',
  })
  assert.match(before, />Disponibilizar versão 4\.18\.3 no laboratório</)
  const desk = deskOf({ attempts: [ended()], publications, installed: '4.18.3' })
  const after = render('mission-report', desk, { id: 'a1' })
  assert.match(after, />Retestar correção</)
  assert.match(after, /name="expected" value="2"/)
})

test('the list separates what waits, what runs and what the person already read', () => {
  const groupsOf = (attempt: AttemptView) => {
    const html = render('missions', deskOf({ attempts: [attempt] }))
    return ['Esperam você', 'Em andamento', 'Concluídas', 'Canceladas'].filter((title) =>
      html.includes(title),
    )
  }
  assert.deepEqual(groupsOf(attemptOf({ questionOpen: false })), ['Em andamento'])
  assert.deepEqual(groupsOf(attemptOf()), ['Esperam você'], 'a question waits for the person')
  assert.deepEqual(groupsOf(ended()), ['Esperam você'])
  assert.deepEqual(groupsOf(ended({ readAt: stamp })), ['Concluídas'])
  assert.deepEqual(groupsOf(attemptOf({ status: 'cancelled', questionOpen: false })), [
    'Canceladas',
  ])
})

test('the list shows one conclusion after the end and none before it', () => {
  const titles = { passed: 'Critérios atendidos', failed: 'Defeito do produto' }
  const conclusions = { ...titles, unknown: 'Inconclusivo' }
  const shown = (attempt: AttemptView) => {
    const html = render('missions', deskOf({ attempts: [attempt] }))
    return Object.values(conclusions).filter((title) => html.includes(title))
  }
  for (const status of ['queued', 'running', 'recovering', 'paused', 'cancelled'] as const)
    for (const questionOpen of [true, false])
      assert.deepEqual(shown(attemptOf({ status, questionOpen })), [], status)
  for (const outcome of ['passed', 'failed', 'unknown'] as const)
    assert.deepEqual(shown(ended({ outcome })), [conclusions[outcome]], outcome)
})

test('the result offers the review once and then says that it was read', () => {
  const page = (changes: Partial<AttemptView>) =>
    render('mission', deskOf({ attempts: [ended(changes)] }), { id: 'a1' })
  assert.match(page({}), /value="mission-reviewed"/)
  assert.doesNotMatch(page({ readAt: stamp }), /value="mission-reviewed"/)
  assert.match(page({ readAt: stamp }), /Revisado/)
})

test('a failed retest says the correction was not verified', () => {
  assert.match(render('mission-retest', full(), { id: 'a2' }), /Correção não verificada/)
})

test('a failed retest asks for its own report on the first screen', () => {
  const publications = [
    publicationOf({ state: 'confirmed' }),
    publicationOf({ id: 'p2', attempt: 'a2' }),
  ]
  const desk = deskOf({ attempts: [retest, ended()], publications, installed: '4.18.3' })
  const html = render('home', desk)
  assert.match(html, /view=mission-report&amp;id=a2/)
  assert.doesNotMatch(html, />Retestar correção</)
})

test('a cancelled retest does not hide that the correction still needs one', () => {
  const cancelled = { ...retest, status: 'cancelled' as const, outcome: undefined }
  const publications = [publicationOf({ state: 'confirmed' })]
  const desk = deskOf({ attempts: [cancelled, ended()], publications, installed: '4.18.3' })
  assert.match(render('home', desk), />Retestar correção</)
})

test('a concluded light attempt accepts a reviewer until its report is sent', () => {
  const offer = (fake: Fake) => {
    const desk = deskOf({ attempts: [ended()], ...fake })
    const verdict = render('mission-verdict', desk, { id: 'a1' }).includes('view=mission-raise')
    const page = render('mission-raise', desk, { id: 'a1' }).includes('value="mission-raise"')
    assert.equal(verdict, page)
    return page
  }
  assert.equal(offer({ publications: [publicationOf()] }), true)
  assert.equal(offer({ publications: [publicationOf({ state: 'confirmed' })] }), false)
  assert.equal(offer({ installed: '4.18.3' }), false)
})

test('only queue screens and an active investigation refresh alone', () => {
  const live = (desk: MissionReads, view: string) =>
    missionLive(desk, view, new URLSearchParams({ id: 'a1' }))
  assert.equal(live(deskOf(), 'mission'), true)
  assert.equal(live(deskOf(), 'missions'), true)
  assert.equal(live(deskOf({ attempts: [ended()] }), 'mission'), false)
  assert.equal(live(deskOf({ attempts: [ended()] }), 'missions'), false)
  for (const view of ['ticket', 'mission-guide', 'mission-question', 'mission-raise'])
    assert.equal(live(deskOf(), view), false, view)
})

const page = (attempt = attemptOf()) =>
  render('mission', deskOf({ attempts: [attempt] }), { id: 'a1' })

test('the guidance field stays outside of every region that refreshes', () => {
  const run = page()
  checkField(run)
  const outer = `<div data-part="all">${run}</div>`
  assert.throws(() => checkField(outer), /inside a region/, 'an outer region is also refused')
  const other = `<section data-part="all">${run}</section>`
  assert.throws(() => checkField(other), /inside a region/, 'whatever its element is')
  assert.match(run, /tab=evidence&amp;case=CT-06/)
  const scenario = render('mission', deskOf(), { id: 'a1', tab: 'evidence', case: 'CT-06' })
  assert.match(scenario, /abcdef012345</)
})

test('a simulated agent is named as such and a lost suggestion stays visible', () => {
  const html = page()
  checkLost(html)
  assert.match(html, /Simulação sem IA\. As sugestões não mudam o resultado/)
  const [advice] = attemptOf().advice
  assert.ok(advice)
  const answered = page(attemptOf({ advice: [{ ...advice, state: 'received' }] }))
  assert.throws(() => checkLost(answered), 'an answered suggestion is not a lost one')
  const elsewhere = `${answered}<span class="badge tone-warn"><svg></svg>Interrompida</span>`
  assert.throws(() => checkLost(elsewhere), 'the word outside of the card proves nothing')
  assert.throws(() => checkLost(html.replaceAll('tone-warn', 'tone-idle')), 'the tone matters')
})

test('every text that opens in a live page has its own id, which keeps it open', () => {
  const role = { kind: 'executor', number: 1, client: 'claude' } as const
  const turn: AgentTurn = {
    id: 't1',
    role,
    phase: 'plan',
    task: 'plan',
    round: 1,
    state: 'rejected',
    text: hostile,
    remark: '',
    answer: undefined,
    failure: hostile,
    digest: '',
    model: 'm',
    session: 's',
    durationMs: 1,
    costUsd: undefined,
    started: stamp,
    ended: stamp,
  }
  const team = { ...teamOf('light', { executor: 'claude' }), mode: 'agents' as const }
  const real = page(attemptOf({ team, turns: [turn, { ...turn, id: 't2', round: 2 }] }))
  assert.equal(real.match(/>Resposta integral</g)?.length, 2)
  for (const html of [page(), real]) {
    checkOpened(html)
    assert.throws(() => checkOpened(html.replace(/<details id="[^"]*"/, '<details')))
    assert.throws(() => checkOpened(html + html), 'a repeated id opens the wrong text')
  }
})
