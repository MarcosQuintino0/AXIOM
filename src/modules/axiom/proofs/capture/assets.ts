import { captionHeight, productColors as product } from './tokens.js'

/**
 * Look of the fictional product. It is on purpose different from the AXIOM panel, so that nobody
 * takes one for the other. The space at the top is reserved for the caption, because the controls of a video
 * player cover the bottom.
 */
export const styles = `
*{box-sizing:border-box}
html{scroll-padding-top:${captionHeight}px}
body{margin:0;background:${product.canvas};color:${product.text};font:15px/1.4 system-ui,sans-serif;padding-top:${captionHeight}px}
header{display:flex;align-items:center;gap:28px;height:44px;padding:0 32px;background:${product.brand};color:${product.onBrand}}
header strong{font-size:18px}header nav{display:flex;gap:18px;flex:1}
header a{color:${product.onBrand};text-decoration:none}header span{color:${product.onBrandMuted};font-size:13px}
main{max-width:1216px;margin:0 auto;padding:8px 32px}
h1{display:flex;align-items:center;gap:12px;margin:0 0 8px;font-size:22px}
h2{margin:0 0 6px;font-size:15px}
.card{background:${product.surface};border:1px solid ${product.border};border-radius:10px;padding:10px 18px;margin:0 0 10px}
.columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
.narrow{max-width:560px}.stack{display:grid;gap:12px}.stack h2{margin:0}
.facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 18px}
.facts div:nth-child(5){grid-column:span 2}.facts div:nth-child(6){grid-column:1/-1}
dt{color:${product.muted};font-size:13px}dd{margin:0;font-size:16px;font-weight:600;overflow-wrap:anywhere}
label{display:grid;gap:4px;color:${product.label};font-size:13px}
input{width:100%;height:38px;padding:0 10px;border:1px solid ${product.fieldBorder};border-radius:7px;background:${product.surface};color:inherit;font:15px system-ui,sans-serif}
input:focus,button:focus,a:focus{outline:3px solid ${product.focus};outline-offset:2px}
button,.button{display:inline-flex;align-items:center;justify-content:center;height:38px;padding:0 16px;border:0;border-radius:7px;background:${product.brand};color:${product.onBrand};font:600 14px system-ui,sans-serif;text-decoration:none;white-space:nowrap}
button.danger{background:${product.danger}}button:disabled{background:${product.disabled}}
.line{display:flex;align-items:end;gap:10px}.line label{flex:1}
.badge{padding:3px 12px;border-radius:99px;font-size:13px}
.badge.paid{background:${product.paidSurface};color:${product.paidText}}.badge.cancelled{background:${product.cancelledSurface};color:${product.cancelledText}}
.count{padding:0 8px;border-radius:99px;background:${product.divider};font-size:13px}
ul,ol{list-style:none;margin:0;padding:0}section p{margin:0;color:${product.muted}}
li{display:flex;gap:12px;padding:3px 0;border-top:1px solid ${product.divider}}li span{flex:1}
time{color:${product.muted};font-variant-numeric:tabular-nums}
#respostas{background:${product.surface};border:2px solid ${product.brand};border-radius:10px;padding:12px 18px;margin:0 0 12px}
#respostas[hidden]{display:none}#respostas ol{margin-bottom:10px}
#respostas li[data-estado=falhou]{color:${product.failure};font-weight:600}
.searches{display:grid;grid-template-columns:1fr 1fr;gap:24px}
table{width:100%;border-collapse:collapse}th,td{padding:8px 6px;border-top:1px solid ${product.divider};text-align:left}
th{color:${product.muted};font-size:13px}td a{color:${product.brand};font-weight:600}`

/** Sends each form to the local API. One click may send several requests at the same time. */
export const clientScript = `
const ticket=document.querySelector('meta[name=envio]').content
const box=document.querySelector('#respostas')
const read={
 centavos:text=>Number(text.replaceAll('.','').replace(',','')),
 parcelas:Number,
 data:text=>text.split('/').reverse().join('-'),
 observacao:String,
}
async function send(path,fields,index){
 const item=document.createElement('li')
 const tell=(state,text)=>{item.dataset.estado=state;item.textContent='Pedido '+(index+1)+' · '+text}
 tell('enviado','enviado, aguardando')
 box.querySelector('ol').append(item)
 try{
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({envio:ticket,pedido:index,campos:fields})})
  const answer=await response.json()
  tell(response.ok?'aceito':'falhou',answer.mensagem)
  return answer.venda
 }catch{tell('falhou','sem resposta')}
}
document.addEventListener('submit',async event=>{
 const form=event.target,path=form.dataset.acao
 if(!path)return
 event.preventDefault()
 const values=Object.fromEntries(new FormData(form)),count=Number(values.pedidos??1)
 delete values.pedidos
 const fields=Object.fromEntries(Object.entries(values).map(([name,text])=>[name,read[name](text)]))
 for(const button of document.querySelectorAll('button'))button.disabled=true
 box.querySelector('ol').replaceChildren()
 box.hidden=false
 const sales=await Promise.all(Array.from({length:count},(_,index)=>send(path,fields,index)))
 const sale=sales.find(Boolean)
 if(sale)box.querySelector('a').href='/vendas/'+encodeURIComponent(sale)
 box.dataset.pronto=sale?'sim':'falhou'
})`
