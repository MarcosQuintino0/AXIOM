// Measurements only, with no injected code from the mission. A transparent or complex
// background is not a solid colour; explicitly decline to estimate its contrast.
export async function inspect(locator,timeout){
  return locator.evaluate(el=>{
    const style=getComputedStyle(el)
    const box=el.getBoundingClientRect()
    const color=value=>{
      const parts=/^rgb\((\d+), (\d+), (\d+)\)$/.exec(value)
      return parts?.slice(1).map(Number)
    }
    const luminance=rgb=>rgb.reduce((sum,v,i)=>{
      const s=v/255
      return sum+[0.2126,0.7152,0.0722][i]*(s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4)
    },0)
    let background,complex=false,hidden=false
    for(let node=el;node;node=node.parentElement){
      const css=getComputedStyle(node)
      if(css.opacity==='0'||css.display==='none')hidden=true
      if(css.opacity!=='1'||css.filter!=='none'||css.mixBlendMode!=='normal')complex=true
      if(!background){
        if(css.backgroundImage!=='none')complex=true
        if(css.backgroundColor!=='rgba(0, 0, 0, 0)'){
          background=color(css.backgroundColor)
          if(!background)complex=true
        }
      }
    }
    const fg=color(style.color)
    let contrast=null
    if(!complex&&fg&&background){
      const [a,b]=[luminance(fg),luminance(background)].sort((a,b)=>a-b)
      contrast=Number(((b+.05)/(a+.05)).toFixed(3))
    }
    const visible=!hidden&&style.visibility==='visible'&&box.width>0&&box.height>0
    const x=box.x+box.width/2,y=box.y+box.height/2
    const over=document.elementFromPoint(x,y)
    const inView=x>=0&&x<innerWidth&&y>=0&&y<innerHeight
    return {visible,focus:document.activeElement===el,tabIndex:el.tabIndex,
      disabled:el.matches(':disabled,[aria-disabled="true"]'),fontPx:parseFloat(style.fontSize),contrast,
      width:box.width,height:box.height,centerReceivesPointer:inView?visible&&el.contains(over):null,
      clippedX:el.scrollWidth>el.clientWidth+1&&['hidden','clip'].includes(style.overflowX),
      clippedY:el.scrollHeight>el.clientHeight+1&&['hidden','clip'].includes(style.overflowY),
      outsideViewport:box.left<0||box.right>innerWidth||box.top<0||box.bottom>innerHeight}
  },undefined,{timeout})
}
