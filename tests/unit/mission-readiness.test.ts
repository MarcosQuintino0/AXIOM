import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  checkReadiness,
  type Combination,
  type ReadinessPlan,
} from '../../scripts/observatory/missions/readiness.js'
import {
  admit,
  beginAction,
  guardedProbe,
  normalizeFailure,
  readGuard,
  type ReadinessContext,
  reconcileAction,
  recordFailure,
} from '../../scripts/observatory/missions/readiness-checkpoint.js'

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const contextA: ReadinessContext = { client: 'cli-a', version: '1', mode: 'iso', environment: 'l' }
const contextB: ReadinessContext = { ...contextA, client: 'cli-b' }

function workspace(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'qa-readiness-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** Build a synthetic installed package and return its operator pins. */
function profile(dir: string, target = '../../docs/guia.md#uso'): Combination['profile'] {
  const files: Record<string, string> = {
    'skills/qa-demo/SKILL.md': `# Demo\n\nVeja [guia](${target}) e [site](https://x.test).\n`,
    'docs/guia.md': '# Guia\n',
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const manifest = {
    profile: 'uso',
    skills: ['qa-demo'],
    source: { revision: null, digest: 'digest-1', files: 2 },
    files: Object.entries(files).map(([path, text]) => ({
      path,
      sha256: sha(text),
      bytes: Buffer.byteLength(text),
    })),
  }
  const raw = JSON.stringify(manifest)
  writeFileSync(join(dir, 'perfil.json'), raw)
  return { dir, skill: 'qa-demo', manifestSha256: sha(raw), sourceDigest: 'digest-1' }
}

interface Harness {
  plan: ReadinessPlan
  calls: string[]
  root: string
}

function harness(t: TestContext, answer: 'read' | 'ignore' = 'read'): Harness {
  const root = workspace(t)
  const exe = join(root, 'client.bin')
  writeFileSync(exe, 'not executed')
  const synthetic = join(root, 'sintetico.txt')
  writeFileSync(synthetic, 'pedido 1')
  const dependency = join(root, 'dependencia.json')
  writeFileSync(dependency, '{}')
  mkdirSync(join(root, 'qa'))
  const calls: string[] = []
  const combination = (context: ReadinessContext, name: string): Combination => ({
    context,
    executable: exe,
    dependencies: [dependency],
    profile: profile(join(root, name)),
    probeCost: 1,
  })
  const plan: ReadinessPlan = {
    combinations: [combination(contextA, 'pkg-a'), combination(contextB, 'pkg-b')],
    syntheticFile: { path: synthetic, sha256: sha('pedido 1') },
    qaArea: join(root, 'qa'),
    guardRoot: join(root, 'guard'),
    balance: () => Promise.resolve(5),
    reserve: async () => true,
    verify: async () => true,
    lab: () => Promise.resolve(true),
    probe: (combo, challenge) => {
      assert.deepEqual(Object.keys(challenge), ['receipt'])
      calls.push(combo.context.client)
      const text = readFileSync(challenge.receipt, 'utf8')
      return Promise.resolve({
        querySucceeded: true,
        transcript: answer === 'read' ? `li: ${text}` : 'sem acesso',
      })
    },
  }
  return { plan, calls, root }
}

test('healthy environment is ready only after the client reads the hidden marker', async (t) => {
  const { plan, calls } = harness(t)
  const results = await checkReadiness(plan)
  assert.deepEqual(
    results.map((r) => r.status),
    ['ready-native', 'ready-native'],
  )
  assert.deepEqual(calls, ['cli-a', 'cli-b'])
  assert.deepEqual(readdirSync(plan.qaArea ?? ''), [], 'receipts are removed')
})

test('shared deterministic failures block every combination before any model call', async (t) => {
  const { plan, calls } = harness(t)
  rmSync(plan.syntheticFile.path)
  const missing = await checkReadiness(plan)
  assert.ok(missing.every((r) => r.status === 'blocked'))
  const unhealthy = await checkReadiness({ ...plan, lab: () => Promise.reject(new Error('down')) })
  assert.ok(unhealthy.every((r) => r.status === 'blocked'))
  assert.deepEqual(calls, [])
  assert.equal(readGuard(plan.guardRoot, contextA).failure, null, 'shared faults stay unrecorded')
})

test('an unavailable executor blocks only the affected combination', async (t) => {
  const { plan, calls, root } = harness(t)
  const [a, b] = plan.combinations
  assert.ok(a && b)
  const broken = { ...plan, combinations: [a, { ...b, executable: join(root, 'absent.bin') }] }
  const results = await checkReadiness(broken)
  assert.deepEqual(
    results.map((r) => r.status),
    ['ready-native', 'blocked'],
  )
  assert.deepEqual(calls, ['cli-a'])
  assert.equal(readGuard(plan.guardRoot, contextB).failure?.category, 'executor-unavailable')
  assert.equal((await admit({ root: plan.guardRoot }, contextB)).status, 'cancelled')
})

test('a broken package is rejected by hash, pins, link and installed skill', async (t) => {
  const { plan, calls } = harness(t)
  const [a] = plan.combinations
  assert.ok(a)
  const one = (combination: Combination) => ({ ...plan, combinations: [combination] })
  const linked = profile(join(a.profile.dir, '..', 'pkg-link'), '../../docs/nada.md')
  const variants: [string, Combination][] = [
    ['link', { ...a, profile: linked }],
    ['pinned', { ...a, profile: { ...a.profile, sourceDigest: 'digest-2' } }],
    ['manifest', { ...a, profile: { ...a.profile, manifestSha256: sha('x') } }],
    ['skill', { ...a, profile: { ...a.profile, skill: 'qa-outra' } }],
    ['folder', { ...a, profile: { ...a.profile, dir: join(a.profile.dir, 'nada') } }],
  ]
  for (const [label, combination] of variants) {
    const [result] = await checkReadiness(one(combination))
    assert.equal(result?.status, 'blocked', label)
    assert.match(result?.reason ?? '', /package/u, label)
  }
  writeFileSync(join(a.profile.dir, 'docs/guia.md'), '# alterado\n')
  const [hash] = await checkReadiness(one(a))
  assert.match(hash?.reason ?? '', /hash mismatch/u)
  assert.equal(readGuard(plan.guardRoot, contextA).failure?.category, 'package-broken')
  assert.deepEqual(calls, [])
})

test('insufficient budget blocks only the combination it cannot cover', async (t) => {
  const { plan, calls } = harness(t)
  const results = await checkReadiness({ ...plan, balance: () => Promise.resolve(1) })
  assert.deepEqual(
    results.map((r) => r.status),
    ['ready-native', 'blocked'],
  )
  assert.equal(results[1]?.reason, 'budget insufficient for the probe')
  assert.deepEqual(calls, ['cli-a'])
  const none = await checkReadiness({ ...plan, balance: () => Promise.reject(new Error('x')) })
  assert.ok(none.every((r) => r.status === 'blocked'))
})

test('an unproven read is never retried until new recovery evidence arrives', async (t) => {
  const { plan, calls } = harness(t, 'ignore')
  const single = { ...plan, combinations: plan.combinations.slice(0, 1) }
  assert.equal((await checkReadiness(single))[0]?.status, 'blocked')
  assert.equal((await checkReadiness(single))[0]?.status, 'cancelled')
  assert.equal(readGuard(plan.guardRoot, contextA).failure?.category, 'unproven-read')
  const fixed = {
    ...harness(t).plan,
    guardRoot: plan.guardRoot,
    recovery: () => 'cliente-corrigido',
  }
  const recovered = await checkReadiness({ ...fixed, combinations: fixed.combinations.slice(0, 1) })
  assert.equal(recovered[0]?.status, 'ready-native')
  assert.equal(calls.length, 1)
  assert.equal(readGuard(plan.guardRoot, contextA).attempts, 2)
})

test('a stable block cancels queued tasks of the same context only, across restarts', async (t) => {
  const root = workspace(t)
  const options = { root }
  assert.equal((await admit(options, contextA)).status, 'admitted')
  const failure = await guardedProbe(options, contextA, {
    stage: 'task:open',
    evidence: null,
    balance: 1,
    cost: 1,
    reserve: async () => true,
    run: () => Promise.reject(new Error('401 unauthorized')),
  })
  assert.equal(failure.status, 'failed')
  assert.equal((await admit(options, contextA)).status, 'cancelled')
  assert.equal((await admit({ root }, contextA)).status, 'cancelled', 'restart keeps the block')
  assert.equal((await admit(options, contextB)).status, 'admitted')
  assert.equal(readGuard(root, contextA).attempts, 2)
  const healed = await guardedProbe(options, contextA, {
    stage: 'probe:native-read',
    evidence: 'credencial-renovada',
    balance: 1,
    cost: 1,
    reserve: async () => true,
    run: () => Promise.resolve(),
  })
  assert.equal(healed.status, 'passed')
  assert.equal((await admit(options, contextA)).status, 'admitted')
})

test('a transient failure earns one short retry with evidence and balance', async (t) => {
  const options = { root: workspace(t) }
  let runs = 0
  const probe = (evidence: string | null, balance: number) =>
    guardedProbe(options, contextA, {
      stage: 'probe:native-read',
      evidence,
      balance,
      cost: 1,
      reserve: async () => true,
      run: () => {
        runs += 1
        return Promise.reject(new Error('request timed out'))
      },
    })
  assert.equal((await probe(null, 1)).status, 'failed')
  assert.equal(readGuard(options.root, contextA).failure?.kind, 'transient')
  assert.equal((await probe(null, 1)).status, 'cancelled')
  assert.equal((await probe('lab-ok', 0)).status, 'cancelled')
  const retry = await probe('lab-ok', 1)
  assert.ok(retry.status === 'failed' && retry.failure.category === 'repeated-transient')
  assert.equal((await probe('lab-ok', 1)).status, 'cancelled', 'spent evidence is refused')
  assert.equal(runs, 2)
  assert.equal(readGuard(options.root, contextA).attempts, 2)
})

test('concurrent tasks cannot run the same probe at once', async (t) => {
  const options = { root: workspace(t) }
  let release = () => {}
  const gate = new Promise<void>((done) => (release = done))
  const first = guardedProbe(options, contextA, {
    stage: 'probe:native-read',
    evidence: null,
    balance: 1,
    cost: 1,
    reserve: async () => true,
    run: () => gate,
  })
  await new Promise((done) => setImmediate(done))
  assert.equal((await admit(options, contextA)).status, 'busy')
  assert.equal((await admit(options, contextB)).status, 'admitted')
  release()
  assert.equal((await first).status, 'passed')
  assert.equal((await admit(options, contextA)).status, 'admitted')
})

test('a crash during a probe is recovered as a persisted failure', async (t) => {
  const root = workspace(t)
  readGuard(root, contextA)
  const [key] = readdirSync(root)
  assert.ok(key)
  const dir = join(root, key)
  const inFlight = { stage: 'probe:x', at: 't0' }
  const state = { ...readGuard(root, contextA), attempts: 1, inFlight }
  writeFileSync(join(dir, 'state.json'), JSON.stringify(state))
  mkdirSync(join(dir, 'lock'))
  writeFileSync(join(dir, 'lock', 'owner.json'), JSON.stringify({ pid: 0, at: Date.now() }))
  assert.equal((await admit({ root }, contextA)).status, 'busy', 'a fresh lock is respected')
  writeFileSync(join(dir, 'lock', 'owner.json'), JSON.stringify({ pid: 0, at: 0 }))
  assert.equal((await admit({ root }, contextA)).status, 'busy')
  rmSync(join(dir, 'lock'), { recursive: true })
  assert.equal((await admit({ root }, contextA)).status, 'cancelled')
  const healed = readGuard(root, contextA)
  assert.equal(healed.failure?.stage, 'probe:x')
  assert.equal(healed.failure?.category, 'interrupted')
  assert.equal(healed.inFlight, null)
  assert.equal(healed.attempts, 1)
})

test('corrupt checkpoints and incomplete contexts are refused', async (t) => {
  const root = workspace(t)
  readGuard(root, contextA)
  const [key] = readdirSync(root)
  writeFileSync(join(root, key ?? '', 'state.json'), '{"attempts":"x"}')
  await assert.rejects(admit({ root }, contextA), /Corrupt/u)
  assert.throws(() => readGuard(root, { ...contextA, mode: ' ' }), /context/u)
})

test('an effect identity is never reused before or after reconciliation', async (t) => {
  const options = { root: workspace(t) }
  assert.equal((await beginAction(options, contextA, 'criar-pedido')).status, 'started')
  assert.equal((await beginAction(options, contextA, 'criar-pedido')).status, 'refused')
  assert.equal(await reconcileAction(options, contextA, 'outra', 'r1'), false)
  assert.equal(await reconcileAction(options, contextA, 'criar-pedido', ' '), false)
  assert.equal(await reconcileAction(options, contextA, 'criar-pedido', 'recibo-1'), true)
  assert.equal(
    (await beginAction({ root: options.root }, contextA, 'criar-pedido')).status,
    'refused',
  )
  assert.equal(readGuard(options.root, contextA).attempts, 1)
  assert.equal((await beginAction(options, contextA, 'pedido-novo')).status, 'started')
  assert.equal((await beginAction(options, contextA, 'criar-pedido')).status, 'refused')
})

test('failure messages map to stable categories and kinds', () => {
  const cases: [string, string, string][] = [
    ['spawn client ENOENT', 'executor-unavailable', 'deterministic'],
    ['HTTP 429 rate limit', 'transient', 'transient'],
    ['ENOENT: no such file sintetico.txt', 'missing-file', 'deterministic'],
    ['package hash mismatch', 'package-broken', 'deterministic'],
    ['label author', 'unknown', 'deterministic'],
    ['algo estranho', 'unknown', 'deterministic'],
  ]
  for (const [raw, category, kind] of cases)
    assert.deepEqual(normalizeFailure(raw), { category, kind }, raw)
})
test('a second transient failure exhausts automatic retries even with fresh evidence', async (t) => {
  const options = { root: workspace(t) }
  const send = (evidence: string | null) =>
    guardedProbe(options, contextA, {
      stage: 'read',
      evidence,
      cost: 1,
      balance: 3,
      reserve: async () => true,
      run: () => Promise.reject(new Error('timeout')),
    })
  assert.equal((await send(null)).status, 'failed')
  assert.equal((await send('heartbeat 1')).status, 'failed')
  await recordFailure(options, contextA, 'task:late', 'missing file')
  assert.equal((await send('heartbeat 2')).status, 'cancelled')
  assert.equal((await beginAction(options, contextA, 'order')).status, 'refused')
})

test('a missing failure field cannot silently unblock a checkpoint', async (t) => {
  const root = workspace(t)
  readGuard(root, contextA)
  const path = join(root, readdirSync(root)[0] ?? '', 'state.json')
  writeFileSync(path, '{"attempts":1,"actions":{}}')
  await assert.rejects(admit({ root }, contextA), /Corrupt/u)
})

test('invalid prices and infinite balance never authorize a probe', async (t) => {
  const { plan, calls } = harness(t)
  const first = plan.combinations[0]
  assert.ok(first)
  for (const cost of [-1, Infinity, NaN, 1]) {
    const reports = await checkReadiness({
      ...plan,
      combinations: [{ ...first, probeCost: cost }],
      balance: async () => Infinity,
    })
    assert.equal(reports[0]?.status, 'blocked')
  }
  assert.equal(calls.length, 0)
})

test('a failed native probe survives an intervening local file error', async (t) => {
  const { plan, calls } = harness(t, 'ignore')
  const first = plan.combinations[0]
  assert.ok(first)
  const one = { ...plan, combinations: [first] }
  await checkReadiness(one)
  await checkReadiness({
    ...one,
    syntheticFile: { ...one.syntheticFile, path: join(plan.guardRoot, 'missing') },
  })
  const last = await checkReadiness(one)
  assert.equal(last[0]?.status, 'cancelled')
  assert.equal(calls.length, 1)
})

test('a marker alone cannot substitute for a working client query', async (t) => {
  const { plan } = harness(t)
  const reports = await checkReadiness({
    ...plan,
    probe: async (_, challenge) => ({
      transcript: readFileSync(challenge.receipt, 'utf8'),
      querySucceeded: false,
    }),
  })
  assert.deepEqual(
    reports.map((r) => r.status),
    ['blocked', 'blocked'],
  )
})

test('alternating old recovery receipts never earns another probe', async (t) => {
  const options = { root: workspace(t) }
  const send = (evidence: string | null) =>
    guardedProbe(options, contextA, {
      stage: 'read',
      cost: 1,
      balance: 1,
      evidence,
      reserve: async () => true,
      run: async () => {
        throw Error('executor unavailable')
      },
    })
  for (const evidence of [null, 'a', 'b']) assert.equal((await send(evidence)).status, 'failed')
  assert.equal((await send(' a ')).status, 'cancelled')
})

test('a shared debit cannot fund concurrent clients twice', async (t) => {
  const { plan, calls } = harness(t)
  let balance = 1
  const reserve = async () => balance-- > 0
  const statuses = await Promise.all(
    plan.combinations.map((c) => checkReadiness({ ...plan, combinations: [c], reserve })),
  )
  assert.deepEqual(
    statuses
      .flat()
      .map((r) => r.status)
      .sort(),
    ['cancelled', 'ready-native'],
  )
  assert.equal(calls.length, 1)
  const failure = await checkReadiness({
    ...plan,
    reserve: async () => {
      throw Error('unavailable')
    },
  })
  assert.ok(failure.every((r) => r.status === 'cancelled'))
  assert.equal(calls.length, 1)
})

test('a matching declaration without independent client events is blocked', async (t) => {
  const { plan } = harness(t)
  const reports = await checkReadiness({ ...plan, verify: async () => false })
  assert.ok(reports.every((r) => r.status === 'blocked'))
})

test('a replaced lock is not removed by its previous owner', async (t) => {
  const root = workspace(t)
  readGuard(root, contextA)
  const dir = join(root, readdirSync(root)[0] ?? '', 'lock')
  await assert.rejects(
    guardedProbe({ root }, contextA, {
      stage: 'read',
      cost: 1,
      balance: 1,
      evidence: null,
      reserve: async () => true,
      run: async () => {
        writeFileSync(join(dir, 'owner.json'), 'different')
      },
    }),
    /owner/u,
  )
  assert.equal(readFileSync(join(dir, 'owner.json'), 'utf8'), 'different')
})

test('recovery of one environment cannot reopen a different client', async (t) => {
  const { plan } = harness(t, 'ignore')
  await checkReadiness(plan)
  const { plan: fixed, calls } = harness(t)
  const reports = await checkReadiness({
    ...fixed,
    guardRoot: plan.guardRoot,
    recovery: (context) => (context.client === contextA.client ? 'evidence-a' : null),
  })
  assert.deepEqual(
    reports.map((r) => r.status),
    ['ready-native', 'cancelled'],
  )
  assert.deepEqual(calls, ['cli-a'])
})

test('an unreadable checkpoint does not block an unrelated healthy environment', async (t) => {
  const { plan, calls } = harness(t)
  const root = plan.guardRoot
  readGuard(root, contextA)
  writeFileSync(join(root, readdirSync(root)[0] ?? '', 'state.json'), '{}')
  const result = await checkReadiness({ ...plan, balance: async () => 1 })
  assert.deepEqual(
    result.map((r) => r.status),
    ['blocked', 'ready-native'],
  )
  assert.deepEqual(calls, ['cli-b'])
})

test('invalid inputs preserve a readable checkpoint without reserving a probe', async (t) => {
  const options = { root: workspace(t) }
  const long = 'x'.repeat(1001)
  await beginAction(options, contextA, 'a')
  assert.equal(await reconcileAction(options, contextA, 'a', long), false)
  assert.equal(readGuard(options.root, contextA).actions['a']?.status, 'pending')
  assert.equal(await reconcileAction(options, contextA, 'a', long.slice(1)), true)
  let reservations = 0
  for (const stage of [' ', long]) {
    await assert.rejects(
      guardedProbe(options, contextA, {
        stage,
        balance: 1,
        cost: 1,
        evidence: null,
        reserve: async () => {
          reservations++
          return true
        },
        run: () => Promise.reject(new Error('unexpected probe')),
      }),
      /stage/u,
    )
  }
  assert.equal(reservations, 0)
  await assert.rejects(admit(options, { ...contextA, version: long }), /checkpoint/u)
  await assert.rejects(recordFailure(options, contextA, '', 'fail'), /checkpoint/u)
  assert.equal((await admit(options, contextA)).status, 'admitted')
})
