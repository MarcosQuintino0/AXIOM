import { coverageScript } from './design/coverage-script.js'
import { proofScript } from './design/proof-script.js'
import { detailScript } from './design/v2-detail-script.js'

/**
 * Applied before the first paint so the saved theme does not flash. The preferences stay in this
 * browser. An unknown value keeps the default: dark mode and the Azul palette.
 */
export const themeScript = `try{const root=document.documentElement,tone=localStorage.getItem('axiom-palette')
root.classList.toggle('light',localStorage.getItem('axiom')==='light')
if(['azul','lagoa','ambar','orquidea'].includes(tone))root.dataset.palette=tone}catch{}`

const preferences = `
const root=document.documentElement,theme=document.querySelector('#theme')
function keep(name,value){try{localStorage.setItem(name,value)}catch{}}
function showPreferences(){
 const light=root.classList.contains('light'),label=light?'Tema escuro':'Tema claro'
 theme.setAttribute('aria-label',label);theme.title=label
 for(const button of document.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String((button.dataset.mode==='light')===light))
 for(const button of document.querySelectorAll('[data-tone]'))button.setAttribute('aria-pressed',String(button.dataset.tone===root.dataset.palette))
}
function setMode(light){root.classList.toggle('light',light);keep('axiom',light?'light':'dark');showPreferences()}
showPreferences()
theme.onclick=()=>setMode(!root.classList.contains('light'))
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-mode],[data-tone]')
 if(!button)return
 if(button.dataset.mode)return setMode(button.dataset.mode==='light')
 root.dataset.palette=button.dataset.tone
 keep('axiom-palette',button.dataset.tone)
 showPreferences()
})
`

const drawer = `
const menu=document.querySelector('#menu'),side=document.querySelector('#side')
function expand(open){
 side.classList.toggle('open',open)
 menu.setAttribute('aria-expanded',String(open))
 if(open)side.querySelector('nav a').focus()
}
menu.onclick=()=>expand(!side.classList.contains('open'))
document.querySelector('#shade').onclick=()=>expand(false)
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&side.classList.contains('open')){expand(false);menu.focus()}})
`

/** One Tab stop for each automation. The arrows walk through its days. */
const calendar = `
const tip=document.createElement('div')
tip.id='tip';tip.hidden=true;tip.setAttribute('aria-hidden','true');document.body.append(tip)
function hint(day){
 tip.hidden=!day
 if(!day)return
 tip.textContent=day.getAttribute('aria-label')
 const box=day.getBoundingClientRect(),half=tip.offsetWidth/2
 tip.style.left=Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,box.left+box.width/2-half))+'px'
 tip.style.top=(box.top>50?box.top-tip.offsetHeight-6:box.bottom+6)+'px'
}
for(const name of ['mouseover','focusin'])document.addEventListener(name,event=>hint(event.target.closest?.('.v2-day')))
addEventListener('scroll',()=>hint(),{passive:true})
document.addEventListener('keydown',event=>{
 if(event.key==='Escape')hint()
 const day=event.target.closest?.('.v2-day')
 if(!day)return
 const days=[...day.parentElement.querySelectorAll('.v2-day')],at=days.indexOf(day)
 const next={ArrowLeft:at-1,ArrowRight:at+1,Home:0,End:days.length-1}[event.key]
 if(next===undefined)return
 event.preventDefault()
 const target=days[next]
 if(!target)return
 day.tabIndex=-1;target.tabIndex=0;target.focus()
})
`

const forms = `
document.querySelector('input[type=search]:not([name])')?.addEventListener('input',event=>{
 let found=0
 const wanted=event.target.value.toLowerCase().trim().replace(/^#/,'')
 for(const ticket of document.querySelectorAll('.ticket')){
 ticket.hidden=!ticket.textContent.toLowerCase().includes(wanted)
 if(!ticket.hidden)found++
 }
 document.querySelector('#missing').hidden=!!found
})
/** Forms with changes that were not sent. Sending one never forgets the changes of another. */
const unsaved=new Set(document.querySelectorAll('form[data-unsaved]'))
let sending
function touch(field){
 const owner=field.form??field
 unsaved.add(owner)
 if(sending===owner)sending=undefined
}
document.addEventListener('change',event=>{
 if(event.target.matches('select[data-go]')){event.target.form.requestSubmit();return}
 if(!event.target.matches('input[name=effort]'))return
 const link=document.querySelector('a[href*="view=mission-team"]')
 if(link){
 const url=new URL(link.href)
 url.searchParams.set('effort',event.target.value)
 link.href=url.href
 }
})
document.addEventListener('input',event=>{if(event.target.matches('textarea,.input'))touch(event.target)})
document.addEventListener('submit',event=>{if(!event.defaultPrevented)sending=event.target})
addEventListener('beforeunload',event=>{
 if(![...unsaved].some(owner=>owner!==sending))return
 // The person may stay, and then the form that was being sent is still unsaved.
 sending=undefined
 event.preventDefault()
})
addEventListener('pagehide',()=>{unsaved.delete(sending);sending=undefined})
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-copy]:not([data-saved])')
 if(!button)return
 const source=document.getElementById(button.dataset.copy)
 try{await navigator.clipboard.writeText(source.value??source.textContent);button.textContent='Copiado'}catch{button.textContent='Não foi possível copiar'}
})
`

const following = `
/** The counter of the menu is outside main, so it follows on its own. */
function followMenu(page){
 const now=side.querySelector('nav'),fresh=page.querySelector('#side nav')
 if(fresh&&fresh.innerHTML!==now.innerHTML&&!now.contains(document.activeElement))now.innerHTML=fresh.innerHTML
}
async function follow(){
 const main=document.querySelector('main')
 if(main.dataset.live!=='true')return
 try{
 const response=await fetch(location.href)
 const page=new DOMParser().parseFromString(await response.text(),'text/html'),next=page.querySelector('main')
 followMenu(page)
 // A choice may have drawn a newer page while this answer was on its way.
 if(!main.isConnected)return
 covBell(page)
 if(next&&followParts(main,next))return
 // A field of the map in use keeps its text. The next round brings the news.
 if(document.activeElement?.matches('.v2-cov input:not([type=checkbox]),.v2-cov select,.v2-cov textarea'))return
 // The end of the work can leave the same content, and then there is nothing else to follow.
 const unchanged=next&&covSame(main,next)
 if(unchanged)main.dataset.live=next.dataset.live
 if(next&&!unchanged){
 const active=document.activeElement
 const sent=form=>[form.elements.op?.value,form.elements.id?.value].join()
 const op=active?.form?.elements.op&&sent(active.form),address=main.contains(active)&&active.getAttribute('href')
 const same=part=>[...part.querySelectorAll('a')].filter(link=>link.getAttribute('href')===address)
 const position=address?same(main).indexOf(active):-1
 const opened=[...main.querySelectorAll('details[id][open]')].map(item=>item.id)
 const draft=next.querySelector('textarea')
 if(draft)draft.value=draft.textContent
 // A held page still follows the work, and stops with it.
 if(!covReplace(main,next)){main.dataset.live=next.dataset.live;return}
 hint()
 for(const id of opened){const item=document.getElementById(id);if(item)item.open=true}
 if(op)for(const form of next.querySelectorAll('form'))if(form.elements.op&&sent(form)===op)form.querySelector('button').focus({preventScroll:true})
 if(address)same(next)[position]?.focus({preventScroll:true})
 }
 }catch{main.dataset.live='false';const hint=document.createElement('p');hint.innerText='Atualização pausada. Recarregue a página para retomar.';main.prepend(hint)}finally{setTimeout(follow,650)}
}
setTimeout(follow,650)
`

/** Progressive enhancement: preferences, menu, calendar, filters and following what is running. */
export const script =
  preferences + drawer + calendar + forms + detailScript + proofScript + coverageScript + following
