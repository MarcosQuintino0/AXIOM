/**
 * Evidence pages: steps lead to their moment of the video, a file that does not open says so, and
 * the marked attachments are counted by type and execution. On a phone every
 * group starts closed, so the buttons that save are near. Only the saved text of a delivery is
 * copied, since saving is what protects it. Without it the pages still show and export everything.
 */
export const proofScript = `
const player=document.querySelector('#player')
document.addEventListener('click',event=>{
 const step=event.target.closest('[data-seek]')
 if(step&&player){
 player.currentTime=Number(step.dataset.seek)/1000
 player.scrollIntoView({block:'nearest'})
 player.play().catch(()=>{})
 }
 const all=event.target.closest('[data-check]')
 if(!all)return
 for(const box of document.querySelectorAll('.v2-attachment input:enabled')){
 const wanted=all.dataset.check==='all'||(all.dataset.check==='failed'&&!!box.closest('[data-failed]'))
 if(box.checked===wanted)continue
 box.checked=wanted
 touch(box)
 }
 countFiles()
})
player?.addEventListener('timeupdate',()=>{
 const steps=[...document.querySelectorAll('[data-seek]')],now=player.currentTime*1000+60
 const current=steps.findLast(step=>Number(step.dataset.seek)<=now)
 for(const step of steps)if(step===current)step.setAttribute('aria-current','true');else step.removeAttribute('aria-current')
})
function mediaFailed(media){
 const text=media.closest('.v2-stage').querySelector('.v2-media-failed')
 text.hidden=false
}
for(const media of document.querySelectorAll('.v2-stage video,.v2-stage img')){
 media.addEventListener('error',()=>mediaFailed(media))
 if(media.error||(media.complete&&!media.naturalWidth))mediaFailed(media)
}
function markedIn(place,group=''){return place.querySelectorAll(group+' .v2-attachment input:checked').length}
function countFiles(){
 const place=document.querySelector('#chosen')
 if(!place)return
 const count=markedIn(document)
 place.textContent=count===1?'1 anexo marcado':count+' anexos marcados'
 for(const item of document.querySelectorAll('[data-total]')){
 const total=markedIn(document,'[data-group='+item.dataset.total+']')
 item.textContent=total+' '+(total===1?item.dataset.one:item.dataset.many)
 }
 for(const item of document.querySelectorAll('[data-marked]'))item.textContent=markedIn(item.closest('details'))
}
addEventListener('pageshow',countFiles)
if(matchMedia('(max-width:750px)').matches)for(const group of document.querySelectorAll('#files details'))group.open=false
document.addEventListener('change',event=>{if(event.target.matches('.v2-attachment input')){touch(event.target);countFiles()}})
const copier=document.querySelector('[data-copy][data-saved]')
if(copier){
 const field=document.getElementById(copier.dataset.copy),note=document.querySelector('#copy-note'),reason=note.textContent
 const ready=()=>copier.dataset.saved==='yes'&&field.value===field.defaultValue
 const show=()=>{
 copier.disabled=!ready()
 note.textContent=copier.dataset.saved==='yes'&&!ready()?'Salve antes de copiar. O texto é conferido e protegido ao salvar.':reason
 }
 /** The server is asked again, because another tab may have changed the delivery. */
 const isCurrent=async text=>{
 const digest=field.form.elements.digest.value,response=await fetch(copier.dataset.source)
 const page=new DOMParser().parseFromString(await response.text(),'text/html'),saved=page.getElementById(field.id)
 return response.ok&&!!page.querySelector('[data-saved=yes]')&&saved?.defaultValue===text&&saved.form.elements.digest.value===digest
 }
 copier.addEventListener('click',async()=>{
 if(!ready())return show()
 const text=field.value
 let answer='Texto copiado.'
 try{
 if(await isCurrent(text))await navigator.clipboard.writeText(text)
 else answer='Nada foi copiado. A entrega mudou. Recarregue a página e confira o texto.'
 }catch{answer='Não foi possível copiar.'}
 if(ready())note.textContent=answer
 })
 field.addEventListener('input',show)
 addEventListener('pageshow',show)
}
`
