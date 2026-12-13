import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {sourceEvidence} from '../src/context/sources.mjs'

test('prioriza um caminho pertinente fora dos primeiros 80 sem ampliar o teto de leitura',async t=>{
  const root=await mkdtemp(join(tmpdir(),'qa-names-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const sources=[...Array.from({length:85},(_,i)=>'generic'+i+'.js'),'billingTotals.js']
  await Promise.all(sources.map(file=>writeFile(join(root,file),'export const total=0')))
  const gaps=[]
  const {provenance}=await sourceEvidence(root,{sources},new Set(['billing']),null,gaps)
  assert.equal(provenance.length,80)
  assert.equal(provenance[0].source,'billingTotals.js')
  assert.ok(gaps.some(g=>g.code==='source-limit'))
})
