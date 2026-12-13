import {test} from 'node:test'
import assert from 'node:assert/strict'
import {expandSamples} from '../src/modules/samples.mjs'
import {experiment} from '../src/modules/investigation.mjs'
import {inspectPending} from '../src/tools/browser.mjs'
import {pendingCases} from '../src/modules/portfolio.mjs'
const cases=[{body:{x:3},expected:9},{body:{x:0},expected:0}]
const samples={sideEffectFree:true,url:'/compute',path:['body','value'],cases}
test('uma divergência posterior aponta sua entrada e uma referência já verificada da mesma operação',()=>{
  const rows=['A','B','B','A','B'].map((operation,index)=>({
    operation,risk:operation==='A'?'R1':'R2',body:{privateText:'privado',n:index},expected:index,
  }))
  const plan=expandSamples({risks:['R1','R2'],samples:{...samples,cases:rows}})
  const offline=[{step:9,pass:true},{step:10,pass:false}]
  const result={status:'failed',error:{step:8,action:'assert'},observations:[
    {step:6,action:'assert'}, {step:7,action:'assert'}]}
  const before=structuredClone(plan)
  assert.deepEqual(pendingCases(plan,result,offline),[{step:10,source:5,operation:'B',risk:'R2',reference:2}])
  assert.deepEqual(plan,before)
  assert.deepEqual(pendingCases({...plan,operations:[{name:'B'}]},result,offline),
    [{step:10,source:5,risk:'R2'}])
  assert.deepEqual(pendingCases(plan,{...result,observations:[]},offline),[{step:10,source:5,operation:'B',risk:'R2'}])
  assert.deepEqual(pendingCases({...plan,steps:plan.steps.slice(1)},result,offline),[])
  assert.deepEqual(pendingCases(plan,result,[]),[])
})
test('amostragem gera passos explícitos e preserva pistas de verificações não atingidas',()=>{
  const plan=expandSamples({samples,hypothesis:'Quadrado'})
  assert.equal(plan.steps.length,4)
  assert.deepEqual(plan.steps.map(x=>x.action),['api','api','assert','assert'])
  assert.deepEqual(plan.steps[1].body,{x:0})
  assert.equal(plan.steps[3].expected,0)
  const result={status:'failed',error:{step:3,action:'assert'},observations:[{step:2,action:'api',saveAs:'sample2',value:{body:{value:1}}}]}
  assert.equal(inspectPending(plan,result)[0].pass,false)
})
test('amostragem rejeita composição ambígua, caminhos externos e excesso de orçamento',async()=>{
  for(const bad of [{sideEffectFree:false},{method:'PUT'},{url:'//remote'},{url:'https://remote'},
    {url:'/\\remote'},{path:[]},{cases:[cases[0],cases[0]]},{cases:[cases[0],{body:{}}]}])
    assert.throws(()=>expandSamples({samples:{...samples,...bad}}))
  assert.throws(()=>expandSamples({samples,steps:[]}))
  let called=false
  const ctx={state:{opened:new Date().toISOString(),runs:[],candidates:[]},mission:{
    authorized:true,environment:'lab',mode:'explore',prompt:'Calcular',url:'http://127.0.0.1:3762',budget:{maxSteps:3}}}
  await assert.rejects(experiment(ctx,{samples},()=>{called=true}),/Limite de ações/)
  assert.equal(called,false)
})
