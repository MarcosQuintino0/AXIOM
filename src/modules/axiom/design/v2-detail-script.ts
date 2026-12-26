/**
 * Refreshes an investigation by regions, so reading and writing are never interrupted.
 *
 * `followParts(main, next)` returns true when it took care of the new page. It returns false when
 * the page has no regions, and then the caller replaces the whole content. The guidance form is
 * outside every region, so its draft is never touched.
 *
 * `keepPlace` holds an open answer near the top, then the first text that survives the change.
 * An agent's task list above its answer can grow even when the agent's name stays the same.
 * The browser only follows text that was not replaced, so its own adjustment is off during the change.
 */
export const detailScript = `
function partsOf(root){return new Map([...root.querySelectorAll('[data-part]')].map(part=>[part.dataset.part,part]))}
function swapPart(old,part){
 const active=old.contains(document.activeElement)?document.activeElement:null
 const link=active?.getAttribute('href'),op=active?.form?.elements.op?.value
 const opened=[...old.querySelectorAll('details[id][open]')].map(item=>item.id)
 old.innerHTML=part.innerHTML
 for(const id of opened){const item=old.querySelector('#'+CSS.escape(id));if(item)item.open=true}
 if(link)[...old.querySelectorAll('a')].find(item=>item.getAttribute('href')===link)?.focus({preventScroll:true})
 else if(op)[...old.querySelectorAll('form')].find(item=>item.elements.op?.value===op)?.querySelector('button').focus({preventScroll:true})
}
function twinsOf(region,item){return [...region.querySelectorAll(item.tagName)].filter(other=>other.textContent===item.textContent)}
function placesOf(main){
 const scope=main.querySelector('.v2-wide .v2-stream')??main,places=[]
 for(const item of scope.querySelectorAll('h2,h3,p,pre,summary,strong,small,li')){
 const box=item.getBoundingClientRect(),region=item.closest('[data-part]')
 if(region&&box.height&&box.bottom>0&&box.top<innerHeight)places.push({item,region,top:box.top,index:twinsOf(region,item).indexOf(item)})
 }
 const reading=places.findIndex(({item,top})=>top<innerHeight/3&&item.matches('details[id][open] pre'))
 if(reading>0)places.unshift(...places.splice(reading,1))
 return places
}
function keepPlace(main,change){
 if(scrollY<=0)return change()
 const places=placesOf(main),root=document.documentElement
 root.style.overflowAnchor='none'
 change()
 for(const {item,region,top,index} of places){
 const box=(item.isConnected?item:twinsOf(region,item)[index])?.getBoundingClientRect()
 if(!box?.height)continue
 scrollBy({top:box.top-top,behavior:'instant'})
 break
 }
 root.style.overflowAnchor=''
}
function offerResult(){
 if(document.querySelector('#v2-ready'))return
 const box=document.createElement('div'),link=document.createElement('a')
 box.id='v2-ready';box.setAttribute('role','status')
 box.append('A investigação mudou de situação. ')
 link.href=location.href;link.textContent='Atualizar página';box.append(link)
 document.body.append(box)
}
function followParts(main,next){
 const current=partsOf(main),fresh=partsOf(next)
 if(!current.size)return false
 const selection=getSelection()
 if(selection&&!selection.isCollapsed&&main.contains(selection.anchorNode))return true
 const same=current.size===fresh.size&&[...current.keys()].every(name=>fresh.has(name))
 if(!same){
 const draft=[...main.querySelectorAll('textarea')].some(field=>field.value!==field.defaultValue)
 if(!draft&&scrollY<200)return false
 offerResult()
 return true
 }
 const changed=[...current].map(([name,old])=>[old,fresh.get(name)]).filter(([old,part])=>part.innerHTML!==old.innerHTML&&part.innerHTML!==old.seen)
 if(changed.length)keepPlace(main,()=>{for(const [old,part] of changed){old.seen=part.innerHTML;swapPart(old,part)}})
 main.dataset.live=next.dataset.live
 return true
}
`
