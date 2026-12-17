import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { feedback } from '../../scripts/engineering/feedback.js'

test('local commands separate observation from execution and reject incomplete requests', async () => {
  const saved: string[] = []
  const save = (name: string) => {
    saved.push(name)
  }
  const execute = async (_: string[], workers: number) => ({
    workers,
    cases: new Map([['sample', 'passed' as const]]),
    ms: 4,
  })
  for (const args of [
    ['lessons'],
    ['lessons', 'qa-planejar', 'plano'],
    ['shadow'],
    ['quick', '2'],
    ['arm', '1'],
    ['pilot', '2', '1'],
    ['all', '2', '1'],
  ]) {
    await feedback(args, save, execute)
  }
  assert.deepEqual(
    saved.map((name) => name.split('-')[0]),
    ['lessons', 'lessons', 'impact', 'quick', 'arm', 'pilot', 'all'],
  )
  const before = process.exitCode
  try {
    const failure = async (_: string[], workers: number) => ({
      workers,
      ms: 3,
      cases: new Map([['synthetic', 'disabled' as const]]),
    })
    const report = await feedback(['arm', '2'], save, failure)
    assert.equal(process.exitCode, 1)
    assert.ok('passed' in report && !report.passed)
  } finally {
    process.exitCode = before
  }
  await assert.rejects(feedback(['ci', 'x', '1']))
  await assert.rejects(feedback(['shadow', 'unexpected']))
  await assert.rejects(feedback(['unknown', '2', '1']))
})

test('isolated workers reject empty files, preparation errors, skips, crashes and interruption', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'qa-observe-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const files = [
    '',
    `import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
writeFileSync(join(tmpdir(),'setup-leftover'),'fixture')
throw new Error("setup failed")`,
    'process.exit(2)',
    'import test from "node:test"; test.skip("skipped",()=>{})',
    'import test from "node:test"; test("parent", async t=>{await t.test("nested",()=>{});await t.test("nested",()=>{})})',
    'import test from "node:test"; test("slow",async()=>new Promise(r=>setTimeout(r,10000)))',
  ].map((body, index) => {
    const path = join(folder, 'fixture-' + index + '.mjs')
    writeFileSync(path, body)
    return path
  })
  const marker = join(folder, 'unrelated')
  writeFileSync(marker, 'preserve')

  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const code = `
 import('${new URL('../../scripts/engineering/cases.ts', import.meta.url).href}').then(async ({measure})=>{
 const files=JSON.parse(process.argv[2])
 const {dirname}=await import('node:path')
 const root=dirname(files[0])
 for(const name of ['TMPDIR','TMP','TEMP'])process.env[name]=root
 const slow=files.pop()
 const result=await measure(files,2)
 const subset=await measure(['tests/unit/api-discovery.test.ts'],2)
 if(subset.cases.get('Unexpected pilot inventory')!=='failed')throw Error('Accepted a partial pilot')
 const serial=await measure([files[4]],1)
 if(serial.cases.size!==3||[...serial.cases.values()].some(value=>value!=='passed'))throw Error('Incomplete serial reference')
 let interrupted=false
 const signal=AbortSignal.timeout(300)
 try{await measure([slow],2,signal)}catch{interrupted=signal.aborted}
 console.log(JSON.stringify({rows:[...result.cases],interrupted}))
 })`
  const helper = join(folder, 'runner.mjs')
  writeFileSync(helper, code)
  const earlier = readdirSync(folder)
  const raw = execFileSync(process.execPath, ['--import', 'tsx', helper, JSON.stringify(files)], {
    encoding: 'utf8',
    env,
    stdio: 'pipe',
    timeout: 30000,
  })
  const result = JSON.parse(raw) as { rows: [string, string][]; interrupted: boolean }
  assert.equal(result.interrupted, true)
  assert.deepEqual(result.rows.map(([, value]) => value).sort(), [
    'disabled',
    'disabled',
    'failed',
    'failed',
    'passed',
    'passed',
    'passed',
  ])
  assert.ok(result.rows.some(([key]) => key.includes('["parent","nested"],2')))
  assert.equal(readFileSync(marker, 'utf8'), 'preserve')
  assert.deepEqual(readdirSync(folder), earlier)
})
