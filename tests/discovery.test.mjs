import test from 'node:test'
import assert from 'node:assert/strict'
import {combinations} from '../src/modules/combinations.mjs'
import {coverageMap} from '../src/modules/coverage.mjs'
import {journey} from '../src/modules/flows.mjs'

const factors={state:['new','restored'],quantity:['small','limit'],mode:['direct','queued']}
const focus=Object.keys(factors)
test('sugere histórias alternativas sem afirmar que o estado é equivalente ou que o teste já rodou',()=>{
  const make=(risk,from,to,priority='high')=>({risk,from,to,priority,effects:[{attempts:[]}]})
  const edges=[make('R1','rascunho','em análise'),make('R2','EM ANÁLISE','liberado'),
    make('R3','rascunho','liberado'),make('R4','liberado','final')]
  assert.equal(journey({edges:edges.slice(0,2)}),undefined)
  const result=journey({edges})
  assert.deepEqual(result.via,['R1','R2'])
  assert.equal(result.direct,'R3')
  assert.equal(result.consumer,'R4')
  assert.equal(journey({edges,next:{role:'confirmation'}}),undefined)
  edges[0].effects[0].attempts.push({run:'E1',step:2,outcome:'passed'})
  edges[1].effects[0].attempts.push({run:'E1',step:4,outcome:'passed'})
  assert.equal(journey({edges}),undefined)
  edges[1].effects[0].attempts[0].outcome='pending'
  assert.equal(journey({edges}).direct,'R3')
  assert.equal(journey({edges:[make('R1','X','Y'),make('R2','Y','X')]}).kind,'return')
  assert.equal(journey({edges:[make('R1','X','X'),make('R2','X','Y')]}),undefined)
})
const tried=[[0,0,0],[1,1,0],[1,0,1],[0,1,1]].map(indexes=>
  Object.fromEntries(focus.map((k,i)=>[k,factors[k][indexes[i]]])))

test('uma interação de três decisões pode escapar mesmo com todos os pares previstos',()=>{
  assert.equal(combinations({factors,tried}).remainingPairs,0)
  const ctx={state:{runs:[]}}
  const x=coverageMap(ctx,{matrix:{factors,tried,focus,limit:4}})
  assert.equal(x.declaredTriples,4)
  assert.equal(x.feasibleTriples,8)
  assert.equal(x.remainingTriples,0)
  assert.deepEqual(x.suggestions.map(x=>x.gain),[0,0,0,0])
  assert(x.suggestions.some(x=>x.values.mode==='queued'&&x.values.state==='restored'&&x.values.quantity==='limit'))
  assert.deepEqual(ctx.state,{runs:[]})
  const union=[...tried,...x.suggestions.map(s=>s.values)]
  assert.equal(new Set(union.map(row=>JSON.stringify(row))).size,8)
  assert.deepEqual(combinations({factors,tried:union,focus}).suggestions,[])
})

test('um trio respeita incompatibilidades, orçamento e projeção sem contar um quarto fator duas vezes',()=>{
  const all={...factors,format:['a','b']}
  const exclude=[{state:'restored',quantity:'limit'}]
  const x=combinations({factors:all,focus,exclude,limit:3,
    tried:[{...tried[0],format:'a'},{...tried[0],format:'b'}]})
  assert.equal(x.feasibleTriples,6)
  assert.equal(x.declaredTriples,1)
  assert.equal(x.remainingTriples,2)
  assert.equal(x.suggestions.length,3)
  for(const s of x.suggestions){
    assert.equal(s.newTriple,true)
    assert(!(s.values.state==='restored'&&s.values.quantity==='limit'))
  }
  for (const invalid of [null,'a',['state','state','mode'],['state','mode'],['a','quantity','mode']])
    assert.throws(()=>combinations({factors,focus:invalid}),/três fatores/)
})
