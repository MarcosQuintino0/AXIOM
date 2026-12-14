import test from 'node:test'
import assert from 'node:assert/strict'
import { integrate } from '../scripts/integrar.mjs'

const sha = 'a'.repeat(40)
const ok = (workflowName,name) => ({__typename:'CheckRun',workflowName,name,status:'COMPLETED',conclusion:'SUCCESS'})
const tests = ok('Qualidade','Testes')
const skills = ok('Contrato das skills','Skills')
const pr = { number:12,url:'https://github.com/MarcosQuintino0/QA-inteligence/pull/12',
  headRefName:'codex/feature/exemplo',headRefOid:sha,baseRefName:'develop',baseRefOid:'b'.repeat(40),
  isCrossRepository:false,mergeable:'MERGEABLE',isDraft:false,state:'OPEN',statusCheckRollup:[tests,skills] }

function mock(changes={},comparison='ahead',second={}) {
  let views=0
  const merges=[]
  function run(...args) {
    if(args[0]==='api')return comparison
    if(args[1]==='view')return JSON.stringify({...pr,...changes,...(views++ ? second : {}),...(merges.length ? {state:'MERGED'}:{})})
    if(args[1]==='merge')merges.push(args)
    else assert.fail(args)
  }
  return {run,merges}
}

test('simula por padrão e fixa o commit revisado ao integrar na develop',()=>{
  const {run,merges}=mock()
  integrate(['12',sha],run)
  assert.equal(merges.length,0)
  integrate(['12',sha,'--integrar'],run)
  assert.deepEqual(merges,[['pr','merge','12','--repo','MarcosQuintino0/QA-inteligence','--squash','--match-head-commit',sha]])
})

test('não integra outra origem, main, rascunho, pendências ou validação ambígua',()=>{
  for(const change of [{baseRefName:'main'},{isDraft:true},{state:'CLOSED'},{isCrossRepository:true},
    {headRefName:'main'},{number:13},{reviewDecision:'CHANGES_REQUESTED'},{mergeable:'CONFLICTING'},
    {statusCheckRollup:[]},{statusCheckRollup:[tests,tests,skills]},{statusCheckRollup:[tests]},
    {statusCheckRollup:[tests,{...skills,status:'IN_PROGRESS'}]},
    {statusCheckRollup:[{...tests,conclusion:'FAILURE'},skills]},
    {statusCheckRollup:[tests,skills,{state:'PENDING'}]}]){
    const {run,merges}=mock(change)
    assert.throws(()=>integrate(['12',sha,'--integrar'],run))
    assert.equal(merges.length,0)
  }
})

test('interrompe se a base avançou ou a revisão mudou antes da integração',()=>{
  for(const args of [[{},'diverged'],[{},'ahead',{headRefOid:'c'.repeat(40)}],
    [{},'ahead',{baseRefOid:'d'.repeat(40)}],[{},'ahead',{baseRefName:'main'}]]){
    const {run,merges}=mock(...args)
    assert.throws(()=>integrate(['12',sha,'--integrar'],run))
    assert.equal(merges.length,0)
  }
})
