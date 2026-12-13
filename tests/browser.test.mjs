import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { runExperiment } from '../src/tools/browser.mjs'

const page = `<!doctype html><title>Experiment fixture</title>
<label>Display name <input id="name"></label>
<label for="color">Color</label><select id="color"><option value="red">Red</option><option value="green">Green</option></select>
<label>Enabled <input type="checkbox"></label>
<button id="save">Save</button>
<table><tbody><tr><td>12</td><td>3</td><td>45</td></tr></tbody></table>
<p data-testid="status">Pending</p><ul><li>A</li><li>B</li><li>A</li></ul>
<a href="/data.csv" download>Download</a>
<script>
  const nameInput = document.querySelector('#name');
  document.querySelector('#save').addEventListener('click', () => {
    localStorage.setItem('name', nameInput.value);
    if (nameInput.value === 'delayed') {
      const status = document.querySelector('[data-testid="status"]');
      status.textContent = 'Saving';
      setTimeout(() => { status.textContent = 'Done' }, 230);
      return;
    }
    document.querySelector('[data-testid="status"]').textContent = 'Saved';
  });
  nameInput.value = localStorage.getItem('name') || '';
</script>`

let target
let sibling
let targetUrl
let siblingUrl
let folder
let siblingRequests = 0

test('inspeciona controles e compara arquivo original com resposta direta', async () => {
  const result = await runExperiment({ url:targetUrl, outDir:join(folder,'controls'), steps:[
    {action:'controls',target:'body',saveAs:'fields'},
    {action:'assert',actual:{ref:'fields',path:['controls',1,'css']},operator:'equals',expected:'#color'},
    {action:'api',url:'/data.csv',format:'text',saveAs:'raw'},
    {action:'download',target:'a',format:'text',saveAs:'file'},
    {action:'assert',actual:{ref:'file',path:['text']},operator:'equals',expected:{ref:'raw',path:['body']}}
  ]})
  assert.equal(result.status,'passed',JSON.stringify(result.error))
})

test('aguarda uma mudança observável antes de conferir o texto e recusa espera ambígua', async () => {
  const target = {testId:'status'}
  const result = await runExperiment({url:targetUrl, outDir:join(folder,'changed'),steps:[
    {action:'text',target,saveAs:'before'},
    {action:'click',target:'#save'},
    {action:'wait',target,changedFrom:{ref:'before'},saveAs:'after'},
    {action:'assert',actual:{ref:'after'},operator:'equals',expected:'Saved'},
  ]})
  assert.equal(result.status,'passed',JSON.stringify(result.error))
  const ambiguous = await runExperiment({url:targetUrl,outDir:join(folder,'invalid-wait'),
    steps:[{action:'wait',target,changedFrom:'old',ms:0}]})
  assert.equal(ambiguous.status,'error')
})

test('a janela da asserção aguarda o resultado sem repetir a ação e detecta erro estável', async () => {
  const check = { action:'assert', actual:{target:{testId:'status'}}, operator:'equals', expected:'Done', eventuallyMs:1800 }
  const result = await runExperiment({url:targetUrl,outDir:join(folder,'settle'),steps:[
    {action:'fill',target:'#name',value:'delayed'},
    {action:'click',target:'#save'},check,{...check,expected:'Other',eventuallyMs:300}
  ]})
  assert.equal(result.observations.filter(o=>o.action==='click').length,1)
  assert.ok(result.observations[2]?.value.samples>=2)
  assert.equal(result.status,'failed')
  assert.equal(result.error.step,4)
  assert.equal(result.error.actual,'Done')
  const bad = await runExperiment({url:targetUrl,outDir:join(folder,'no-poll-api'),steps:[
    {action:'api',url:'/json',saveAs:'data'}, {...check,actual:{ref:'data',path:['status']},expected:200}
  ]})
  assert.equal(bad.status,'error')
  assert.match(bad.error.message,/live target/)
})

test('projeta campos CSV e soma inteiros em respostas JSON', async () => {
  const result = await runExperiment({
    url: targetUrl,
    outDir: join(folder, 'projection'),
    steps: [
      { action:'api',url:'/data.csv',format:'csv',saveAs:'csv' },
      { action:'assert',actual:{ref:'csv',path:['body'],column:1},operator:'equals',expected:['value','a"b',''] },
      { action:'api',url:'/json',saveAs:'data' },
      { action:'assert',actual:{ref:'data',path:['body','rows'],aggregate:'sum'},operator:'equals',expected:4 },
      { action:'assert',actual:{ref:'data',path:['body','rows'],aggregate:'count'},operator:'equals',expected:3 }
    ],
  })
  assert.equal(result.status,'passed',JSON.stringify(result.error))
})
test('não soma textos como se fossem inteiros', async () => {
  const result=await runExperiment({url:targetUrl,outDir:join(folder,'noninteger'),steps:[
    {action:'api',url:'/data.csv',format:'csv',saveAs:'csv'},
    {action:'assert',actual:{ref:'csv',path:['body'],column:1,aggregate:'sum'},operator:'equals',expected:0}
  ]})
  assert.equal(result.status,'error')
  assert.match(result.error.message,/safe integers/)
})

test('cells distingue colunas que dariam a mesma sequência de dígitos', async () => {
  const result = await runExperiment({
    url: targetUrl,
    outDir: join(folder, 'cells'),
    steps: [
      { action: 'cells', target: 'tbody tr', saveAs: 'row' },
      { action: 'assert', actual: { ref: 'row' }, operator: 'equals', expected: ['12', '3', '45'] },
      { action: 'assert', actual: { ref: 'row' }, operator: 'notEquals', expected: ['1', '23', '45'] },
    ],
  })
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
})

function listen(server) {
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${server.address().port}`)
    }),
  )
}

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'qa-intelligence-browser-test-'))
  sibling = createServer((_request, response) => {
    siblingRequests++
    response.end('outside')
  })
  siblingUrl = await listen(sibling)
  target = createServer((request, response) => {
    switch (request.url) {
      case '/json':
        response.setHeader('Content-Type', 'application/json')
        response.end(
          JSON.stringify({ loggedIn: request.headers.cookie === 'session=local', rows: [1, 2, 1] }),
        )
        return
      case '/data.csv':
        response.setHeader('Content-Disposition', 'attachment; filename="test.csv"')
        response.setHeader('Content-Type', 'text/csv; charset=utf-8')
        response.end('\uFEFFname,value\r\n"two, fields","a""b"\r\n"line\nbreak",\r\n')
        return
      case '/external-redirect':
        response.writeHead(302, { Location: `${siblingUrl}/redirected` }).end()
        return
      case '/local-redirect':
        response.writeHead(302, { Location: '/other' }).end()
        return
      case '/blocked-resource':
        response.setHeader('Content-Type', 'text/html')
        response.end(
          `<p>Still available</p><script>fetch('${siblingUrl}/resource').catch(() => {});</script>`,
        )
        return
      default:
        response.setHeader('Content-Type', 'text/html')
        response.setHeader('Set-Cookie', 'session=local; Path=/; HttpOnly')
        response.end(page)
    }
  })
  targetUrl = await listen(target)
})

after(async () => {
  await Promise.all([target, sibling].map((server) => new Promise((resolve) => server.close(resolve))))
  await rm(folder, { recursive: true, force: true })
})

test('runs declarative DOM, persistence, API and CSV checks with evidence', async () => {
  const result = await runExperiment({
    url: targetUrl,
    outDir: join(folder, 'pass'),
    steps: [
      { action: 'snapshot', saveAs: 'first' },
      { action: 'text', target: { testId: 'status' }, saveAs: 'before' },
      { action: 'fill', target: { label: 'Display name' }, value: 'sample' },
      { action: 'select', target: { label: 'Color' }, value: 'green' },
      { action: 'check', target: { role: 'checkbox', name: 'Enabled' } },
      {
        action: 'assert',
        actual: { target: { label: 'Color' }, property: 'value' },
        operator: 'equals',
        expected: 'green',
      },
      {
        action: 'assert',
        actual: { target: { label: 'Enabled' }, property: 'checked' },
        operator: 'equals',
        expected: true,
      },
      { action: 'press', target: { role: 'button', name: 'Save' }, key: 'Enter' },
      { action: 'wait', target: { text: 'Saved' } },
      {
        action: 'assert',
        actual: { target: { testId: 'status' } },
        operator: 'notEquals',
        expected: { ref: 'before' },
      },
      { action: 'reload' },
      {
        action: 'assert',
        actual: { target: '#name', property: 'value' },
        operator: 'equals',
        expected: 'sample',
      },
      { action: 'text', target: { role: 'listitem' }, all: true, saveAs: 'list' },
      { action: 'assert', actual: { ref: 'list' }, operator: 'sameMultiset', expected: ['A', 'A', 'B'] },
      { action: 'api', url: '/json', saveAs: 'api' },
      {
        action: 'assert',
        actual: { ref: 'api', path: ['body', 'loggedIn'] },
        operator: 'equals',
        expected: true,
      },
      { action: 'download', target: { role: 'link', name: 'Download' }, saveAs: 'csv' },
      {
        action: 'assert',
        actual: { ref: 'csv', path: ['rows', 1] },
        operator: 'equals',
        expected: ['two, fields', 'a"b'],
      },
      {
        action: 'assert',
        actual: { ref: 'csv', path: ['rows', 2] },
        operator: 'equals',
        expected: ['line\nbreak', ''],
      },
      { action: 'navigate', url: '/local-redirect' },
    ],
  })

  assert.equal(result.status, 'passed', JSON.stringify(result.error))
  assert.equal(result.observations.length, 20)
  assert.equal(result.finalSnapshot.url, `${targetUrl}/other`)
  assert.match(result.finalSnapshot.aria, /Display name/)
  assert.ok((await stat(result.artifacts.screenshot)).size > 0)
  assert.ok((await stat(result.artifacts.trace)).size > 0)
  assert.doesNotThrow(() => JSON.stringify(result))
  assert.ok(Array.isArray(JSON.parse(await readFile(result.artifacts.log, 'utf8')).logs))
})

test('reports duplicate mismatches as assertion failures at the failing step', async () => {
  const result = await runExperiment({
    url: targetUrl,
    outDir: join(folder, 'assertion'),
    steps: [
      { action: 'snapshot' },
      { action: 'assert', actual: ['A', 'B', 'A'], operator: 'sameMultiset', expected: ['A', 'B', 'B'] },
      { action: 'snapshot' },
    ],
  })
  assert.equal(result.status, 'failed')
  assert.equal(result.error.step, 2)
  assert.deepEqual(result.error.actual, ['A', 'B', 'A'])
  assert.equal(result.observations.length, 1)
  assert.equal(result.finalSnapshot.title, 'Experiment fixture')
})

test('prevents cross-origin requests and redirects, including another loopback port', async () => {
  const result = await runExperiment({
    url: `${targetUrl}/blocked-resource`,
    outDir: join(folder, 'blocked'),
    steps: [{ action: 'navigate', url: '/external-redirect' }],
  })
  assert.equal(result.status, 'error')
  assert.equal(result.error.step, 1)
  assert.equal(siblingRequests, 0)
  assert.ok(result.logs.some((event) => event.type === 'blocked-request'))
  assert.ok(result.logs.some((event) => event.type === 'blocked-redirect'))
})

test('observes API redirect status and stops before following it', async () => {
  const result = await runExperiment({
    url: targetUrl,
    outDir: join(folder, 'api-redirect'),
    steps: [{ action: 'api', url: '/external-redirect' }],
  })
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
  assert.deepEqual(result.observations[0].value, { status: 302, body: null })
  assert.equal(siblingRequests, 0)
})

test('rejects an external initial URL and treats malformed assertions as execution errors', async () => {
  const rejected = await runExperiment({ url: 'https://example.com/' })
  assert.equal(rejected.status, 'error')
  assert.equal(rejected.error.action, 'setup')
  const malformed = await runExperiment({
    url: targetUrl,
    outDir: join(folder, 'malformed'),
    steps: [{ action: 'assert', actual: { ref: 'missing' }, operator: 'equals', expected: null }],
  })
  assert.equal(malformed.status, 'error')
  assert.match(malformed.error.message, /Unknown observation reference/)
})
