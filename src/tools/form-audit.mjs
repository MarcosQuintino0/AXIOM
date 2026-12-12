import {inspect} from './inspect.mjs'

// Observable hints, not a conformance or defect verdict. Avoid collecting form data.
export async function formAudit(scope,timeout=4000){
  const selector='button,input:not([type=hidden]),select,textarea,label,output,h1,h2,h3,a[href],[role=button],[role=heading]'
  const nodes=scope.locator(selector)
  const total=await nodes.count()
  const start=Date.now(),signals=[],observations=[]
  for(let i=0;i<Math.min(total,60);i++){
    if(Date.now()-start>timeout*.85)break
    const node=nodes.nth(i)
    const meta=await node.evaluate(el=>({
      type:el.localName,interactive:el.matches('button,input,select,textarea,a[href],[role=button]'),
      text:el.matches('input,textarea,select')||!!el.textContent.trim(),
      large:parseFloat(getComputedStyle(el).fontSize)>=24||
        (parseFloat(getComputedStyle(el).fontSize)>=18.67&&Number(getComputedStyle(el).fontWeight)>=700),
      custom:el.matches('input[type=checkbox],input[type=radio],input[type=color],input[type=range]'),
      hidden:!!el.closest('[hidden],[aria-hidden=true],[inert]')}))
    const m=await inspect(node,timeout)
    const entry={position:i+1,type:meta.type,visible:m.visible,contrast:m.contrast,disabled:m.disabled}
    observations.push(entry)
    if(!m.visible||meta.hidden||m.disabled)continue
    const warn=(reason,measured)=>signals.push({position:i+1,type:meta.type,reason,measured})
    if(meta.text&&!meta.custom&&m.contrast!==null&&m.contrast<(meta.large?3:4.5))warn('contrast',m.contrast)
    if(meta.interactive&&!meta.custom&&m.centerReceivesPointer===false)warn('pointer',false)
    if(meta.text&&(m.clippedX||m.clippedY))warn('clipping',m.clippedX?'horizontal':'vertical')
    if(meta.interactive&&m.tabIndex<0)warn('keyboard',m.tabIndex)
  }
  return {total,examined:observations.length,truncated:total>observations.length,signals,observations}
}
