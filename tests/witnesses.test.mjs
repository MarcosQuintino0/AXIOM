import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {save,digest} from '../src/core/store.mjs'
import {witnesses} from '../src/modules/witnesses.mjs'

test('digest ordena falhas por dependências, separa replays divergentes e valida a integridade',t=>{
  const dir=mkdtempSync(join(tmpdir(),'qa-witnesses-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const state={runs:[]}, ctx={state,dir}
  const add=(id,{actual=200,replayOf,extra=[],bad,constant}={})=>{
    mkdirSync(join(dir,id))
    const run={id,status:'failed',statement:'Cobrança',replayOf}
    const action={action:'api',saveAs:'res'}
    const steps=[action,...extra,{action:'assert',actual:constant?200:{ref:'res',path:['status']},operator:'equals',expected:409}]
    const result={observations:[{...action,step:1}],status:'failed',error:{action:'assert',step:steps.length,actual,expected:409,operator:'equals'}}
    if(bad)result.unsettledNetwork=[{}]
    for(const [name,obj] of Object.entries({plan:{steps},result})){
      const path=join(dir,id,name+'.json')
      save(path,obj)
      run[name+'Hash']=digest(readFileSync(path))
    }
    state.runs.push(run)
  }
  add('E1',{extra:[{action:'wait',ms:50}]})
  add('E2')
  add('E3',{replayOf:'E2'})
  add('E4',{replayOf:'E2',actual:201})
  add('E5',{constant:true})
  add('E6',{bad:true})
  const candidates=witnesses(ctx).candidates
  assert.deepEqual(candidates.map(c=>c.run),['E2','E3','E4','E1'])
  assert.equal(candidates.at(-1).intervening,1)
  assert.equal(candidates[1].identical,true)
  assert.equal(candidates[2].identical,false)
  save(join(dir,'E2/result.json'),{})
  assert.throws(()=>witnesses(ctx),/alterada/)
})
