/**
 * Coverage map in the browser. Every action works without it: forms post, links open pages.
 *
 * - `form[data-soft]` posts and swaps `main`, keeping the scroll, the focus and the open details.
 * - `[data-pick]` sends the choice of one case. The requests go one at a time, in order.
 * - `form[data-find]` replaces only its results while the person types. When another tab opened
 *   another version, the whole page is replaced, so that two versions are never mixed.
 * - `[data-dialog]` and `[data-zoom]` open the page or the picture in a dialog.
 * - What the person changed goes to the same form of the new page. The hidden fields tell the
 *   forms apart, so nothing goes to another case or version.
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
 setTimeout(()=>box.remove(),warn?12000:4500)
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
function covChanged(field){
 if(field.matches('[type=hidden],[data-pick]'))return false
 if(field.type==='checkbox')return field.checked!==field.defaultChecked
 if(!field.options)return field.value!==field.defaultValue
 const first=[...field.options].find(option=>option.defaultSelected)??field.options[0]
 return !!first&&!first.selected
}
function covForms(main){return [...main.querySelectorAll('.v2-cov form')]}
function covFields(form){return [...form.querySelectorAll('input,select,textarea')]}
function covKey(form){
 const hidden=covFields(form).filter(({type,name})=>type==='hidden'&&name!=='csrf').map(({name,value})=>[name,value])
 return JSON.stringify([form.dataset.shown,hidden])
}
function covTwin(next,form,field){
 const own=covForms(next).find(other=>covKey(other)===covKey(form))
 return own&&covFields(own).find(other=>other.name===field.name&&other.type===field.type&&(field.type!=='checkbox'||other.value===field.value))
}
// Opening a detail is not a change of the map, so it does not count.
function covSame(main,next){
 const plain=part=>{
 const copy=part.cloneNode(true)
 for(const item of copy.querySelectorAll('.v2-cov details[id]'))item.removeAttribute('open')
 return copy.innerHTML
 }
 return plain(main)===plain(next)
}
function covHold(){
 if(document.getElementById('v2-ready'))return
 const box=document.createElement('div'),link=document.createElement('a')
 box.id='v2-ready';box.setAttribute('role','status')
 box.append('O mapa mudou. O seu texto continua nesta página. ')
 link.href=location.href;link.textContent='Atualizar página';box.append(link)
 document.body.append(box)
}
// Draws the new page with what the person changed. A text without a place holds the page as it is.
function covReplace(main,next){
 const drafts=covForms(main).flatMap(form=>covFields(form).filter(covChanged).map(field=>({form,field,twin:covTwin(next,form,field)})))
 if(drafts.some(({field,twin})=>!twin&&field.matches('textarea,.input'))){covHold();return false}
 main.replaceWith(next)
 for(const {form,field,twin} of drafts){
 if(!twin)continue
 if(field.type==='checkbox')twin.checked=field.checked
 else if(!twin.options||[...twin.options].some(option=>option.value===field.value))twin.value=field.value
 if(unsaved.has(form))unsaved.add(twin.form)
 if(sending===form)sending=twin.form
 }
 // A form that left the page must not ask for confirmation later.
 for(const form of covForms(main))unsaved.delete(form)
 document.getElementById('v2-ready')?.remove()
 return true
}
// The alert is in the top line, outside main.
function covBell(page){
 const old=document.querySelector('.topbar .v2-cov-bell'),fresh=page.querySelector('.topbar .v2-cov-bell')
 if(old?.outerHTML===fresh?.outerHTML)return
 const focused=!!old&&old===document.activeElement
 old?.remove()
 if(fresh)theme.parentElement.prepend(fresh)
 if(focused)(fresh??theme).focus({preventScroll:true})
}
function covSwap(page,place){
 covBell(page)
 const main=document.querySelector('main'),next=page.querySelector('main')
 const box=next.querySelector('.notice'),opened=[...main.querySelectorAll('details[id][open]')].map(item=>item.id)
 const top=scrollY,text=box?.textContent,warn=box?.matches('.tone-warn,.warn')
 box?.remove()
 const drawn=covReplace(main,next)
 // The rest of a refusal talks about a page that was drawn again.
 if(text)covToast(drawn?text:text.split('. ')[0],warn)
 if(!drawn)return false
 for(const id of opened){const item=document.getElementById(id);if(item)item.open=true}
 scrollTo({top,behavior:'instant'})
 covFocus(next,place)
 return true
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
 if(mine!==covAsked||!form.isConnected)return
 const found=page.querySelector('form[data-find]')?.dataset
 const versionChanged=found?.shown!==form.dataset.shown
 if(versionChanged||found?.case!==form.dataset.case){
 if(!covSwap(page,{}))return
 history.replaceState(null,'',address)
 document.querySelector('form[data-find] input[type=search]')?.focus({preventScroll:true})
 return covToast(versionChanged?'Outra versão do mapa foi aberta. A página foi recarregada nela.':'O caso mudou. Confira a regra atual antes de vincular o teste.',true)
 }
 if(!old||!next)return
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
