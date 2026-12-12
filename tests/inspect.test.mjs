import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runExperiment} from '../src/tools/browser.mjs'

test('mede foco, contraste de cores sólidas, recorte e obstrução sem inferir fundo complexo',async t=>{
  const outDir=mkdtempSync(join(tmpdir(),'qa-inspect-'))
  const server=createServer((req,res)=>res.writeHead(200,{'content-type':'text/html'}).end(
    '<style>body{background:white}button{color:black;background:white}p{width:20px;overflow:hidden;white-space:nowrap;background:linear-gradient(blue,red)}</style>'+
    '<input id="start"><button>Continuar</button><p>Texto comprido</p><div style="position:fixed;z-index:1;inset:0;opacity:0.7"></div>'))
  server.listen(0,'127.0.0.1')
  t.after(()=>{server.close();rmSync(outDir,{recursive:true,force:true})})
  await once(server,'listening')
  const x=await runExperiment({url:'http://127.0.0.1:'+server.address().port+'/',outDir,steps:[
    {action:'press',target:'#start',key:'Tab'},
    {action:'inspect',target:'button',saveAs:'button'},
    {action:'inspect',target:'p',saveAs:'title'},
    {action:'assert',actual:{ref:'button',path:['focus']},operator:'equals',expected:true}
  ]})
  assert.equal(x.status,'passed',JSON.stringify(x.error))
  const button=x.observations.find(o=>o.saveAs==='button').value
  const title=x.observations.find(o=>o.saveAs==='title').value
  assert.equal(button.contrast,21)
  assert.equal(button.centerReceivesPointer,false)
  assert.equal(title.clippedX,true)
  assert.equal(title.contrast,null)
})
