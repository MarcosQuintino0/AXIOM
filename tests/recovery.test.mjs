import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectPending,runExperiment} from '../src/tools/browser.mjs'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const a=(actual,expected)=>({action:'assert',actual,expected,operator:'equals'})
const ref={ref:'a',path:['body','price']}
const request={action:'api',saveAs:'a'}
const plan={steps:[request,a(ref,100),a(ref,110),a(ref,120),a({target:'button'},'Pending'),{action:'click'},a(ref,110)]}
const result={status:'failed',error:{step:2,action:'assert'},observations:[{step:1,action:'api',saveAs:'a',value:{body:{price:110}}}]}
test('reanálise local separa sinais, lacunas e ações com efeitos',()=>{
  const before=structuredClone(result)
  assert.deepEqual(inspectPending(plan,result).map(x=>[x.step,x.pass]),[[3,true],[4,false]])
  assert.deepEqual(result,before)
  assert.deepEqual(inspectPending(plan,{...result,unsettledNetwork:['pending']}),[])
  assert.deepEqual(inspectPending(plan,{...result,observations:[]}),[])
  assert.deepEqual(inspectPending(plan,{...result,status:'error'}),[])
  assert.deepEqual(inspectPending({steps:[request,a(ref,1),a({ref:'missing'},12),a(1,2)]},result),[])
})
test('triagem visual identifica indícios, preserva campos privados e não classifica fundos complexos',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'qa-visibility-'))
  const server=createServer((req,res)=>res.writeHead(200,{'content-type':'text/html'}).end(
    '<body style="background:white"><form><label style="color:white">Nome</label><input value="never-store"><button tabindex="-1">OK</button></form><button disabled>Disabled</button><h2 style="background:linear-gradient(blue,red)">Texto</h2>'))
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close();rmSync(dir,{recursive:true,force:true})})
  await once(server,'listening')
  const r=await runExperiment({url:'http://127.0.0.1:'+server.address().port+'/',outDir:dir,steps:[
    {action:'formAudit',saveAs:'view'},a({ref:'view',path:['truncated']},false)
  ]})
  assert.equal(r.status,'passed')
  const x=r.observations[0].value
  assert.deepEqual(x.signals.map(s=>s.reason),['contrast','keyboard'])
  assert.equal(x.observations.at(-1).contrast,null)
  assert.ok(!JSON.stringify(x).includes('never-store'))
})
