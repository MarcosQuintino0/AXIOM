/** A changed value is followed to the lines that did not change, which are the ones nobody tests. */
import assert from 'node:assert/strict'
import test from 'node:test'

import { readDiff } from '../../src/modules/axiom/investigate/changes.js'
import { judges } from '../../src/modules/axiom/investigate/opinion.js'
import { filledBy, reachOf } from '../../src/modules/axiom/investigate/reach.js'
import { secondLook } from '../../src/modules/axiom/investigate/second-look.js'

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

void test('a name is followed inside its own function, and not in what only looks like it', () => {
  const order = [
    'function price(order) {',
    '  const name = order.label.trim()',
    '  if (isOpen(order)) {',
    '    const total = order.total * 2',
    '    show(order.total)',
    '  }',
    '  save({ ...total, name })',
    '  send(order.name)',
    '}',
    'print(name)',
  ].join('\n')
  assert.deepEqual(reachOf(order, [2]).lines, ['save({ ...total, name })'])
  assert.deepEqual(reachOf(order, [4]).lines, ['save({ ...total, name })'])
  const joined = [
    'function show($total) {',
    '  $sum = $total * 2;',
    "  echo 'Total: '.$sum.' reais';",
    '}',
  ]
  assert.equal(reachOf(joined.join('\n'), [2]).lines.length, 1)
  // A file that was written again has no old line to look at, and a huge one costs seconds.
  const copied = Array.from({ length: 30_000 }, (_, index) =>
    index % 3 ? '  const a = b' : `function f${index}(b) {`,
  )
  const began = performance.now()
  reachOf(
    copied.join('\n'),
    copied.slice(0, 900).map((_, index) => index + 1),
  )
  assert.deepEqual(
    reachOf(
      copied.join('\n'),
      copied.map((_, index) => index + 1),
    ).lines,
    [],
  )
  assert.ok(performance.now() - began < 2000)
})

void test('each language fills a name in its own way', () => {
  assert.deepEqual(filledBy('  limit, err := strconv.Atoi(text)'), ['limit'])
  assert.deepEqual(filledBy('  const total: Money = price * amount'), ['total'])
  assert.deepEqual(filledBy('  LocalDate from = LocalDate.now();'), ['from'])
  assert.deepEqual(filledBy('  total += tax'), ['total'])
  assert.deepEqual(filledBy('  Map<String, List<Money>> totals = sum();'), ['totals'])
  assert.deepEqual(filledBy('  var total int = 5'), ['total'])
  for (const other of [
    'if (a == b) {',
    'this.total = 1',
    'class="row"',
    'call(a, b = 2)',
    '# a = 1',
  ])
    assert.deepEqual(filledBy(other), [])
})

void test('a change tells its new lines, and with nothing new the last step shows nothing', () => {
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
  const kinds = ['chamado', 'procura', 'pergunta'] as const
  assert.deepEqual(kinds.map(judges), [true, false, false])
  const empty = { recent: [], saved: [], rules: [], others: 0, keep: () => undefined }
  assert.equal(secondLook({ ...empty, suspicions: [] }), '')
  // The review already asks for the ones without a reason, so they are not repeated here.
  const suspicions = [
    { title: 'Fuso', why: '', blocked: 'o relógio é fixo' },
    { title: 'Ordem', why: '', blocked: '' },
  ]
  const text = secondLook({ ...empty, suspicions })
  assert.match(text, /há outro caminho para testar[^]*Fuso: o relógio é fixo/)
  assert.doesNotMatch(text, /Ordem/)
})
