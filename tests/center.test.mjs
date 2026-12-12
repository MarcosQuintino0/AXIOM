import { test } from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright'
import {main} from '../src/cli.mjs'
import {center} from '../src/modules/center.mjs'
import {save} from '../src/core/store.mjs'

test('central local isola sessões e confere pesquisa, atualização e layouts',async t=>{
  const root=mkdtempSync(join(tmpdir(),'center-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const sessions=['alfa','beta']
  for(const name of sessions){
    const path=join(root,name)
    mkdirSync(path)
    save(join(path,'mission.json'),{project:name,prompt:'Pedido <script>window.leak=1</script>',version:'1',authorized:true,environment:'lab',mode:'explore',url:'http://localhost:3123/'})
    await main(path,['status'])
  }
  await assert.rejects(center(root,{sessions:['../outside']}),/relativas/)
  const html=await center(root,{sessions:[...sessions,'alfa','inexistente']})
  const live=await center(root,{sessions,live:true})
  t.after(()=>live.server.close())
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  for(const width of [375,1280]){
    const page=await browser.newPage({viewport:{width,height:790}})
    await page.goto(pathToFileURL(html.path).href)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.equal(await page.evaluate(()=>window.leak),undefined)
    assert.equal(await page.locator('article').count(),3)
    await page.getByRole('searchbox').fill('beta')
    assert.equal(await page.locator('article:visible').count(),1)
    await page.locator('article:visible a').click()
    assert.match(page.url(),/beta\/.qa\/dashboard.html$/)
  }
  const page=await browser.newPage()
  await page.clock.install()
  await page.goto(live.url)
  await page.getByRole('combobox').selectOption('encerrada')
  assert.equal(await page.locator('article:visible').count(),0)
  const close=join(root,'end.json')
  save(close,{summary:'Encerrada',findings:[],discarded:[],limitations:[]})
  await main(join(root,'alfa'),['close',close])
  await page.clock.fastForward(8300)
  await page.locator('article:visible a').waitFor({timeout:4000})
  assert.equal(await page.locator('article:visible').count(),1)
  await page.locator('article:visible a').click()
  assert.match(page.url(),/\/0$/)
  assert.equal((await fetch(live.url+'/mission.json')).status,404)
})
