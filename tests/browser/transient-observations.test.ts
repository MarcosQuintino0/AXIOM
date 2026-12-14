import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runExperiment } from '../../src/tools/browser.js'
import { present, port } from '../support/fixtures.js'
import type { ExperimentStep } from '../../src/modules/planning-types.js'

test('a temporary observation survives the first assertion failure without counting as a completed comparison', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'qa-preview-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html><title>Prévia</title>
      <button id="prepare">Preparar</button><p id="summary">Sem prévia</p>
      <button id="details">Detalhes</button><p id="items">Sem composição</p>
      <script>
        let current
        document.querySelector('#prepare').onclick=()=>{
          current='3 e 5 peças'
          document.querySelector('#summary').textContent='9 peças'
        }
        document.querySelector('#details').onclick=()=>{
          if(current)document.querySelector('#items').textContent=current
        }
      </script>`)
  })
  await new Promise<void>((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  )
  t.after(() => {
    server.close()
  })
  const url = 'http://127.0.0.1:' + port(server) + '/'
  const click = (target: string) => ({ action: 'click', target })
  const read = (target: string, saveAs: string) => ({ action: 'text', target, saveAs })
  const check = (ref: string, expected: string) => ({
    action: 'assert',
    actual: { ref },
    operator: 'equals',
    expected,
  })
  const prepare = [click('#prepare'), read('#summary', 'total')]
  const detail = [click('#details'), read('#items', 'items')]
  const total = check('total', '8 peças')
  const inspect = (name: string, steps: ExperimentStep[]) =>
    runExperiment({ url, steps, outDir: join(dir, name) })
  const early = await inspect('early', [
    ...prepare,
    total,
    ...detail,
    check('items', '3 e 5 peças'),
  ])
  assert.equal(early.status, 'failed')
  assert.equal(present(early.error).step, 3)
  assert(!early.observations.some((t) => t.saveAs === 'items'))
  assert(!present(early.finalSnapshot).aria.includes('3 e 5 peças'))
  const retry = await inspect('retry', [...detail, check('items', 'Sem composição')])
  assert.equal(retry.status, 'passed')
  const capture = await inspect('captured', [
    ...prepare,
    ...detail,
    total,
    check('items', '3 e 5 peças'),
  ])
  assert.equal(capture.status, 'failed')
  assert.equal(present(capture.error).step, 5)
  assert.equal(capture.observations.find((t) => t.saveAs === 'items')?.value, '3 e 5 peças')
  assert(!capture.observations.some((t) => t.step === 6))
})
