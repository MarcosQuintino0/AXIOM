import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {withRun,save} from '../src/core/store.mjs'
import {plan,remaining} from '../src/modules/planning.mjs'
import {team,orchestrate,pulse} from '../src/modules/team.mjs'
import {main} from '../src/cli.mjs'
import {evaluate} from '../src/modules/improve.mjs'
import {experiment,close} from '../src/modules/investigation.mjs'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'qa-team-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  save(join(root,'mission.json'),{mode:'explore',environment:'lab',authorized:true,url:'http://localhost:3456',
    prompt:'Conferir o registro',budget:{maxAgents:2,maxRuns:6,maxSteps:40,maxTokens:4000},
    pricing:{currency:'BRL',input:2,cached:1,output:10}})
  return root
}
const risks=[{title:'Duas sessões',area:'concorrência',priority:'high',reason:'Revisões'},
  {title:'Tela inicial',area:'interface',reason:'Dados'}]
const job=(id='R1')=>({hypothesis:'Valor preservado',source:'Manual',alternative:'Valor padrão',expected:'Sim',
  steps:[{action:'assert',actual:{target:'#'+id},operator:'equals',expected:'Sim'}]})
const runner=async()=>({status:'passed',observations:[{action:'assert',step:1,value:{actual:'Sim'}}]})
test('a primeira falha indica verificações pendentes e leituras posteriores não sustentam relatos',async t=>{
  const root=fixture(t)
  await withRun(root,'test',async ctx=>{
    const steps=[{action:'assert',actual:0,operator:'equals',expected:1},{action:'text',target:'#item'},...job().steps]
    const r=await experiment(ctx,{...job(),steps},async()=>({status:'failed',observations:[],error:{action:'assert',step:1}}))
    assert.deepEqual(r.uncheckedAssertions,[3])
    const finding={...job(),title:'Teste',run:r.id,observed:'0',steps:'Ler',impact:'Divergência'}
    assert.throws(()=>close(ctx,{summary:'Teste',findings:[finding],limitations:[],discarded:[]}),/sem observação/)
  })
  assert.deepEqual((await main(root,['digest','E1'])).uncheckedAssertions,[3])
})
test('especialistas planejam em paralelo e executam sob a cota global',async t=>{
  const root=fixture(t)
  await withRun(root,'test',async ctx=>{
    plan(ctx,{risks})
    assert.equal(pulse(ctx).available.length,2)
    let concurrent=0,peak=0
    const result=await orchestrate(ctx,{runner,propose:async task=>{
      assert.equal(task.tokens,2000)
      peak=Math.max(++concurrent,peak)
      await new Promise(ok=>setTimeout(ok,20))
      concurrent--
      return {usage:{input:200,cached:80,output:20},note:'Regra documentada',plan:job(task.risk)}
    }})
    assert.equal(peak,2)
    assert.equal(result.events.length,2)
    assert.equal(result.board.pending,0)
    assert.deepEqual(ctx.state.jobs.map(t=>t.effort),['xhigh','high'])
    assert.equal(result.board.left.tokens,3560)
  })
  const metrics=await main(root,['cost'])
  assert.equal(metrics.amount,1040/1e6)
  assert.equal(metrics.costPerIssue,null)
  assert.equal((await main(root,['digest','E1'])).verifiedAssertions,1)
  assert.ok((await main(root,['orient'])).length<(await main(root,['brief'])).length/2)
})
test('atribuições expiram, duplicatas não ganham cobertura e o orçamento de comparação reduz o saldo',async t=>{
  await withRun(fixture(t),'test',async ctx=>{
    plan(ctx,{risks})
    const a=await team(ctx,{action:'claim',agent:'qa1'})
    assert.match(a.limits, /somente leitura.*commit ou push.*autorização explícita/)
    await assert.rejects(team(ctx,{action:'claim',agent:'qa2',risk:a.risk}),/disponível/)
    ctx.state.jobs[0].until='2000-01-01'
    const b=await team(ctx,{action:'claim',agent:'qa2',risk:a.risk})
    const request={action:'execute',id:b.id,agent:'qa2',plan:job(),note:'Teste do campo'}
    await assert.rejects(team(ctx,{...request,agent:'qa1'},runner),/inválida/)
    await team(ctx,request,runner)
    const c=await team(ctx,{action:'claim',agent:'qa3'})
    assert.equal((await team(ctx,{...request,id:c.id,agent:'qa3'},runner)).status,'duplicate')
    assert.equal(pulse(ctx).pending,1)
    ctx.state.comparisons=[{runs:[{steps:38}]}]
    assert.equal(remaining(ctx).steps,1)
    await assert.rejects(experiment(ctx,{steps:[{},{}]},runner),/Limite/)
  })
})
test('cota excedida e falha do modelo interrompem a rodada sem enviar ações',async t=>{
  await withRun(fixture(t),'test',async ctx=>{
    plan(ctx,{risks})
    const res=await orchestrate(ctx,{runner,propose:async t=>{
      if(t.risk==='R1')throw Error('falha')
      return {usage:{input:2300,output:2},plan:job(),note:'controle'}
    }})
    assert.equal(ctx.state.runs.length,0)
    assert.equal(res.events.length,2)
    assert.equal(res.board.left.tokens,1698)
  })
})
function pairs(){
  return {baseline:'a'.repeat(64),candidate:'b'.repeat(64),cases:Array.from({length:10},(_,i)=>{
    const arm={detected:i<2?[]:['x'],blind:true,errors:0,falsePositives:0,tokens:100,durationMs:120}
    return {id:'c'+i,family:i%2?'a':'b',truth:i<2?[]:['x'],sameBudget:true,split:'holdout',independentReview:true,
      evidence:'parecer '+i,before:{...arm,session:'old'+i},after:{...arm,session:'new'+i,tokens:80}}
  })}
}
test('avaliação bloqueia perda de qualidade, amostra pequena e repetição de sessões',()=>{
  const input=pairs()
  assert.equal(evaluate(input).status,'eligible-for-review')
  input.cases[2].after.detected=[]
  assert.equal(evaluate(input).status,'blocked')
  input.cases.pop()
  assert.match(evaluate(input).reasons.join(),/insuficiente/)
  input.cases[1].before.session='old0'
  assert.throws(()=>evaluate(input),/Reutilização/)
})
test('aprendizado por incidente é auditável e não altera a skill',async t=>{
  const root=fixture(t)
  const call=(cmd,body)=>{
    const p=join(root,'input.json')
    save(p,body)
    return main(root,[cmd,p])
  }
  const skill=await main(root,['skill'])
  await call('close',{summary:'Sem evidência',limitations:['Sem massa'],discarded:[],findings:[]})
  const proposal=await call('learn',{external:'issue-1',observation:'Regra desconhecida',evidence:'contrato 4',category:'context'})
  assert.equal(proposal.status,'draft')
  const input={...pairs(),proposal:proposal.revision}
  assert.equal((await call('evaluate',input)).status,'eligible-for-review')
  await assert.rejects(call('evaluate',input),/registrada/)
  const file=join(root,'.qa/improvements.json')
  const log=JSON.parse(readFileSync(file))
  log[0].record.evidence='x'
  save(file,log)
  await assert.rejects(call('evaluate',input),/alterado/)
  assert.equal(await main(root,['skill']),skill)
})
