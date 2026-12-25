import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { resolveProduct } from '../../src/cli/product/profile.js'
import { resumeQuery } from '../../src/cli/product/query.js'
import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { readCollection } from '../../src/context/knowledge/onboarding.js'
import { loadMission } from '../../src/core/session/mission.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { readSession } from '../../src/modules/product/session.js'
import { present, record } from '../support/fixtures.js'
import { operationalLab, rule } from '../support/operational-fixtures.js'

const generic = 'retome a investigação'
const title = 'Exclusão de registro'
const prompt = 'Excluir somente o registro alvo'
const enriched = [generic, title, prompt].join(' ')
const flags = ['QA_KNOWLEDGE_RESUME', 'QA_KNOWLEDGE_USAGE', 'QA_KNOWLEDGE_PILOT']

type Lab = ReturnType<typeof operationalLab>

interface Reply {
  status: string
  session: {
    phase: string
    budget: { remaining: { seconds: number } | null }
    pending: { kind: string; next: string }[]
  }
  workflow: { skill: string }[]
  executionRequested: boolean
  executionStarted: boolean
  knowledge: { status: string; results?: { hits: { id: string }[] }[] }
  knowledgeUsage?: { resume?: { request: string; subject: string }; outcome: string }
}

const missionFile = ({ root }: Lab) => join(root, 'mission.json')
const stateFile = ({ root }: Lab) => join(root, '.qa', 'state.json')

function editMission(lab: Lab, changes: object) {
  const mission = record(JSON.parse(readFileSync(missionFile(lab), 'utf8')))
  writeFileSync(missionFile(lab), JSON.stringify({ ...mission, ...changes }))
}

/** Store an unfinished session bound to the current mission file. */
function interrupt(lab: Lab, overrides: object = {}) {
  const { hash } = loadMission(missionFile(lab))
  mkdirSync(join(lab.root, '.qa'), { recursive: true })
  const state = {
    schema: 1,
    id: 'interrupted-1',
    missionHash: hash,
    opened: new Date().toISOString(),
    runs: [{ id: 'run-1', status: 'passed', steps: 2 }],
    events: [{ command: 'run', status: 'ok' }],
    hypotheses: [{ id: 'h1', statement: 'Zebra quartz', at: new Date().toISOString() }],
    contextCalls: 0,
    ...overrides,
  }
  writeFileSync(stateFile(lab), JSON.stringify(state))
}

/** One rule about the mission subject and one record that only unrelated text can match. */
function resumeLab(t: TestContext) {
  const saved = flags.map((name) => [name, process.env[name]] as const)
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
  for (const name of flags) delete process.env[name]
  const lab = operationalLab(t)
  const { claim: _claim, ...plain } = rule('unrelated', '')
  ingestKnowledge(lab.home, lab.scope, {
    items: [rule('rule-30', '30 dias'), { ...plain, line: 2, text: 'Zebra quartz' }],
  })
  const { organization, product, version } = lab.scope
  const sources = ['rules', 'coverage'].map((id) => ({ kind: 'stored', id }))
  const entry = { organization, product, version, name: 'Synthetic records', sources }
  writeFileSync(join(lab.home, 'catalog.json'), JSON.stringify({ products: [entry] }))
  editMission(lab, { ticket: { title, description: 'Zebra quartz' } })
  return lab
}

/** Run the product command in this process with exactly the given variables. */
function ask({ root }: Lab, request: string, env: { resume?: string; usage?: string } = {}) {
  process.env.QA_KNOWLEDGE_RESUME = env.resume ?? ''
  process.env.QA_KNOWLEDGE_USAGE = env.usage ?? ''
  return main<Reply>(root, ['product', request])
}

const on = { resume: '1' }
const measured = { resume: '1', usage: '1' }

/** Drop the only field that changes with the clock between two calls. */
function stable(reply: Reply): unknown {
  const copy: Reply = JSON.parse(JSON.stringify(reply))
  if (copy.session.budget.remaining) copy.session.budget.remaining.seconds = 0
  return copy
}

/** Search the collection directly, independently of the product entry. */
function search({ home, scope }: Lab, text: string) {
  const view = readCollection(home, scope, 'catalog.json')
  return { status: 'consulted', results: [taskContext(view, 'investigate', { text })] }
}

/** The pilot must change nothing in the reply, and the usage summary must say why. */
async function assertUnchanged(lab: Lab, request: string, resume: object) {
  const plain = await ask(lab, request)
  assert.deepEqual(stable(await ask(lab, request, on)), stable(plain))
  const { knowledgeUsage, ...rest } = await ask(lab, request, measured)
  assert.deepEqual(stable(rest), stable(plain))
  assert.deepEqual(present(knowledgeUsage).resume, resume)
  return plain
}

const blocked = { request: 'generic', subject: 'blocked' }

test('only the exact value 1 adds the mission subject to a generic resume', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const plain = await ask(lab, generic)
  assert.deepEqual(plain.knowledge, search(lab, generic))
  for (const resume of ['0', 'true', '1 '])
    assert.deepEqual(stable(await ask(lab, generic, { resume })), stable(plain))
  const resumed = await ask(lab, generic, on)
  assert.deepEqual(resumed.knowledge, search(lab, enriched))
  assert.notDeepEqual(resumed.knowledge, plain.knowledge)
  const ids = present(resumed.knowledge.results).flatMap(({ hits }) => hits.map(({ id }) => id))
  assert.ok(ids.includes('rule-30'))
  assert.ok(!ids.includes('unrelated'), 'The ticket description and hypotheses stay out')
  const { knowledge: _resumed, ...after } = record(stable(resumed))
  const { knowledge: _plain, ...before } = record(stable(plain))
  assert.deepEqual(after, before)
  assert.deepEqual([resumed.executionRequested, resumed.executionStarted], [false, false])
})

test('each accepted wording searches with its own text plus the subject', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  for (const request of ['Retomar a investigacao.', 'continue a investigação!']) {
    const { knowledge } = await ask(lab, request, on)
    assert.deepEqual(knowledge, search(lab, [request, title, prompt].join(' ')))
  }
})

test('a specific request always wins and is never mixed with the mission', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const specific = { request: 'specific', subject: 'not-requested' }
  for (const request of [
    'retome a investigação de zebra quartz',
    'retome a missão',
    'retome a investigação e compare as versões',
  ]) {
    const plain = await assertUnchanged(lab, request, specific)
    assert.deepEqual(plain.knowledge, search(lab, request))
  }
})

test('without a session the request still asks for clarification', async (t) => {
  const lab = resumeLab(t)
  const expected = { status: 'clarify', reason: 'no-session' }
  for (const env of [{}, on, measured]) assert.deepEqual(await ask(lab, generic, env), expected)
  writeFileSync(join(lab.home, 'catalog.json'), '{')
  assert.deepEqual(await ask(lab, generic, measured), expected)
  assert.equal(existsSync(join(lab.root, '.qa')), false)
})

test('a mission edited after the evidence never supplies the subject', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  editMission(lab, { prompt: 'Zebra quartz' })
  const { session, workflow, knowledge } = await assertUnchanged(lab, generic, blocked)
  assert.deepEqual(session.pending, [{ kind: 'mission-changed', next: 'new-folder' }])
  assert.deepEqual(workflow, [])
  assert.deepEqual(knowledge, search(lab, generic))
})

test('a mission swapped between authorization and session reading is blocked', (t) => {
  const lab = resumeLab(t)
  const product = present(resolveProduct(lab.root))
  editMission(lab, { prompt: 'Zebra quartz' })
  interrupt(lab)
  process.env.QA_KNOWLEDGE_RESUME = '1'
  assert.throws(() => readSession(product), /Mission changed during resume/)
  const current = present(resolveProduct(lab.root))
  const { text, resume } = resumeQuery(current, readSession(current), generic)
  assert.equal(text, [generic, title, 'Zebra quartz'].join(' '))
  assert.deepEqual(resume, { request: 'generic', subject: 'used' })
})

test('closed, exhausted and invalid sessions keep the original lookup and pending items', async (t) => {
  const lab = resumeLab(t)
  const cases = [
    [{ closed: new Date().toISOString(), reportHash: 'a'.repeat(64) }, 'closed', 'none'],
    [{ opened: '2020-01-01T00:00:00.000Z' }, 'interrupted', 'close'],
    [{ opened: 'not-a-date' }, 'prepared', 'new-folder'],
    [{ runs: 'damaged' }, 'prepared', 'new-folder'],
  ] as const
  for (const [state, phase, next] of cases) {
    interrupt(lab, state)
    const { session, workflow, knowledge } = await assertUnchanged(lab, generic, blocked)
    assert.deepEqual([session.phase, session.pending[0]?.next], [phase, next])
    assert.deepEqual(workflow, [])
    assert.deepEqual(knowledge, search(lab, generic))
  }
})

test('a locked session is left to its owner and keeps the lock', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const lock = join(lab.root, '.qa', 'lock')
  writeFileSync(lock, 'held')
  const { session } = await assertUnchanged(lab, generic, blocked)
  assert.deepEqual(session.pending, [{ kind: 'session-active', next: 'wait' }])
  assert.equal(readFileSync(lock, 'utf8'), 'held')
})

test('revoked authorization, a blind scope or another version stops before any lookup', async (t) => {
  const lab = resumeLab(t)
  const mission = readFileSync(missionFile(lab))
  for (const [change, message] of [
    [{ authorized: false }, /Only authorized/],
    [{ blind: true }, /Blind/],
    [{ version: '3' }, /version mismatch/],
  ] as const) {
    editMission(lab, change)
    interrupt(lab)
    await assert.rejects(ask(lab, generic, measured), message)
    writeFileSync(missionFile(lab), mission)
  }
  interrupt(lab)
  writeFileSync(join(lab.home, 'scope.json'), JSON.stringify({ ...lab.scope, blind: true }))
  await assert.rejects(ask(lab, generic, measured), /Blind/)
})

test('the enriched query sees only sources that are still granted', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const file = join(lab.home, 'scope.json')
  const leaked = async () => {
    const { knowledge, knowledgeUsage } = await ask(lab, generic, measured)
    assert.equal(present(knowledgeUsage).resume?.subject, 'used')
    assert.equal(knowledge.status, 'consulted')
    const visible = present(knowledge.results).some(({ hits }) =>
      hits.some(({ id }) => id === 'rule-30'),
    )
    assert.equal(JSON.stringify(knowledge).includes('Excluir remove'), visible)
    return visible
  }
  assert.equal(await leaked(), true)
  writeFileSync(file, JSON.stringify({ ...lab.scope, sources: ['coverage'] }))
  assert.equal(await leaked(), false)
  writeFileSync(file, JSON.stringify(lab.scope))
  ingestKnowledge(lab.home, lab.scope, { items: [], revoked: ['rules'] })
  assert.equal(await leaked(), false)
})

test('an absent or damaged catalog keeps the session recoverable', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const catalog = join(lab.home, 'catalog.json')
  const used = { request: 'generic', subject: 'used' }
  rmSync(catalog)
  const missing = await assertUnchanged(lab, generic, used)
  assert.deepEqual(missing.knowledge, { status: 'not-configured' })
  writeFileSync(catalog, '{')
  const damaged = await assertUnchanged(lab, generic, used)
  assert.deepEqual(damaged.knowledge, { status: 'unavailable' })
  const unavailable = { kind: 'knowledge-unavailable', next: 'none' }
  assert.deepEqual(damaged.session.pending, [
    { kind: 'continue-session', next: 'continue' },
    unavailable,
  ])
  assert.equal(damaged.workflow.length, 1)
  interrupt(lab, { runs: [], hypotheses: [] })
  const unstarted = await assertUnchanged(lab, generic, blocked)
  assert.deepEqual(unstarted.session.pending, [unavailable])
})

test('an invalid mission budget or a blank prompt blocks the subject', async (t) => {
  const lab = resumeLab(t)
  for (const change of [{ budget: { maxRuns: -1 } }, { budget: {}, prompt: ' ' }]) {
    editMission(lab, change)
    interrupt(lab)
    const { session, workflow } = await assertUnchanged(lab, generic, blocked)
    assert.equal(session.phase, 'interrupted')
    assert.deepEqual(session.pending, [{ kind: 'session-unreadable', next: 'new-folder' }])
    assert.deepEqual(workflow, [])
  }
})

test('a request filling the entire query budget cannot claim to have used the subject', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  await assertUnchanged(lab, generic.padEnd(2000, '.'), blocked)
})

test('a long subject is cut at the query limit', async (t) => {
  const lab = resumeLab(t)
  const long = 'Excluir somente o registro alvo. '.repeat(100)
  editMission(lab, { prompt: long })
  interrupt(lab)
  const cut = [generic, title, long].join(' ').slice(0, 2000)
  assert.deepEqual((await ask(lab, generic, on)).knowledge, search(lab, cut))
})

test('usage adds only fixed labels, and only while both variables are on', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const usageOnly = present((await ask(lab, generic, { usage: '1' })).knowledgeUsage)
  assert.equal('resume' in usageOnly, false)
  assert.equal('knowledgeUsage' in (await ask(lab, generic, on)), false)
  const usage = present((await ask(lab, generic, measured)).knowledgeUsage)
  assert.deepEqual(usage.resume, { request: 'generic', subject: 'used' })
  assert.deepEqual(
    Object.keys(usage).filter((key) => key !== 'resume'),
    Object.keys(usageOnly),
  )
  const stored = JSON.stringify(usage)
  const { organization, product } = lab.scope
  const secrets = [organization, product, 'rule-30', 'interrupted-1', 'Exclu', 'retome', 'Zebra']
  for (const secret of [...secrets, JSON.stringify(lab.root).slice(1, -1)])
    assert.ok(!stored.includes(secret), secret)
  const prepared = present((await ask(lab, 'procure bugs', measured)).knowledgeUsage)
  assert.equal('resume' in prepared, false)
})

test('an enriched resume writes nothing and reuses the same reservation', async (t) => {
  const lab = resumeLab(t)
  interrupt(lab)
  const list = () => readdirSync(lab.base, { recursive: true, encoding: 'utf8' }).sort()
  const bytes = () => [missionFile(lab), stateFile(lab)].map((file) => readFileSync(file, 'utf8'))
  const before = { files: list(), bytes: bytes() }
  const first = await ask(lab, generic, on)
  assert.deepEqual(stable(await ask(lab, generic, on)), stable(first))
  assert.deepEqual({ files: list(), bytes: bytes() }, before)
})
