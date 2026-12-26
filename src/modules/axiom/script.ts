/** Applied before the first paint so the saved theme does not flash. */
export const themeScript = `try{document.documentElement.classList.toggle('light',localStorage.getItem('axiom')==='light')}catch{}`

/** Progressive enhancement: theme, menu, ticket filter and following the active run. */
export const script = `
const root=document.documentElement,theme=document.querySelector('#theme')
function apply(light){
 root.classList.toggle('light',light)
 theme.querySelector('span').textContent=light?'Tema escuro':'Tema claro'
}
apply(localStorage.getItem('axiom')==='light')
theme.onclick=()=>{apply(!root.classList.contains('light'));localStorage.setItem('axiom',root.className)}
const menu=document.querySelector('#menu'),side=document.querySelector('aside')
function expand(open){
 side.classList.toggle('open',open)
 menu.setAttribute('aria-expanded',String(open))
 if(open)side.querySelector('nav a').focus()
}
menu.onclick=()=>expand(!side.classList.contains('open'))
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&side.classList.contains('open')){expand(false);menu.focus()}})
document.querySelector('input[type=search]:not([name])')?.addEventListener('input',event=>{
 let found=0
 const wanted=event.target.value.toLowerCase().trim().replace(/^#/,'')
 for(const ticket of document.querySelectorAll('.ticket')){
 ticket.hidden=!ticket.textContent.toLowerCase().includes(wanted)
 if(!ticket.hidden)found++
 }
 document.querySelector('#missing').hidden=!!found
})
let dirty=false
document.addEventListener('change',event=>{
 if(!event.target.matches('input[name=effort]'))return
 const link=document.querySelector('a[href*="view=mission-team"]')
 if(link){
 const url=new URL(link.href)
 url.searchParams.set('effort',event.target.value)
 link.href=url.href
 }
})
document.addEventListener('input',event=>{if(event.target.matches('textarea,.input'))dirty=true})
document.addEventListener('submit',()=>{dirty=false})
addEventListener('beforeunload',event=>{if(dirty)event.preventDefault()})
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-copy]')
 if(!button)return
 const source=document.getElementById(button.dataset.copy)
 try{await navigator.clipboard.writeText(source.value??source.textContent);button.textContent='Copiado'}catch{button.textContent='Não foi possível copiar'}
})
async function follow(){
 const main=document.querySelector('main')
 if(main.dataset.live!=='true')return
 try{
 const response=await fetch(location.href)
 const next=new DOMParser().parseFromString(await response.text(),'text/html').querySelector('main')
 if(next&&next.innerHTML!==main.innerHTML){
 const active=document.activeElement
 const sent=form=>[form.elements.op?.value,form.elements.id?.value].join()
 const op=active?.form?.elements.op&&sent(active.form),address=main.contains(active)&&active.getAttribute('href')
 const same=part=>[...part.querySelectorAll('a')].filter(link=>link.getAttribute('href')===address)
 const position=address?same(main).indexOf(active):-1
 const draft=next.querySelector('textarea')
 if(draft)draft.value=draft.textContent
 main.replaceWith(next)
 if(op)for(const form of next.querySelectorAll('form'))if(form.elements.op&&sent(form)===op)form.querySelector('button').focus({preventScroll:true})
 if(address)same(next)[position]?.focus({preventScroll:true})
 }
 }catch{main.dataset.live='false';const hint=document.createElement('p');hint.innerText='Atualização pausada. Recarregue a página para retomar.';main.prepend(hint)}finally{setTimeout(follow,650)}
}
setTimeout(follow,650)
`
