import assert from 'node:assert/strict'
import { test } from 'node:test'

import { defectDraft } from '../../src/modules/axiom/failure-lab/draft.js'
import { readFields, readText } from '../../src/modules/axiom/failure-lab/fields.js'
import { openBrowser } from '../../src/modules/axiom/failure-lab/runner.js'
import { diagnosis, openLab, scripted } from '../support/failure-lab.js'

test('the recorded fields have what the screen shows, in the run and for the agent', async (t) => {
  const { agent, contexts } = scripted(diagnosis('product'))
  const { lab } = openLab(t, { agent })
  lab.execute()
  await lab.idle()
  const failure = lab.failures().find((item) => item.spec.id === 'busca-sem-diferenciar-letras')
  assert.ok(failure)
  const typed = { id: 'texto-busca', label: 'Buscar pela observação', text: 'portaria' }
  assert.deepEqual(
    failure.run.fields.find((field) => field.id === typed.id),
    typed,
  )
  const id = lab.investigate(failure.id)
  await lab.idle()
  const view = lab.investigation(id)
  assert.equal(view?.conclusion?.cause, 'product')
  assert.equal(contexts.length, 2)
  for (const context of contexts) {
    const found = /"id": "texto-busca",\s+"label": "[^"]*",\s+"text": "([^"]*)"/.exec(context)
    assert.equal(found?.[1], 'portaria')
  }
  const notes = [failure.run, view.checks[0]?.run].map((run) => run?.data?.note)
  assert.deepEqual(notes, ['Entregar na PORTARIA norte', 'Deixar com a Portaria do bloco B'])
  const draft = defectDraft(view)
  assert.match(draft, /^Pedidos encontrados: esperado 1, obtido 0 \(regra BUS-002\)\n/)
  for (const note of notes) assert.ok(note && draft.includes(note))
})

test('only declared fields of a plain type are read, and a secret never is', async () => {
  const browser = await openBrowser()
  try {
    const page = await browser.newPage()
    const field = (id: string, more: string) =>
      `<input data-testid="${id}" data-label="${id}" ${more}>`
    await page.setContent(
      [
        field('plain', 'value=" typed "'),
        field('empty', ''),
        '<textarea data-testid="long">note</textarea>',
        '<p data-testid="shown">text</p>',
        field('password', 'type="password" value="s3cret-a"'),
        field('hidden', 'type="hidden" value="s3cret-b"'),
        field('code', 'autocomplete="one-time-code" value="s3cret-c"'),
        field('card', 'autocomplete="billing cc-number" value="s3cret-d"'),
        '<select data-testid="choice"><option>s3cret-e</option></select>',
        '<input value="s3cret-f">',
      ].join(''),
    )
    const fields = await readFields(page)
    const unread = 'valor não lido pelo laboratório'
    assert.deepEqual(
      fields.map(({ id, text }) => [id, text]),
      [
        ['plain', 'typed'],
        ['empty', ''],
        ['long', 'note'],
        ['shown', 'text'],
        ['password', unread],
        ['hidden', unread],
        ['code', unread],
        ['card', unread],
        ['choice', unread],
      ],
    )
    assert.doesNotMatch(JSON.stringify(fields), /s3cret/)
    assert.equal(await readText(page.getByTestId('password')), undefined)
  } finally {
    await browser.close()
  }
})
