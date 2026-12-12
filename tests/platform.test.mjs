import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { main } from '../src/cli.mjs'
import { withRun, save, read } from '../src/core/store.mjs'
import { dispatch, expandMatrix } from '../src/modules/dispatch.mjs'
import { schedule, plan, account } from '../src/modules/planning.mjs'
import { close, experiment } from '../src/modules/investigation.mjs'
import { review } from '../src/modules/review.mjs'
import { recall, remember } from '../src/modules/library.mjs'
import { watch } from '../src/modules/dashboard.mjs'
import { release } from '../src/modules/release.mjs'

const mission={project:'exemplo',version:'a1',prompt:'Teste <script>alert(1)</script>',mode:'ticket',authorized:true,
  environment:'lab',url:'http://127.0.0.1:3000/',ticket:{id:'A-1',acceptanceCriteria:['Entrega íntegra']},
  budget:{maxAgents:2,maxTokens:500,maxRuns:9,maxSteps:35,maxMinutes:5}}
function fixture(t,values={}){
  const root=mkdtempSync(join(tmpdir(),'qa-platform-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  save(join(root,'mission.json'),{...mission,...values})
  return root
}
const input={risks:[
  {area:'API',title:'Validar os dados',reason:'contrato',priority:'high'},
  {area:'Tela',title:'Conferir o efeito na tela',reason:'consumidor',priority:'medium',after:['R2']},
  {area:'Tela',title:' Conferir O efeito na tela ',reason:'duplicata'},
]}
const testPlan=(id,step,more={})=>({risks:[id],hypothesis:'teste '+step,expected:'regra',source:'guia',alternative:'variação',
  steps:[{action:'assert',actual:{target:'#item'},operator:'equals',expected:step}],...more})
const runner=async({steps})=>({status:steps[0].expected===2?'failed':'passed',error:{action:'assert',step:1},observations:[{step:1,action:'assert'}]})

test('retomada mantém os índices e não repete automaticamente o item interrompido',async t=>{
  const root=fixture(t)
  const batch={plans:[testPlan('R2',2),testPlan('R1',4)]}
  await withRun(root,'test',async ctx=>{
    plan(ctx,input)
    await dispatch(ctx,batch,async()=>{throw Error('interrompido')})
  })
  await withRun(root,'resume',async ctx=>{
    await assert.rejects(dispatch(ctx,batch,runner),/resume/)
    await assert.rejects(dispatch(ctx,{plans:batch.plans.slice(1),resume:'B1'},runner),/mudou/)
    const result=await dispatch(ctx,{...batch,resume:'B1'},runner)
    assert.deepEqual(result.executed.map(r=>r.index),[1,2])
    assert.deepEqual(result.executed.map(r=>r.status),['error','passed'])
    await assert.rejects(dispatch(ctx,{...batch,resume:'B1'},runner),/pendentes/)
  })
})
test('recortes de critérios e de impacto são visíveis',async t=>{
  await withRun(fixture(t,{ticket:{acceptanceCriteria:Array.from({length:14},(_,i)=>'regra '+i)}}),'test',async ctx=>{
    ctx.state.analysis={changes:[],risks:Array.from({length:17},(_,i)=>({title:'risco '+i,reason:'afeta o cliente'}))}
    assert.deepEqual(plan(ctx,{}).omitted,{criteria:2,impact:1})
  })
})

test('reordena fila diante de falha real e não aciona investigação condicional sem indício',async t=>{
  for(const failing of [true,false]){
    const root=fixture(t)
    await withRun(root,'test',async ctx=>{
      const {cases,lanes}=plan(ctx,input)
      assert.equal(cases.length,3)
      assert.equal(lanes.length,2)
      assert.equal(lanes[0].steps+lanes[1].steps,35)
      const response=await dispatch(ctx,{plans:[testPlan('R2',failing?2:1),testPlan('R1',4),testPlan('R3',3,{when:'divergence'})]},runner)
      assert.deepEqual(response.executed.map(r=>r.index),failing?[1,3,2]:[1,2])
      assert.deepEqual(response.skipped,failing?[]:[3])
      assert.equal(schedule(ctx).cases[1].status,failing?'divergence':'checked')
      if(failing)assert.deepEqual(response.executed[1].triggered,['R2'])
      await assert.rejects(dispatch(ctx,{plans:[testPlan('R1',1),testPlan('R2',1)]},runner),/idênticos/)
    })
  }
})

test('preserva os tipos de cada exemplo da matriz e não aceita parâmetros ausentes',async t=>{
  const template=testPlan('R1',{param:'number'})
  const matrix={template,cases:[{number:1},{number:'1'},{number:0}]}
  assert.deepEqual(expandMatrix(matrix).map(p=>p.steps[0].expected),[1,'1',0])
  assert.throws(()=>expandMatrix({template,cases:[{}]}),/ausente/)
  assert.throws(()=>expandMatrix({template,cases:[{number:{ref:'x'}}]}),/escalares/)
  await withRun(fixture(t),'matrix',async ctx=>{
    plan(ctx,input)
    assert.equal((await dispatch(ctx,matrix,runner)).executed.length,3)
  })
})
test('asserção literal não comprova cobertura e divergências distintas não são replays',async t=>{
  await withRun(fixture(t),'test',async ctx=>{
    plan(ctx,input)
    const literal=testPlan('R1',1)
    literal.steps[0].actual=1
    await experiment(ctx,literal,runner)
    assert.equal(schedule(ctx).cases[0].status,'observed')
    const candidate=testPlan('R2',2)
    await experiment(ctx,candidate,runner)
    candidate.steps[0].actual.target='#other'
    await experiment(ctx,candidate,runner)
    assert.equal(schedule(ctx).cases[1].status,'divergence')
  })
})
test('respeita cota global com cache, interrupção técnica e retomada',async t=>{
  const root=fixture(t)
  await withRun(root,'test',async ctx=>{
    plan(ctx,input)
    const attempts=await dispatch(ctx,{plans:[testPlan('R2',2),testPlan('R1',4)]},async()=>{throw Error('setup')})
    assert.deepEqual(attempts.skipped,[2])
    assert.equal(schedule(ctx).cases[1].status,'blocked')
    account(ctx,{agent:'one',input:300,cached:270,output:20})
    account(ctx,{agent:'two',input:150,output:30})
    assert.throws(()=>account(ctx,{agent:'two',input:1,output:1}),/anterior/)
  })
  const result=await main(root,['next'])
  assert.equal(result.left.usage.uncachedAndOutput,230)
  assert.equal(result.next,null)
  await assert.rejects(withRun(root,'test',ctx=>experiment(ctx,testPlan('R1',1),runner)),/orçamento/)
})
test('memória tem aprovação, origem, escopo e revogação',async t=>{
  const root=fixture(t), other=fixture(t),previous=process.env.QA_MEMORY_DIR
  process.env.QA_MEMORY_DIR=join(root,'library')
  t.after(()=>{if(previous===undefined)delete process.env.QA_MEMORY_DIR;else process.env.QA_MEMORY_DIR=previous})
  const run=testPlan('R1',2)
  const decision={finding:'F1',verdict:'confirmed',reason:'efeito comprovado',reviewer:'ana',reproduction:'controle independente'}
  await withRun(root,'test',async ctx=>{
    plan(ctx,input)
    await experiment(ctx,run,runner)
    close(ctx,{summary:'teste',limitations:[],discarded:[],findings:[{...run,title:'Desvio',observed:'2',impact:'valor incorreto',steps:'abrir',run:'E1'}]})
    review(ctx,decision)
    const rule={finding:'F1',applies:'fluxo',rule:'Respeitar a unidade',source:'guia',version:'a1',expires:'2099-12-01'}
    remember(ctx,rule)
    assert.throws(()=>remember(ctx,{...rule,rule:'password = 12345'}),/sensíveis/)
  })
  assert.equal((await main(other,['recall','unidade'])).length,1)
  for(const diff of [{version:'a2'},{project:'outro'}])
    assert.deepEqual(await main(fixture(t,diff),['recall']),[])
  await assert.rejects(main(fixture(t,{blind:true}),['recall']),/cega/)
  await withRun(root,'test',ctx=>review(ctx,{...decision,verdict:'refuted'}))
  assert.deepEqual(await main(other,['recall']),[])
})

test('notas exigem referências reais e não promovem achados a correções',async t=>{
  await withRun(fixture(t),'test',ctx=>{
    ctx.state.analysis={changes:[{id:'C1',source:'form.ts',repository:'ui',status:'M'}],gaps:[]}
    assert.throws(()=>release(ctx,{entries:[{type:'fixed',changes:['inexistente'],text:'X'}]}),/alterações/)
    assert.throws(()=>release(ctx,{entries:[{type:'fixed',changes:['C1'],text:'X'}]}),/achado/)
    const out=release(ctx,{entries:[{type:'changed',text:'Tela <script> token=abc',changes:['C1']}]})
    const md=readFileSync(join(ctx.dir,'release.md'),'utf8')
    assert.equal(out.status,'draft')
    assert.ok(!md.includes('<script>')&&!md.includes('abc'))
    assert.ok(md.includes('form.ts'))
    assert.deepEqual(read(join(ctx.dir,'release.json')).entries,out.entries)
  })
})

test('painel privado acompanha mudanças e escapa entradas da missão',async t=>{
  const root=fixture(t)
  const saved=await main(root,['dashboard'])
  assert.ok(!readFileSync(saved.path,'utf8').includes('<script>'))
  const {url,server}=await watch(root)
  t.after(()=>server.close())
  assert.equal((await fetch(new URL('/',url))).status,404)
  assert.equal((await fetch(url,{method:'POST'})).status,404)
  const first=await (await fetch(url)).text()
  assert.match(first,/Nenhum risco formalizado/)
  await withRun(root,'test',ctx=>plan(ctx,input))
  assert.match(await (await fetch(url)).text(),/Validar os dados/)
  writeFileSync(join(root,'mission.json'),'{}')
  assert.equal((await fetch(url)).status,409)
})
