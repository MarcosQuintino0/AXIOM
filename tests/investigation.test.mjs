import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { withRun, save } from '../src/core/store.mjs'
import { policy, experiment, close } from '../src/modules/investigation.mjs'
import { html } from '../src/modules/report.mjs'
import { main } from '../src/cli.mjs'
const m = {
  authorized: true,
  environment: 'lab',
  url: 'http://127.0.0.1:3211',
  mode: 'explore',
  prompt: '<script>',
  budget: { maxRuns: 2 },
}
const plan = {
  expected: 'A',
  hypothesis: 'B',
  alternative: 'D',
  source: 'E',
  steps: [{ action: 'snapshot' }],
}
const f = { ...plan, title: 'F', steps: '1. click', observed: 'G', impact: 'H', run: 'E1', replay: 'E2' }
const report = { summary: 'test', limitations: [], discarded: [], findings: [f] }
function folder(t) {
  const root = mkdtempSync(join(tmpdir(), 'qa-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), m)
  return root
}
test('leitura limitada à missão, com linhas e remoção de segredos',async t=>{
  const root=folder(t)
  save(join(root,'mission.json'),{...m,documents:['guide.md','../outside']})
  writeFileSync(join(root,'guide.md'),'skip\ntoken=abcde\n'+('x\n'.repeat(300)))
  const data=await main(root,['read','guide.md','2'])
  assert.equal(data.split('\n').length,120)
  assert.match(data,/^2 token=\[REDACTED\]/)
  for(const file of ['mission.json','../outside','.qa/state.json'])
    await assert.rejects(main(root,['read',file]),/fora da missão/)
})
test('o replay precisa reproduzir o mesmo passo e os mesmos valores, mesmo quando ambos os testes falham',async t=>{
  for (const changed of [{step:3},{actual:'outro'},{operator:'contains'},{expected:'mudou'}]) {
    const root=folder(t)
    const assertion={action:'assert',actual:{target:'output'},operator:'equals',expected:'A'}
    const run=(input,overrides={})=>withRun(root,'run',ctx=>experiment(ctx,input,async()=>({
      status:'failed',observations:[{step:1,action:'snapshot',value:{aria:'G'}}],
      error:{step:2,action:'assert',actual:'G',operator:'equals',expected:'A',...overrides}
    })))
    await run({...plan,steps:[...plan.steps,assertion,assertion]})
    await run({replay:'E1'},changed)
    await assert.rejects(withRun(root,'close',ctx=>close(ctx,report)),/outro passo ou com outro valor/)
    const reportWithCaveat=await withRun(root,'close',ctx=>close(ctx,{...report,
      findings:[{...f,replay:undefined}],limitations:['Repetição divergente']}))
    assert.equal(reportWithCaveat.findings[0].state,'divergência observada')
    assert.match(reportWithCaveat.limitations.at(-1),/E2 não confirmou a mesma falha de E1/)
  }
})
test('nega produção e destinos externos', () => {
  for (const override of [
    { authorized: false },
    { url: 'https://example.com' },
    { environment: 'prd' },
    { url: 'file:///x' },
    { mode: null },
  ]) {
    assert.throws(() => policy({ ...m, ...override }))
  }
})
test('retoma, reproduz, limita orçamento e fecha sem título HTML injetado', async (t) => {
  const root = folder(t)
  const run = (input) =>
    withRun(root, 'run', (ctx) => experiment(ctx, input, async () => ({
      status: 'failed',
      observations: [{ step: 1, action: 'snapshot', value: { aria: 'G' } }],
      error: { step: 2, action: 'assert', operator: 'equals', actual: 'G', expected: 'A' },
    })))
  await run({ ...plan, steps: [...plan.steps, { action: 'assert', actual: { target: 'output' }, operator: 'equals', expected: 'A' }] })
  await run({ replay: 'E1' })
  await assert.rejects(run(plan), /orçamento/)
  const r = await withRun(root, 'close', (ctx) => close(ctx, report))
  assert.equal(r.findings.length, 1)
  assert.ok(!html(r).includes('<script>'))
  await assert.rejects(
    withRun(root, 'close', (ctx) => close(ctx, report)),
    /encerrada/,
  )
})
test('recusa registros inventados, erros técnicos e alteração posterior', async (t) => {
  const root = folder(t),
    end = () =>
      withRun(root, 'close', (ctx) => close(ctx, { ...report, findings: [{ ...f, replay: undefined }] }))
  await assert.rejects(end(), /execução/)
  await withRun(root, 'run', (ctx) => experiment(ctx, plan, async () => ({ status: 'passed' })))
  writeFileSync(join(root, '.qa/E1/result.json'), '{}')
  await assert.rejects(end(), /alterada/)
  save(join(root, 'mission.json'), { ...m, prompt: 'outra' })
  await assert.rejects(end(), /mudou/)
})
test('erro técnico não permite relato', async (t) => {
  const root = folder(t)
  await withRun(root, 'run', (ctx) =>
    experiment(ctx, plan, async () => {
      throw Error('Timeout')
    }),
  )
  await assert.rejects(
    withRun(root, 'close', (ctx) => close(ctx, report)),
    /execução/,
  )
})
