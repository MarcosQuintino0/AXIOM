/** A changed value is followed to the lines that did not change, which are the ones nobody tests. */
import assert from 'node:assert/strict'
import test from 'node:test'

import { readDiff } from '../../src/modules/axiom/investigate/changes.js'
import {
  judges,
  readOpinion,
  readPlan,
  standing,
} from '../../src/modules/axiom/investigate/plan.js'
import { filledBy, reachOf } from '../../src/modules/axiom/investigate/reach.js'
import { review, type TestResult } from '../../src/modules/axiom/investigate/review.js'

const panel = `class Panel
{
    public function PageLoad($user)
    {
        $now = Date::Now();
        $today = $now->ToTimezone($user->Timezone)->GetDate();
        $dayOfWeek = $today->Weekday();
        $lastDate = $now->AddDays(13 - $dayOfWeek - 1);
        // $today in a comment says nothing
        if ($start->DateEquals($today)) {
            $this->Show($start);
        }
    }

    public function Other($today)
    {
        return $today;
    }
}
`

void test('a new value is followed through its function, and one step further', () => {
  assert.deepEqual(reachOf(panel, [6]), {
    names: ['$today'],
    lines: [
      '$dayOfWeek = $today->Weekday();',
      '$lastDate = $now->AddDays(13 - $dayOfWeek - 1);',
      'if ($start->DateEquals($today)) {',
    ],
  })
  // A line that the delivery also changed is already in sight.
  assert.deepEqual(reachOf(panel, [6, 7, 8]).lines, ['if ($start->DateEquals($today)) {'])
  assert.deepEqual(reachOf(panel, [11]).lines, [])
})

void test('each language fills a name in its own way', () => {
  assert.deepEqual(filledBy('  limit, err := strconv.Atoi(text)'), ['limit'])
  assert.deepEqual(filledBy('  const total: Money = price * amount'), ['total'])
  assert.deepEqual(filledBy('  LocalDate from = LocalDate.now();'), ['from'])
  assert.deepEqual(filledBy('  total += tax'), ['total'])
  for (const other of [
    'if (a == b) {',
    'this.total = 1',
    'class="row"',
    'call(a, b = 2)',
    '# a = 1',
  ])
    assert.deepEqual(filledBy(other), [])
})

void test('the plan of a ticket asks for what receives the new value', () => {
  const diff = `diff --git a/src/painel.php b/src/painel.php
--- a/src/painel.php
+++ b/src/painel.php
@@ -6 +6 @@ class Panel
-old
+new
@@ -20,0 +21,2 @@ class Panel
+one
+two
`
  assert.deepEqual(readDiff(diff)[0]?.lines, [6, 21, 22])
  const reaches = [{ file: 'src/painel.php', names: ['$today'] }]
  const items = standing('chamado', reaches)
  assert.match(items.at(-1)?.text ?? '', /\$today em painel\.php/)
  assert.equal(standing('conferencia', []).length, items.length - 1)
  assert.match(standing('busca', reaches)[0]?.text ?? '', /texto difícil/)
  assert.deepEqual(standing('pergunta', reaches), [])
  assert.deepEqual(
    ['chamado', 'conferencia', 'busca'].map((kind) => judges(kind as 'busca')),
    [true, true, false],
  )
})

const old = { name: 'sala bloqueada', got: true, wanted: false, passed: false, rule: '', after: 1 }
const worse = { ...old, name: 'sala livre' }
const side = (...checks: (typeof old)[]) => {
  const moments = { born: 0, seeded: 0, started: 0, ended: 0 }
  return { steps: [], checks, error: '', videos: [], folder: '', ...moments }
}
const result: TestResult = {
  id: 'a',
  title: 'A',
  before: side(old, { ...worse, got: false, passed: true }),
  after: side(old, worse),
  differences: [],
}
const check = (kind: string, verdict: string, ...names: string[]) =>
  review({
    plan: readPlan({ tipo: kind, entendi: 'Ver se dá para liberar.', exige: ['bloqueio'] }),
    results: new Map([['a', result]]),
    opinion: readOpinion({
      veredito: verdict,
      resumo: 'Há defeito.',
      itens: { E1: { provas: ['a: sala bloqueada'] } },
      defeitos: names.map((name) => ({ titulo: name, provas: [`a: ${name}`] })),
    }),
    changes: [],
    failed: new Map(),
    unstable: new Map(),
    withdrawn: [],
    written: () => false,
  }).join('\n')

void test('what was already wrong does not stop a release that nobody complained about', () => {
  assert.match(check('chamado', 'aprovar', 'sala bloqueada'), /o veredito é reprovar/)
  const both = check('conferencia', 'aprovar', 'sala bloqueada')
  assert.doesNotMatch(both, /reprovar|reproducao|Aprovar exige/)
  assert.match(check('conferencia', 'reprovar', 'sala bloqueada'), /reprovar não se sustenta/)
  // Something new refuses it, whoever asked.
  const names = ['sala bloqueada', 'sala livre']
  assert.match(check('conferencia', 'aprovar', ...names), /"sala livre" tem prova de algo novo/)
  assert.equal(check('conferencia', 'reprovar', ...names), '')
})
