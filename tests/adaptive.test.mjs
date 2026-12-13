import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {save,writeArtifact} from '../src/core/store.mjs'
import {main} from '../src/cli.mjs'
import {findLeads} from '../src/modules/leads.mjs'
import {strategy,followEffects} from '../src/modules/strategy.mjs'
import {expandSamples} from '../src/modules/samples.mjs'
import {collectRiskEvidence} from '../src/modules/planning.mjs'
import {validateOperationLinks} from '../src/modules/portfolio.mjs'

test('uma escrita ou recusa sugere uma segunda leitura, sem repetir a operação',()=>{
  const write={action:'api',method:'PATCH',saveAs:'write'}
  const get={action:'api',saveAs:'read'}
  const assertion=(ref,path)=>({action:'assert',actual:{ref,path},operator:'equals',expected:1})
  const probe=(steps,status=200)=>followEffects({steps},{status:'passed',
    observations:steps.map(({action,saveAs},i)=>({action,step:i+1,saveAs,value:{status}}))})
  assert.match(probe([write,assertion('write',['body','n'])]).action,/nova leitura/)
  assert.match(probe([write,get,assertion('read',['status'])],422).action,/recusa/)
  assert.equal(probe([write,get,assertion('read',['body','n'])]),undefined)
  assert.equal(probe([get,assertion('read',['body','n'])]),undefined)
})

test('a tabela identifica operação e risco por linha sem dar crédito a comparação pendente',()=>{
  const cases=[{body:{x:1},expected:2,risk:'R1',operation:'A'},{body:{x:2},expected:3,risk:'R2',operation:'B'},
    {body:{x:3},expected:4,risk:'R1',operation:'A'}]
  const samples={url:'/compute',path:['body','n'],sideEffectFree:true,cases}
  const input={risks:['R1','R2'],samples}
  const plan=expandSamples(input)
  assert.deepEqual(plan.operations,[{name:'A',steps:[1,3]},{name:'B',steps:[2]}])
  validateOperationLinks({state:{operations:[{name:'A'},{name:'B'}]}},plan)
  assert.deepEqual(collectRiskEvidence(plan,{status:'failed',error:{action:'assert',step:5},
    observations:[{action:'assert',step:4}]},{...plan,failureKey:'F'}),
    [{risk:'R1',step:4,outcome:'passed'},{risk:'R2',step:5,outcome:'failed',failureKey:'F'}])
  for (const invalid of [{operations:['A']},{riskChecks:[]},{risks:['R1']},
    {samples:{...samples,cases:[cases[0],{body:{},expected:1}]}}])
    assert.throws(()=>expandSamples({...input,...invalid}))
})

test('capacidade deixa reserva, respeita o tipo de missão e não sugere lotes em fluxos ou telas',()=>{
  const ctx={state:{runs:[{}]},mission:{mode:'explore'}}
  const stats={portfolio:{unprobed:2},left:{runs:7,steps:102}}
  const api={status:'passed',observations:[{action:'api'}]}
  assert.equal(strategy(ctx,stats,api).capacity,8)
  assert.equal(strategy(ctx,{...stats,flows:{total:1}},api).capacity,undefined)
  assert.equal(strategy(ctx,stats,{observations:[{action:'click'}]}).capacity,undefined)
  assert.equal(strategy(ctx,{...stats,left:{runs:1,steps:50}},api).phase,'confirm')
  assert.equal(strategy(ctx,stats,{status:'error'}).phase,'recover')
  assert.equal(strategy({...ctx,mission:{mode:'ticket'}},stats,api).phase,'reproduce')
  assert.equal(strategy(ctx,{left:{stop:true}},api),null)
})

test('uma repetição sugere retomar um risco grave sem ignorar controle, chamado ou última tentativa',()=>{
  const ctx={state:{runs:[{failureKey:'d'},{failureKey:'d',replayOf:'E1'}]},mission:{mode:'explore'}}
  const stats={left:{runs:3,steps:30},cases:[
    {id:'R1',status:'repeated'}, {id:'R2',priority:'high',status:'open',weight:30},
    {id:'R3',priority:'high',status:'open',weight:50}]}
  const result={status:'failed'}
  assert.match(strategy(ctx,stats,result).action,/controle.*R3/)
  assert.equal(strategy(ctx,{...stats,left:{runs:1,steps:20}},result).phase,'confirm')
  assert.equal(strategy({...ctx,mission:{mode:'ticket'}},stats,result).phase,'reproduce')
  assert.equal(strategy(ctx,stats,{status:'error'}).phase,'recover')
  assert.doesNotMatch(strategy(ctx,{...stats,flows:{}},result).action,/R3/)
})

test('duas divergências no mesmo risco sugerem outra regra, sem equiparar os sintomas',()=>{
  const ctx={state:{runs:[{id:'E1',failureKey:'a'},{id:'E2',failureKey:'b'}]},mission:{mode:'explore'}}
  const cases=[{id:'R1',status:'divergence',evidence:[{run:'E1',outcome:'failed'},{run:'E2',outcome:'failed'}]},
    {id:'R2',priority:'high',weight:30,status:'open'}]
  const action=()=>strategy(ctx,{left:{runs:3,steps:22},cases},{status:'failed'}).action
  assert.match(action(),/controle.*R2/)
  assert.doesNotMatch(action(),/repetida/)
  cases[0].evidence[1].run='E1'
  assert.doesNotMatch(action(),/R2/)
})

test('pistas só consultam fontes autorizadas e não expõem o texto da linha', async t=>{
  const root=mkdtempSync(join(tmpdir(),'qa-lead-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  writeArtifact(join(root,'total.js'),'// Math.round()\nreturn Math.round(privado)')
  writeArtifact(join(root,'saldo.js'),'return Math.floor(privado)')
  const ctx={root,mission:{sources:['total.js','../saldo.js','secret.js','arquivo-faltante.js']},
    state:{operations:[{name:'total'},{name:'saldo'}]}}
  const leads=await findLeads(ctx)
  assert.deepEqual(leads.map(x=>[x.operation,x.file,x.line]),[['total','total.js',2]])
  assert.doesNotMatch(JSON.stringify(leads),/privado/)
})

test('a decisão usa a revisão anterior e não atribui ao agente uma escolha automática',async t=>{
  const server=createServer((_,res)=>{res.setHeader('content-type','application/json');res.end('{"total":8,"saldo":2}')}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const root=mkdtempSync(join(tmpdir(),'qa-adaptive-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  save(join(root,'mission.json'),{url:'http://127.0.0.1:'+server.address().port,prompt:'Compra',environment:'lab',
    mode:'explore',authorized:true,budget:{maxRuns:3},sources:['total.js'],output:'compact'})
  writeArtifact(join(root,'total.js'),'return Math.round(x)')
  const send=(cmd,data)=>{
    const file=join(root,'arg.json')
    save(file,data)
    return main(root,[cmd,file])
  }
  const plan=await send('plan',{operations:['total','saldo'],risks:['total','saldo'].map(title=>({title,reason:title,priority:'high'}))})
  assert.equal(plan.leads[0].operation,'total')
  const run=(risk,name,expected,choice)=>send('run',{risks:[risk],hypothesis:name,expected:'contrato',alternative:'massa anterior',
    source:'manual',operations:[{name,steps:[1]}],choice,
    steps:[{action:'api',url:'/',saveAs:'dados'},{action:'assert',operator:'equals',actual:{ref:'dados',path:['body',name]},expected}]})
  const first=await run('R1','total',8)
  assert.equal(first.guidance.review.next.subject,'R2')
  assert.equal(first.guidance.review.next.kind,'untested-risk')
  assert.equal(first.guidance.lead.operation,'total')
  const choice={review:'V1',subject:'R2',reason:'Total observado, falta saldo',considered:['R1']}
  await assert.rejects(run('R2','saldo',2,{...choice,review:'V9'}),/revisão atual/)
  await assert.rejects(run('R2','saldo',2,{...choice,considered:[]}),/alternativa/)
  assert.equal((await send('map',{})).counts.decisions,0)
  const second=await run('R2','saldo',3,choice)
  assert.equal(second.id,'E2')
  assert.equal(second.guidance.review.next.kind,'divergence-to-isolate')
  assert.equal(second.guidance.review.next.subject,'E2')
  assert.equal(second.guidance.lead,undefined)
  const replay=await main(root,['replay','E2'])
  assert.equal(replay.guidance.review.next,null)
  const view=await send('map',{})
  assert.equal(view.counts.reviews,3)
  assert.equal(view.counts.decisions,1)
  assert.equal(view.decisions[0].appliedTo,'E2')
  assert.equal(view.reviews[1].throughDecision,'D1')
  assert.equal(view.reviews[2].totals['repeated-divergence'],1)
  await send('close',{summary:'testes',findings:[],discarded:[],limitations:['dúvida']})
  const html=readFileSync(join(root,'.qa','report.html'),'utf8')
  assert.match(html,/Total observado, falta saldo/)
  assert.match(html,/E1 passo 2/)
})
