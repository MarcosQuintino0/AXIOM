/**
 * Coverage map in the browser. Every action works without it: forms post, links open pages.
 *
 * - `form[data-soft]` posts and swaps `main`, keeping the scroll, the focus and the open details.
 * - `[data-pick]` sends the choice of one case. The requests go one at a time, in order.
 * - `form[data-find]` replaces only its results while the person types.
 * - `[data-dialog]` and `[data-zoom]` open the page or the picture in a dialog.
 */
export const coverageScript = `
const covPage=async(address,init)=>{
 const response=await fetch(address,init)
 if(!response.ok)throw new Error('unavailable')
 const page=new DOMParser().parseFromString(await response.text(),'text/html')
 return {page,address:response.url}
}
let covQueue=Promise.resolve(),covWaiting=0
function covToast(text,warn){
 document.querySelector('#v2-cov-toast')?.remove()
 const box=document.createElement('div')
 box.id='v2-cov-toast';box.setAttribute('role','status');if(warn)box.className='warn'
 document.body.append(box)
 box.textContent=text
 setTimeout(()=>box.remove(),4500)
}
function covPlace(form){
 const active=document.activeElement
 const {id,op,file,title}=form.elements
 return {id:id?.value,op:op?.value,file:file?.value,title:title?.value,pick:active?.dataset?.pick}
}
// A linked test changes places, so the focus goes to its new button or to the search of tests.
function covTest(main,{op,file,title}){
 if(op!=='coverage-link')return
 const own=[...main.querySelectorAll('form')].find(form=>form.elements.file?.value===file&&form.elements.title?.value===title)
 const button=own?.querySelector('button')
 return button?.checkVisibility()?button:main.querySelector('#coverage-links>summary')
}
function covFocus(main,place){
 const {id,op,pick}=place,moved=covTest(main,place)
 if(moved){moved.focus({preventScroll:true});moved.scrollIntoView({block:'nearest',behavior:'instant'});return}
 const forms=[...main.querySelectorAll('form')].filter(form=>form.elements.id?.value===id)
 const target=(pick&&main.querySelector('[data-pick="'+CSS.escape(pick)+'"]'))||
 forms.find(form=>form.elements.op?.value===op)?.querySelector('button')||
 (id&&forms[0]?.querySelector('button'))||main
 target.focus({preventScroll:true})
}
function covSwap(page,place){
 const main=document.querySelector('main'),next=page.querySelector('main')
 const box=next.querySelector('.notice'),opened=[...main.querySelectorAll('details[id][open]')].map(item=>item.id)
 if(box){covToast(box.innerText||box.textContent,box.matches('.tone-warn,.warn'));box.remove()}
 const top=scrollY
 main.replaceWith(next)
 for(const id of opened){const item=document.getElementById(id);if(item)item.open=true}
 scrollTo({top,behavior:'instant'})
 covFocus(next,place)
}
document.addEventListener('submit',event=>{
 const form=event.target
 if(!form.matches('form[data-soft]')||event.defaultPrevented)return
 event.preventDefault()
 const body=new URLSearchParams(new FormData(form)),place=covPlace(form)
 covWaiting++
 covQueue=covQueue.then(async()=>{
 try{
 const {page}=await covPage(form.getAttribute('action')||'./',{method:'POST',body})
 // Only the answer to the last choice is drawn, so a quick series never goes back in time.
 if(covWaiting===1)covSwap(page,place)
 }catch{covToast('Não foi possível salvar. Recarregue a página e tente de novo.',true)}finally{covWaiting--}
 })
},true)
document.addEventListener('change',event=>{if(event.target.matches('[data-pick]'))event.target.form.requestSubmit()})
let covTyping,covAsked=0
async function covFind(form){
 const query=new URLSearchParams(new FormData(form)),address='./?'+query,mine=++covAsked
 try{
 const {page}=await covPage(address)
 const old=document.getElementById(form.dataset.find),next=page.getElementById(form.dataset.find)
 if(mine!==covAsked||!old||!next)return
 old.replaceWith(next);history.replaceState(null,'',address)
 }catch{covToast('A busca não respondeu. Tente de novo.',true)}
}
document.addEventListener('input',event=>{
 const form=event.target.closest?.('form[data-find]')
 if(!form||!event.target.matches('input[type=search]'))return
 clearTimeout(covTyping);covTyping=setTimeout(()=>covFind(form),180)
})
document.addEventListener('submit',event=>{
 if(!event.target.matches('form[data-find]'))return
 event.preventDefault();clearTimeout(covTyping);covFind(event.target)
},true)
// The page may have been drawn again behind the dialog, with another link in the same place.
function covOpener(link){
 if(link.isConnected)return link
 return [...document.querySelectorAll('main a[data-dialog],main a[data-zoom]')].find(other=>other.dataset.dialog===link.dataset.dialog&&other.dataset.zoom===link.dataset.zoom)
}
function covDialog(title,kind,link){
 const box=document.createElement('dialog'),head=document.createElement('div'),name=document.createElement('h2'),close=document.createElement('button')
 box.className='v2-cov-dialog '+kind;box.setAttribute('aria-labelledby','v2-cov-dialog')
 head.className='v2-cov-dialog-head';name.id='v2-cov-dialog';name.textContent=title
 close.type='button';close.className='v2-btn v2-outline';close.textContent='Fechar';close.autofocus=true
 close.onclick=()=>box.close()
 head.append(name,close);box.append(head)
 box.addEventListener('click',event=>{
 if(event.target!==box)return
 const area=box.getBoundingClientRect()
 if(event.clientX<area.left||event.clientX>area.right||event.clientY<area.top||event.clientY>area.bottom)box.close()
 })
 box.addEventListener('close',()=>{box.remove();covOpener(link)?.focus({preventScroll:true})},{once:true})
 document.body.append(box);box.showModal()
 return box
}
async function covExplain(link){
 try{
 const {page}=await covPage(link.href),body=page.querySelector('[data-dialog-body]')
 // A second click while the page was loading must not leave one dialog under another.
 if(document.querySelector('dialog[open]'))return
 if(body)covDialog(link.dataset.dialog,'v2-cov-how',link).append(body)
 else location.href=link.href
 }catch{location.href=link.href}
}
function covZoom(link){
 const box=covDialog(link.dataset.zoom,'v2-cov-screen',link),pane=document.createElement('div'),grow=document.createElement('button')
 pane.className='v2-cov-full';pane.tabIndex=0;pane.setAttribute('aria-label','Foto da tela');pane.append(link.querySelector('.v2-cov-frame').cloneNode(true))
 grow.type='button';grow.className='v2-btn v2-outline';grow.textContent='Aproximar';grow.setAttribute('aria-pressed','false')
 grow.onclick=()=>{
 const large=box.classList.toggle('v2-cov-large')
 grow.setAttribute('aria-pressed',String(large));grow.textContent=large?'Ajustar':'Aproximar'
 const spot=pane.querySelector('.v2-cov-spot')
 if(large&&spot)spot.scrollIntoView({block:'center',inline:'center',behavior:'instant'})
 else pane.scrollTo((pane.scrollWidth-pane.clientWidth)/2,0)
 }
 box.append(pane,grow)
}
document.addEventListener('click',event=>{
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.button)return
 const link=event.target.closest?.('a[data-dialog],a[data-zoom]')
 if(!link)return
 event.preventDefault()
 if(link.dataset.zoom)covZoom(link)
 else covExplain(link)
})
`
