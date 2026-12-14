import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { runExperiment } from '../../src/tools/browser.js'
import { field, port, present } from '../support/fixtures.js'

test('measures focus, solid-color contrast, clipping and obstruction without inferring complex backgrounds', async (t) => {
  const outDir = mkdtempSync(join(tmpdir(), 'qa-inspect-'))
  const server = createServer((req, res) =>
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        '<style>body{background:white}button{color:black;background:white}p{width:20px;overflow:hidden;white-space:nowrap;background:linear-gradient(blue,red)}</style>' +
          '<input id="start"><button>Continuar</button><p>Texto comprido</p><div style="position:fixed;z-index:1;inset:0;opacity:0.7"></div>',
      ),
  )
  server.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
    rmSync(outDir, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const x = await runExperiment({
    url: 'http://127.0.0.1:' + port(server) + '/',
    outDir,
    steps: [
      { action: 'press', target: '#start', key: 'Tab' },
      { action: 'inspect', target: 'button', saveAs: 'button' },
      { action: 'inspect', target: 'p', saveAs: 'title' },
      {
        action: 'assert',
        actual: { ref: 'button', path: ['focus'] },
        operator: 'equals',
        expected: true,
      },
    ],
  })
  assert.equal(x.status, 'passed', JSON.stringify(x.error))
  const button = present(x.observations.find((o) => o.saveAs === 'button')).value
  const title = present(x.observations.find((o) => o.saveAs === 'title')).value
  assert.equal(field(button, 'contrast'), 21)
  assert.equal(field(button, 'centerReceivesPointer'), false)
  assert.equal(field(title, 'clippedX'), true)
  assert.equal(field(title, 'contrast'), null)
})
