import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { answerText } from '../../src/modules/axiom/investigate/answer.js'
import type { Ran } from '../../src/modules/axiom/investigate/bench.js'
import { functionName, readDiff } from '../../src/modules/axiom/investigate/changes.js'
import { differences, noiseOf } from '../../src/modules/axiom/investigate/compare.js'
import type { Check, Step } from '../../src/modules/axiom/investigate/kit.js'
import { type Opinion, readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
import { openable } from '../../src/modules/axiom/investigate/processes.js'
import { fill } from '../../src/modules/axiom/investigate/recipe.js'
import { verdictName } from '../../src/modules/axiom/investigate/report.js'
import { stepGroups } from '../../src/modules/axiom/investigate/report-text.js'
import {
  type Case,
  originOf,
  review,
  type TestResult,
} from '../../src/modules/axiom/investigate/review.js'
import { missingRules, paragraphs } from '../../src/modules/axiom/investigate/rules.js'
import { SavedTests } from '../../src/modules/axiom/investigate/saved.js'

const step = (n: number, body: unknown, status = 200, label = 'GET /itens'): Step => ({
  n,
  kind: 'pedido',
  label,
  who: 'ana',
  status,
  body,
})
const check = (name: string, passed: boolean, after = 1): Check => ({
  name,
  got: passed ? 1 : 0,
  wanted: 1,
  passed,
  rule: '',
  after,
})
const ran = (steps: Step[], checks: Check[] = [], error = ''): Ran => ({
  steps,
  checks,
  error,
  videos: [],
  born: Date.parse('2027-01-01T10:00:00Z'),
  seeded: Date.parse('2027-01-01T10:00:30Z'),
  started: Date.parse('2027-01-01T10:05:00Z'),
  ended: Date.parse('2027-01-01T10:05:10Z'),
  folder: '/provas/a',
})
const result = (before: Ran | undefined, after: Ran, id = 'a'): TestResult => ({
  id,
  title: 'Teste',
  before,
  after,
  differences: before ? differences(before, after) : [],
})

const change = (file: string, functions: string[]) => ({
  repository: 'loja',
  lines: [],
  data: [],
  file,
  functions,
  added: 1,
  removed: 1,
  test: false,
  generated: false,
})

void test('a field that is gone comes before a value that changed', () => {
  const before = ran([step(1, { total: 1 }), step(2, { obs: 'x' }, 200, 'GET /item')])
  const after = ran([step(1, { total: 2 }), step(2, {}, 200, 'GET /item')])
  const [first, second] = differences(before, after)
  assert.deepEqual(first?.lost, ['obs sumiu (era x)'])
  assert.deepEqual(second?.changed, ['total: 1 → 2'])
})

void test('an item that left a list is one line with what identifies it', () => {
  const item = (id: number, title: string) => ({ id, title, done: false, owner: { name: 'ana' } })
  const before = ran([step(1, { items: [item(1, 'um'), item(2, 'dois'), item(3, 'três')] })])
  const after = ran([step(1, { items: [item(1, 'um')] })])
  const [only] = differences(before, after)
  assert.deepEqual(only?.lost, [
    'items[] tinha 3 e ficou com 1',
    'items[1] sumiu (era id 2, title dois, owner.name ana e mais 1 campos) (e mais 1 do mesmo tipo)',
  ])
  const [back] = differences(after, before)
  assert.equal(back?.lost.length, 0)
  assert.match(back?.changed.join() ?? '', /items\[1\] apareceu: id 2, title dois/)
  const empty = ran([step(1, { items: null })])
  assert.deepEqual(differences(empty, after)[0]?.lost, [])
  assert.equal(differences(after, empty)[0]?.lost.length, 1)
})

void test('a long answer keeps a part of every test and the whole text in a file', () => {
  const long = (id: string, size: number) => {
    const steps = Array.from({ length: size }, (_, index): Step => {
      return { ...step(index + 1, 'x'.repeat(300), 200, `valor ${index + 1}`), kind: 'valor' }
    })
    return { ...result(undefined, ran(steps), id), title: id }
  }
  const kept = new Map<string, string>()
  const keep = (id: string, text: string) => void kept.set(id, text)
  assert.doesNotMatch(answerText([long('a', 5), long('b', 2)], keep), /saidas/)
  assert.equal(kept.size, 0)
  const text = answerText([long('a', 200), long('b', 2)], keep)
  assert.ok(text.length < 26_000)
  assert.match(text, /valor 1:[^]*mais \d+ linhas em saidas\/a\.txt[^]*b · b[^]*valor 2:/)
  assert.deepEqual([...kept.keys()], ['a'])
  assert.match(kept.get('a') ?? '', /valor 200:/)
})

void test('an accepted action that is refused now counts as lost', () => {
  const [only] = differences(ran([step(1, { ok: true })]), ran([step(1, { erro: 'x' }, 400)]))
  assert.match(only?.lost[0] ?? '', /era aceito \(200\) e passou a ser recusado \(400\)/)
})

void test('an answer without content, or that says nothing changed, is not a loss', () => {
  const [filled] = differences(ran([step(1, null, 304)]), ran([step(1, { t: 1 })]))
  assert.deepEqual([filled?.lost, filled?.changed[0]], [[], 'status 304 → 200'])
  const [same] = differences(ran([step(1, { t: 1 })]), ran([step(1, null, 304)]))
  assert.deepEqual([same?.lost, same?.changed], [[], ['status 200 → 304']])
  // An empty answer in the place of the content is still a loss.
  const [gone] = differences(ran([step(1, { t: 1 })]), ran([step(1, null, 204)]))
  assert.match(gone?.lost.join() ?? '', /t sumiu/)
})

void test('a value that changes by itself is noise, but a missing field never is', () => {
  const first = ran([step(1, { hora: 1, obs: 'x' })])
  const noisy = noiseOf(first, ran([step(1, { hora: 2, obs: 'y' })]))
  const noise = { before: noisy, after: noisy }
  assert.deepEqual(differences(first, ran([step(1, { hora: 3, obs: 'z' })]), noise), [])
  const [lost] = differences(first, ran([step(1, { hora: 3 })]), noise)
  assert.deepEqual(lost?.lost, ['obs sumiu (era x)'])
})

void test('a date of the initial data is not a change, unless only one version updated it', () => {
  const at = (time: string) => ran([step(1, { updated: `2027-01-01T${time}Z` })])
  assert.deepEqual(differences(at('10:00:10'), at('10:00:11')), [])
  assert.deepEqual(differences(at('10:05:02'), at('10:05:03')), [])
  assert.equal(differences(at('10:05:02'), at('10:00:11')).length, 1)
  assert.equal(differences(at('18:00:00'), at('19:00:00')).length, 1)
})

void test('a value that used to vary and is now always the same is a change', () => {
  const first = ran([step(1, { saldo: 100 })])
  const before = noiseOf(first, ran([step(1, { saldo: 101 })]))
  const now = ran([step(1, { saldo: 0 })])
  const [only] = differences(first, now, { before, after: noiseOf(now, now) })
  assert.deepEqual(only?.changed, ['saldo: 100 → 0'])
})

void test('a page is compared by line, even when another line changes at each run', () => {
  const page = (code: string, warning: string) => step(1, `<h1>Conta</h1>\n${code}\n${warning}`)
  const first = ran([page('a1', 'Saldo baixo')])
  const now = ran([page('a3', '')])
  const noise = {
    before: noiseOf(first, ran([page('a2', 'Saldo baixo')])),
    after: noiseOf(now, ran([page('a4', '')])),
  }
  const [only] = differences(first, now, noise)
  assert.deepEqual(only, {
    step: '1',
    label: 'GET /itens',
    lost: ['mostrava: Saldo baixo'],
    changed: [],
  })
})

void test('an address with an identifier that the product drew is still the same step', () => {
  const at = (id: string, body: object) => step(1, body, 200, `GET /itens/${id}?a=1`)
  const before = ran([at('0b8e7a52-1111-4222-8333-944445555666', { obs: 'x' })])
  const after = ran([at('77777777-2222-4222-8333-944445555666', {})])
  assert.deepEqual(differences(before, after)[0]?.lost, ['obs sumiu (era x)'])
})

void test('a shorter list is lost content and repeated kinds appear once', () => {
  const list = (size: number, price: number) =>
    step(1, { itens: Array.from({ length: size }, () => ({ preco: price })) })
  const [found] = differences(ran([list(3, 1)]), ran([list(2, 5)]))
  assert.equal(found?.lost[0], 'itens[] tinha 3 e ficou com 2')
  assert.deepEqual(found?.changed, ['itens[0].preco: 1 → 5 (e mais 1 do mesmo tipo)'])
})

void test('steps are paired by what they do when one version takes another path', () => {
  const before = ran([step(1, { a: 1 }), step(2, { b: 1 }, 200, 'GET /b')])
  const after = ran([step(1, { b: 1 }, 200, 'GET /b')])
  assert.deepEqual(
    differences(before, after).map(({ label, lost, changed }) => [label, lost, changed]),
    [['GET /itens', [], ['só aconteceu na versão anterior']]],
  )
})

void test('the list of changes names functions, tests and generated files', () => {
  const diff = `diff --git a/src/a.go b/src/a.go
--- a/src/a.go
+++ b/src/a.go
@@ -10 +10,2 @@ func (t *Task) updateSingleTask(s *Session) {
-old
+new
+func helper() {
diff --git a/src/a_test.go b/src/a_test.go
--- a/src/a_test.go
+++ b/src/a_test.go
@@ -1 +1 @@
-x
+y
diff --git a/package-lock.json b/package-lock.json
--- a/package-lock.json
+++ b/package-lock.json
@@ -1 +1 @@
-x
+y
`
  const [code, tests, lock] = readDiff(diff)
  assert.deepEqual(code?.functions, ['updateSingleTask', 'helper'])
  assert.deepEqual([code.added, code.removed], [2, 1])
  assert.ok(tests?.test && lock?.generated)
  assert.equal(functionName('export const total = (items) => {'), 'total')
  assert.equal(functionName('if (ready) {'), '')
})

void test('a rule linked to the changed code appears only when the investigator does not cite it', () => {
  const text = `# Reminders

Editing a task keeps every reminder that the person did not change.

# Billing

An invoice is closed on the last day of the month.`
  const rules = paragraphs(text, 'docs/tasks.md')
  const changes = [change('pkg/tasks.go', ['updateReminders'])]
  const { rules: missing } = missingRules(rules, changes, 'salvar a tarefa')
  assert.deepEqual(
    missing.map(({ title }) => title),
    ['Reminders'],
  )
  const work = 'regra: Editing a task keeps every reminder that the person did not change'
  assert.deepEqual(missingRules(rules, changes, work).rules, [])
})

void test('a saved test returns by changed file and has no field for a result', (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-guardados-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  const saved = new SavedTests(folder)
  const source = join(folder, 'total.mjs')
  writeFileSync(source, '// Total do carrinho\nexport default async () => {}\n')
  const changes = [change('src/total.ts', ['somar'])]
  const id = saved.keep(
    source,
    'Total do carrinho',
    ran([step(1, {})], [check('total', true)]),
    changes,
  )
  assert.equal(
    saved.keep(source, 'Total do carrinho', ran([step(1, {})], [check('total', false)]), changes),
    id,
  )
  assert.deepEqual(
    saved.related([change('src/total.ts', [])], 'outro assunto').map((it) => it.id),
    [id],
  )
  assert.deepEqual(saved.related([change('src/frete.ts', [])], 'endereço'), [])
  // Another delivery that keeps the same test adds its files, and loses none.
  const other = [change('src/frete.ts', [])]
  saved.keep(source, 'Total do carrinho', ran([step(1, {})], [check('total', true)]), other)
  for (const file of ['src/total.ts', 'src/frete.ts'])
    assert.equal(saved.related([change(file, [])], 'outro assunto').length, 1, file)
  // The product draws another identifier each time, and a test of the memory is not kept twice.
  const ids = ['3f2b8c1a-9d4e-4f6a-8b2c-1d3e5f7a9b0c', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d']
  const drawn = ids.map((it) => {
    const one = ran([step(1, {}, 200, `GET /pedidos/${it}`)], [check('pedido', true)])
    return saved.keep(source, 'Pedido', one, [])
  })
  assert.equal(new Set(drawn).size, 1)
  saved.share(drawn[0]!, [change('src/pedido.ts', [])])
  assert.equal(saved.list().length, 2)
  assert.equal(saved.related([change('src/pedido.ts', [])], 'nada').length, 1)
  assert.deepEqual(Object.keys(saved.list()[0]!).toSorted(), [
    'files',
    'id',
    'savedAt',
    'steps',
    'title',
    'watch',
  ])
})

const opinionOf = (changes: object = {}): Opinion =>
  readOpinion({
    tipo: 'chamado',
    entendi: 'O total ignora a quantidade.',
    veredito: 'aprovar',
    resumo: 'Tudo certo.',
    pedido: [{ exige: 'somar', provas: ['a: total'] }],
    ...changes,
  })
const good = check('lista', true)
const fixed = result(
  ran([step(1, { t: 1 })], [check('total', false), good]),
  ran([step(1, { t: 2 })], [check('total', true), good]),
)
const reviewed = (only: TestResult, opinion: Opinion, more: Partial<Case> = {}) =>
  review({
    results: new Map([[only.id, only]]),
    opinion,
    failed: new Map(),
    unstable: new Map(),
    written: () => false,
    ...more,
  }).join('\n')

void test('an opinion that the record supports is accepted, and a changed value asks for nothing', () => {
  assert.deepEqual(fixed.differences[0]?.changed, ['t: 1 → 2'])
  assert.equal(reviewed(fixed, opinionOf()), '')
})

void test('a demand without proof, a test that never ran and a silent loss are refused', () => {
  const gone = result(
    ran([step(1, { t: 1, obs: 'x' }), step(2, { obs: 'x' })], fixed.before!.checks),
    ran([step(1, { t: 2 }), step(2, {})], fixed.after.checks),
  )
  const found = reviewed(
    gone,
    opinionOf({ pedido: [{ exige: 'somar', provas: ['outro'] }, { exige: 'listar' }] }),
  )
  assert.match(found, /"somar": o teste outro não rodou/)
  assert.match(found, /"listar" está sem prova/)
  // The same loss in many steps is one line, and what only changed is not in it.
  assert.match(found, /"a#1,2" GET \/itens: obs sumiu \(era x\)/)
  assert.doesNotMatch(found, /t: 1 → 2/)
  assert.match(reviewed(gone, opinionOf({ pedido: [] })), /Falta "pedido"/)
  const noted = {
    pedido: [
      { exige: 'somar', provas: ['a: total'] },
      { exige: 'b', nota: 'sem' },
    ],
  }
  const explained = (why: string) => opinionOf({ explicacoes: { 'a#1-2': why } })
  assert.equal(reviewed(gone, explained('o pedido manda esconder')), '')
  assert.match(reviewed(gone, explained('defeito: sumiu')), /a versão anterior tinha isto/i)
  assert.match(reviewed(fixed, opinionOf(noted)), /Aprovar exige "b" provado/)
})

void test('one reason serves the same item that left many screens, with the key as it was shown', () => {
  const item = (id: number) => ({ id, title: `item ${id}` })
  const board = (...ids: number[]) => [{ name: 'Red', tasks: ids.map(item) }]
  const list = (...ids: number[]) => ids.map(item)
  const both = (id: string) => ({
    ...result(
      ran([step(1, board(1, 2)), step(2, list(1, 2)), step(3, { obs: 'x' })], [good]),
      ran([step(1, board(1)), step(2, list(1)), step(3, {})], [good]),
    ),
    id,
  })
  const results = new Map(['a', 'b'].map((id) => [id, both(id)]))
  const asked = (explicacoes: object) =>
    review({
      results,
      opinion: opinionOf({ tipo: 'procura', veredito: 'responder', pedido: [], explicacoes }),
      failed: new Map(),
      unstable: new Map(),
      written: () => false,
    }).join('\n')
  const keys = [...asked({}).matchAll(/"(\S+#[^"]*)"/g)].map(([, key]) => key ?? '')
  assert.deepEqual(keys, ['a#1,2 b#1,2', 'a#3 b#3'])
  assert.equal(asked(Object.fromEntries(keys.map((key) => [key, 'o pedido manda']))), '')
  assert.match(asked({ [keys[0]!]: 'o pedido manda' }), /"a#3 b#3" GET \/itens: obs sumiu/)
})

void test('a test that only prints proves nothing', () => {
  const printed = result(ran([step(1, {})]), ran([step(1, {})]))
  const only = opinionOf({ pedido: [{ exige: 'somar', provas: ['a'] }] })
  assert.match(reviewed(printed, only), /nenhuma verificação/)
})

const broke = result(
  ran([step(1, {})], [check('obs', true), good]),
  ran([step(1, {})], [check('obs', false), good]),
)
const defect = { titulo: 'Perdeu', gravidade: 'grave', regra: 'x', provas: ['a: obs'] }
const listed = [{ exige: 'listar', provas: ['a: lista'] }]

void test('a new defect forbids the approval and an old one does not reject', () => {
  const accused = opinionOf({ pedido: listed, defeitos: [defect] })
  assert.equal(originOf(accused.defects[0]!, new Map([['a', broke]])), 'entrega')
  assert.match(reviewed(broke, accused), /o veredito é reprovar/)
  const old = result(broke.after, broke.after)
  assert.equal(originOf(accused.defects[0]!, new Map([['a', old]])), 'antes')
  const rejected = opinionOf({ pedido: listed, veredito: 'reprovar', defeitos: [defect] })
  assert.match(reviewed(old, rejected), /reprovar não se sustenta/)
  const asked = { pedido: [{ exige: 'guardar', provas: ['a'] }], defeitos: [defect] }
  assert.equal(reviewed(old, opinionOf({ ...asked, veredito: 'reprovar' })), '')
})

void test('a new action that fails differently before is never called old', () => {
  const before = ran([step(1, {}, 404)], [{ ...check('obs', false), got: null }, good])
  const copied = result(before, broke.after)
  const opinion = opinionOf({ pedido: listed, defeitos: [defect] })
  assert.equal(originOf(opinion.defects[0]!, new Map([['a', copied]])), 'indeterminada')
  assert.match(reviewed(copied, opinion), /Aprovar não se sustenta/)
})

void test('another wrong result in the previous version is said as it is', () => {
  const before = ran([step(1, {})], [{ ...check('obs', false), got: 29 }, good])
  const accused = opinionOf({ pedido: listed, defeitos: [defect] })
  const other = new Map([['a', result(before, broke.after)]])
  assert.equal(originOf(accused.defects[0]!, other), 'mudou')
})

void test('a search is answered with its defects, and only a ticket is approved or refused', () => {
  const searched = { tipo: 'procura', veredito: 'responder', pedido: undefined }
  const found = opinionOf({ ...searched, defeitos: [defect] })
  assert.equal(reviewed(broke, found), '')
  assert.match(reviewed(broke, { ...found, verdict: 'reprovar' }), /o veredito é responder/)
  const ticket = opinionOf({ veredito: 'responder', defeitos: [defect] })
  assert.match(reviewed(broke, ticket), /Em chamado, o veredito é aprovar, reprovar/)
  const empty = { cautions: [], deliveries: [], items: [], discarded: [] }
  const named = { kind: found.kind, verdict: found.verdict, ...empty }
  const one = {
    ...found.defects[0]!,
    asked: false,
    origin: 'entrega' as const,
    reduced: false,
    lost: [],
    evidence: undefined,
  }
  assert.equal(verdictName({ ...named, defects: [] }), 'Nenhum defeito encontrado')
  assert.equal(verdictName({ ...named, defects: [one] }), '1 defeito encontrado')
  assert.equal(verdictName({ ...named, kind: 'pergunta', defects: [one] }), 'Respondido')
})

void test('the same step many times is one line with its answers', () => {
  const [first, second, ...others] = stepGroups([
    { label: 'PUT /itens', who: 'ana', status: 201 },
    ...[201, 500, 201].map((status) => ({ label: 'POST /itens', who: 'ana', status })),
  ])
  assert.deepEqual([first?.times, second?.times, others.length], [1, 3, 0])
  assert.deepEqual(second?.answers, [
    { status: 201, times: 2 },
    { status: 500, times: 1 },
  ])
})

void test('a failed check cannot hide, inside the file or after it was removed', () => {
  const silent = reviewed(broke, opinionOf({ pedido: listed }))
  assert.match(silent, /nas provas de nenhum defeito: "obs"\. Se o teste está errado/)
  const why = { explicacoes: { 'sumiu a': 'o corpo estava errado' } }
  const earlier = [check('outra', false), { ...check('total', false), wanted: 2 }]
  for (const old of earlier) {
    const failed = new Map([['a', [old]]])
    assert.match(
      reviewed(fixed, opinionOf(), { failed }),
      new RegExp(`"${old.name}" falhou na entregue e depois saiu do arquivo ou mudou`),
    )
    assert.equal(reviewed(fixed, opinionOf(why), { failed }), '')
  }
  assert.equal(
    reviewed(fixed, opinionOf(), { failed: new Map([['a', [check('total', false)]]]) }),
    '',
  )
})

void test('only a rule older than the delivery turns a loss into a caution', () => {
  const caution = { ...defect, regra: 'a observação não é guardada', arquivo: 'docs/regras.md' }
  const opinion = opinionOf({ pedido: listed, atencao: [caution] })
  assert.match(reviewed(broke, opinion), /a regra não foi achada na versão anterior/)
  assert.doesNotMatch(reviewed(broke, opinion, { written: () => true }), /atencao|defeito/)
})
const reproduction = reviewed(
  result(
    ran([step(1, {})], [check('total', true), good]),
    ran([step(1, {})], [check('total', true), good]),
  ),
  opinionOf({ pedido: [{ exige: 'somar', provas: ['a'], nota: 'já funcionava' }] }),
)

void test('an approval that never showed the problem needs an explanation', () => {
  assert.match(reproduction, /você não mostrou o problema do pedido/)
})

void test('the answer of a test tells a refusal before the failure and a failure that left', () => {
  const wrong = ran([step(1, { erro: 1 }, 400, 'POST /itens')], [check('obs', false), good])
  const told = answerText([result(wrong, wrong)], () => undefined)
  assert.match(told, /✗ obs: .*\(antes, o passo 1 POST \/itens foi recusado com 400\)/)
  assert.doesNotMatch(told, /falhou antes/)
  const gone = answerText(
    [result(wrong, wrong)],
    () => undefined,
    () => [check('outra', false)],
  )
  assert.match(gone, /falhou antes na entregue[^]*"sumiu a"[^]*outra: obtido 0, esperado 1/)
})

/** What came back from another investigation is not a test that this one wrote. */
const remembered = (before: Ran, after: Ran) => ({ ...result(before, after), saved: true })

void test('a saved test only asks for an answer when it shows something new', () => {
  const own = (id: string) => ({ ...fixed, id })
  const asked = (only: TestResult, changes = {}) =>
    reviewed(only, opinionOf({ pedido: [{ exige: 'somar', provas: ['b: total'] }], ...changes }), {
      results: new Map([
        ['b', own('b')],
        ['a', only],
      ]),
    })
  const old = [check('obs', false)]
  assert.equal(asked(remembered(ran([step(1, {})], old), ran([step(1, {})], old))), '')
  const stopped = ran([], [], 'o campo mudou de nome')
  assert.equal(asked(remembered(stopped, stopped)), '')
  assert.match(asked(remembered(broke.before!, stopped)), /parou antes do fim/)
  const news = remembered(broke.before!, broke.after)
  assert.match(asked(news), /Falhou em a na entregue/)
  assert.match(asked(news, { defeitos: [defect] }), /o veredito é reprovar/)
  // Alone, it does not show the problem of the request, and it does not answer a search.
  const alone = opinionOf({ tipo: 'procura', veredito: 'responder', pedido: undefined })
  const calm = { ...fixed, differences: [], saved: true }
  assert.match(reviewed(calm, alone), /o veredito é inconclusivo/)
  assert.match(reviewed(calm, opinionOf()), /você não mostrou o problema do pedido/)
})

void test('a problem without proof has its own place, and a defect without proof is refused', () => {
  const zone = { titulo: 'Fuso', motivo: 'lido no código', impediu: 'o relógio é fixo' }
  const read = opinionOf({ suspeitas: [zone, 'Ordem'] })
  assert.deepEqual(read.suspicions, [
    { title: 'Fuso', why: 'lido no código', blocked: 'o relógio é fixo' },
    { title: 'Ordem', why: '', blocked: '' },
  ])
  // What can be tested here is a test that is missing.
  assert.match(reviewed(fixed, read), /Falta testar o que você suspeita: "Ordem"\./)
  assert.equal(reviewed(fixed, opinionOf({ suspeitas: [zone] })), '')
  assert.throws(
    () => opinionOf({ defeitos: [{ titulo: 'Fuso', gravidade: 'leve', regra: 'x' }] }),
    /Sem prova, é suspeita/,
  )
  assert.throws(() => opinionOf({ entendi: '' }), /Falta "entendi"/)
  assert.throws(() => opinionOf({ tipo: 'conferencia' }), /"tipo" precisa ser chamado, procura/)
})

void test('a recipe refuses a name that does not exist', () => {
  assert.equal(fill('{copia}/produto', { copia: '/x' }), '/x/produto')
  assert.throws(() => fill('{porto}', { porta: '1' }), /\{porto\} não existe/)
})

void test('a batch file opens through the interpreter of Windows, with its parts in quotes', () => {
  const { file, args, verbatim } = openable(['C:/com espaço/mvn.cmd', '-q', 'a b'], 'win32')
  assert.deepEqual([file, verbatim], ['cmd.exe', true])
  assert.equal(args.at(-1), '""C:/com espaço/mvn.cmd" "-q" "a b""')
  assert.equal(openable(['node', 'a.mjs'], 'win32').file, 'node')
  assert.equal(openable(['./mvn.cmd'], 'linux').file, './mvn.cmd')
})
