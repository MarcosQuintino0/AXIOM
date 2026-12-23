/** App styles use the dark and light AXIOM palettes. */
export const styles = `
:root{color-scheme:dark;--bg:#0d1319;--ink:#f2f6fa;--panel:#161f27;--line:#2a3842;--muted:#a9b9c6;--accent:#70e5c5;--selected:#193633;--red:#ff968f;--alert:#3b262b;--gold:#f8c671;--rail:220px}
.light{color-scheme:light;--bg:#f4f7f6;--ink:#142c2d;--panel:white;--line:#dae5e3;--muted:#516869;--accent:#006953;--selected:#e5f7f1;--red:#ae3027;--alert:#fdefea;--gold:#835008}
*{box-sizing:border-box}body{font:500 14px/1.55 Inter,system-ui,sans-serif;margin:0 0 0 var(--rail);background:var(--bg);color:var(--ink);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
a{text-decoration:none;color:inherit}a:hover,.link{color:var(--accent)}a.link:hover{text-decoration:underline}
aside{position:fixed;inset:0 auto 0 0;width:var(--rail);background:#0a1116;color:#bdd0d2;padding:18px 14px;overflow:auto;z-index:2}
.brand{display:flex;align-items:center;color:#fff;gap:9px;font-size:24px;font-weight:650;letter-spacing:3px;margin:0 10px 28px}
aside strong,nav a,.stages a,.stages span{display:flex;align-items:center;gap:13px;border-radius:8px;padding:11px 13px;margin:4px 0}
aside strong{background:#193534;color:white;margin-bottom:28px;border:1px solid #3b4b56}
nav .selected,nav a:hover{background:#193534;color:#65e4c2}nav a:nth-child(7){margin-bottom:25px}svg{flex-shrink:0}
header,.row,.actions,.entry{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
header{padding:14px 3%;background:var(--panel);border-bottom:1px solid var(--line)}
header small{margin-left:auto}header button{padding:6px 11px}#menu{display:none}
main{max-width:1520px;margin:auto;padding:30px 3% 56px;display:grid;gap:20px}
h1,h2,h3,p,ol{margin:0}h1{font-size:32px;letter-spacing:-.04em;line-height:1.25;margin-bottom:6px}h2{font-size:20px;letter-spacing:-.03em;margin-bottom:15px}h3{font-size:16px}
.row,.entry{justify-content:space-between}.actions{gap:9px}.head small{font-size:14px}
small,p{display:block;color:var(--muted)}small{font-size:13px}p{line-height:1.65;margin:10px 0;max-width:75ch;white-space:pre-line}
section{background:var(--panel);padding:24px;border:1px solid var(--line);border-radius:13px;min-width:0}
section+section{margin-top:20px}.entry{padding:17px 0;border-top:1px solid var(--line);border-radius:0;flex-wrap:nowrap}
.entry small{margin-top:4px}a.entry:hover b{color:var(--accent)}.badge{flex:none;font-size:12px;font-weight:600;border-radius:7px;padding:5px 10px;background:var(--bg);color:var(--muted)}
.failed,.error{color:var(--red);background:var(--alert)}.passed,.success,.stages .selected{background:var(--selected);color:var(--accent)}.unknown,.paused,.interrupted{color:var(--gold)}
.matrix{display:flex;gap:4px;flex:1;max-width:50%;height:20px}.matrix i{border-radius:3px;flex:1;background:var(--muted)}i.success{background:#36b79d}i.failed{background:#ff817b}
.columns,.work,.split{display:grid;gap:20px;grid-template-columns:1.15fr 1fr;align-items:start}.columns section,.split>section{margin:0}
.work{grid-template-columns:250px minmax(0,1fr)}.split{grid-template-columns:minmax(0,1fr) minmax(315px,33%)}
.work>div,.split>div{min-width:0}.stages{padding:18px}.stages span{color:var(--muted)}.stages svg{color:var(--accent)}progress{width:100%;height:9px;accent-color:var(--accent)}
ol{padding-left:20px}li{margin:13px 0;padding-left:7px}li::marker{color:var(--accent);font-weight:700}hr,.bottom{border:none;border-top:1px solid var(--line);margin:20px 0 0;padding-top:18px}
button,.button,textarea,select,input{font:inherit;border-radius:8px;color:inherit;border:1px solid var(--line);background:var(--panel);padding:10px 14px}
textarea,input,select{width:100%;resize:vertical;background:var(--bg);margin:6px 0 18px}button,.button{cursor:pointer;font-weight:600}button:hover,.button:hover{border-color:var(--accent)}
.primary{color:#072724;background:#66e4c3;border-color:#66e4c3}.primary:hover{background:#84f3d3}.split .primary{width:100%}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}[hidden]{display:none}
.finding{padding-top:16px;border-top:1px solid var(--line);color:var(--ink);font-weight:650}.result{color:var(--ink)}.verdict{font-size:17px;font-weight:650;color:var(--ink)} textarea{white-space:pre-wrap}
@media(max-width:1020px){:root{--rail:0px}aside{display:none;width:223px;top:68px}#menu{display:block}aside.open{display:block}.columns{grid-template-columns:1fr}}
@media(max-width:740px){main{padding:22px 14px;gap:15px}section{padding:17px}h1{font-size:25px}.split,.work{grid-template-columns:minmax(0,1fr);gap:15px}.stages{display:grid;grid-template-columns:1fr 1fr;padding:10px}.stages h2,.stages progress{grid-column:1/-1}.stages h2{display:none}.stages a,.stages span{font-size:13px;gap:6px;padding:8px 5px}.suite{display:grid;grid-template-columns:1fr auto}.matrix{grid-column:1/-1;grid-row:2;max-width:none;height:14px}header{gap:8px}header>a{display:none}.head small{font-size:13px}.row{gap:10px}}
`
/** Progressive enhancement for filtering and following the active run. */
export const script = `
const root=document.documentElement,theme=document.querySelector('#theme')
function apply(light){
 root.classList.toggle('light',light)
 theme.textContent=light?'Tema escuro':'Tema claro'
}
apply(localStorage.getItem('axiom')==='light')
theme.onclick=()=>{apply(!root.classList.contains('light'));localStorage.setItem('axiom',root.className)}
document.querySelector('#menu').onclick=()=>document.querySelector('aside').classList.toggle('open')
document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelector('aside').classList.remove('open')})
document.querySelector('input[type=search]')?.addEventListener('input',event=>{
 let found=0
 for(const ticket of document.querySelectorAll('.ticket')){
 ticket.hidden=!ticket.textContent.toLowerCase().includes(event.target.value.toLowerCase().trim())
 if(!ticket.hidden)found++
 }
 document.querySelector('#missing').hidden=!!found
})
async function follow(){
 const main=document.querySelector('main')
 if(main.dataset.live!=='true')return
 try{
 const response=await fetch(location.href)
 const next=new DOMParser().parseFromString(await response.text(),'text/html').querySelector('main')
 if(next&&next.innerHTML!==main.innerHTML){
 const active=document.activeElement
 const op=active?.form?.elements.op.value
 const draft=next.querySelector('textarea')
 if(draft)draft.value=draft.textContent
 main.replaceWith(next)
 if(op)for(const form of next.querySelectorAll('form'))if(form.elements.op.value===op)form.querySelector('button').focus({preventScroll:true})
 }
 }catch{main.dataset.live='false';const hint=document.createElement('p');hint.innerText='Atualização pausada. Recarregue a página para retomar.';main.prepend(hint)}finally{setTimeout(follow,650)}
}
setTimeout(follow,650)
`
