/**
 * Screen stylesheet of the dashboard. It is dark by request of the QA team, who read it next to
 * the browser DevTools and the editor. The printed ticket keeps its own light stylesheet.
 */
const colors = `:root{color-scheme:dark;
--fundo:#0f1416;--superficie:#161d20;--elevada:#1b2428;--ativa:#222c30;--texto:#eaf0f0;--suave:#a3b2b6;--linha:#2a3539;--borda:#435157;
--link:#7cc4ff;--bom:#5fd6b4;--atencao:#f2b75c;--ruim:#f28b82;--sobre-link:#08202f;--mais:#12352b;--menos:#3d1f22}`

const base = `
*{box-sizing:border-box}
html{scrollbar-color:var(--borda) var(--fundo)}
body{margin:0;background:var(--fundo);color:var(--texto);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:break-word}
h1,h2,h3{line-height:1.25;text-wrap:balance;margin:0;font-weight:600}
h1{font-size:2.1rem;letter-spacing:-.02em}
h2{font-size:1.35rem;margin-bottom:8px}
h3{font-size:1rem;margin:22px 0 8px}
p,ul,ol{max-width:70ch;margin:0 0 12px;text-wrap:pretty}
ul,ol{padding-left:1.3em}
li{margin-bottom:6px}
a{color:var(--link);text-underline-offset:3px}
a:hover{color:#b3ddff}
a:focus-visible,summary:focus-visible,.rolagem:focus-visible{outline:2px solid var(--link);outline-offset:3px;border-radius:4px}
::selection{background:#25506e;color:#fff}
code,pre{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:.85em}
code{color:var(--suave);overflow-wrap:anywhere}
pre{background:var(--superficie);border:1px solid var(--linha);border-radius:8px;padding:14px 18px;margin:0 0 8px;white-space:pre-wrap;overflow-wrap:anywhere}
img{max-width:100%;height:auto}
.suave{color:var(--suave)}
.pequeno{font-size:.9rem}
.nota{display:block;margin-top:4px;color:var(--suave);font-size:.875rem;font-weight:400}
.linha{display:block}
.linha+.linha{margin-top:6px}
`

const views = `
.barra{border-bottom:1px solid var(--linha)}
.barra>div{max-width:1200px;margin:0 auto;padding:10px clamp(16px,4vw,40px);display:flex;flex-wrap:wrap;gap:8px 28px;align-items:center}
.barra strong{font-size:.95rem}
.abas{display:flex;flex-wrap:wrap;gap:4px}
.abas a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:8px;text-decoration:none;font-size:.95rem;color:var(--suave)}
.abas a:hover{color:var(--texto);background:var(--elevada)}
main{max-width:1200px;margin:0 auto;padding:44px clamp(16px,4vw,40px) 72px}
.vista{display:none;scroll-margin-top:100vh}
.vista:target,.vista:has(:target),main:not(:has(:target))>#vista-geral{display:block}
body:not(:has(.vista:target)) .abas a[href="#vista-geral"],
body:has(#vista-geral:target) .abas a[href="#vista-geral"],
body:has(#vista-analise:target) .abas a[href="#vista-analise"],
body:has(.detalhe:target) .abas a[href="#vista-analise"],
body:has(#vista-prints:target) .abas a[href="#vista-prints"]{background:var(--ativa);color:var(--texto);font-weight:600}
header h1{margin-bottom:10px}
.chamada{color:var(--suave);font-size:1.1rem}
section,.vista>.rolagem,.lado{margin-top:48px}
.vista>header+.rolagem{margin-top:28px}
.voltar{display:inline-block;padding:6px 0;font-size:.95rem;margin-bottom:8px}
.topo{display:flex;flex-wrap:wrap;gap:20px 40px;align-items:flex-end;justify-content:space-between}
.topo>div{flex:1 1 520px;min-width:0}
.meta{display:flex;flex-wrap:wrap;gap:6px 22px;align-items:center;max-width:none;margin:0;font-size:.95rem}
.chamado{display:flex;flex-wrap:wrap;gap:10px;margin:0;max-width:none}
.botao{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:8px;border:1px solid var(--borda);color:var(--texto);text-decoration:none;font-weight:600;font-size:.95rem}
.botao:hover{background:var(--ativa);color:var(--texto)}
.botao.principal{background:var(--link);border-color:var(--link);color:var(--sobre-link)}
.botao.principal:hover{background:#b3ddff;color:var(--sobre-link)}
.lado{display:flex;flex-wrap:wrap;gap:36px 48px;margin-top:36px}
.lado>div{flex:1 1 360px;min-width:0}
.lado>div+div{flex:1.35 1 440px}
.lado h2{font-size:1.2rem}
.lado p+h2{margin-top:28px}
.numeros{display:flex;flex-wrap:wrap;gap:20px 56px;align-items:flex-end;padding:26px 28px;margin-top:18px;background:var(--superficie);border:1px solid var(--linha);border-radius:12px}
.numeros div{display:flex;flex-direction:column;gap:2px}
.numeros strong{font-size:2.5rem;line-height:1.15;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.numeros strong.frase{font-size:1.15rem;line-height:1.4;letter-spacing:0;max-width:40ch}
figure{margin:24px 0 0}
figcaption{margin-bottom:8px}
figure img{display:block;width:100%;border:1px solid var(--linha);border-radius:8px}
`

const tables = `
.rolagem{overflow-x:auto;margin-bottom:14px;border-radius:12px;
background:linear-gradient(90deg,transparent,var(--superficie) 50%) right/48px 100% no-repeat local,linear-gradient(270deg,rgba(124,196,255,.45),transparent) right/18px 100% no-repeat scroll,var(--superficie)}
.estreito{display:none}
table{width:100%;border-collapse:separate;border-spacing:0;overflow:clip;border:1px solid var(--linha);border-radius:12px;font-size:.95rem;font-variant-numeric:tabular-nums;margin:0}
table.media{min-width:520px}
table.larga{min-width:680px}
table.enorme{min-width:940px}
th,td{text-align:left;vertical-align:top;padding:14px 18px;border-bottom:1px solid var(--linha);font-weight:400}
thead th{font-size:.875rem;font-weight:500;color:var(--suave);padding-block:12px}
tbody th{font-weight:500}
tbody th a{font-weight:600}
tbody th code{display:block;margin-top:4px;font-weight:400}
tbody tr:last-child>*{border-bottom:0}
tbody tr:hover>*{background:var(--elevada)}
.num{text-align:right}
td.num{white-space:nowrap}
table.larga thead th:first-child{width:27%}
.marca+.nota{white-space:nowrap}
td.num .nota{text-align:right}
.par{display:inline-flex;flex-direction:column;align-items:flex-end;white-space:nowrap}
.tempo{font-size:1.2rem;font-weight:600;white-space:nowrap}
.ganho{color:var(--bom)}
.marca{display:inline-flex;align-items:center;gap:8px;font-weight:500;white-space:nowrap}
.marca svg{flex:none;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.marca.bom{color:var(--bom)}
.marca.atencao{color:var(--atencao)}
.marca.ruim{color:var(--ruim)}
.marca.neutro{color:var(--suave)}
details{border-top:1px solid var(--linha)}
details:last-of-type{border-bottom:1px solid var(--linha)}
summary{cursor:pointer;font-weight:500;padding:14px 2px}
details[open]>summary{margin-bottom:8px}
.rolagem+details{margin-top:18px}
td details,td details:last-of-type,th details,th details:last-of-type{border:0}
th summary,td summary{color:var(--link);padding:4px 0}
.diff span{display:block}
.diff .mais{background:var(--mais)}
.diff .menos{background:var(--menos)}
`

const adapt = `
@media screen and (max-width:971px){
.estreito{display:block}
figure img{width:900px;max-width:none}
/* The box starts at the right, where the time and its circle are. */
figure .rolagem{direction:rtl}
figure img{direction:ltr}
}
@media screen and (max-width:640px){
table.larga.cartoes{min-width:0;display:block}
.cartoes thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.cartoes tbody,.cartoes tr,.cartoes tbody th{display:block}
.cartoes tr{padding:12px 16px;border-bottom:1px solid var(--linha)}
.cartoes tr:last-child{border-bottom:0}
.cartoes tbody th,.cartoes tbody td{border:0;padding:3px 0}
.cartoes tbody td{display:grid;grid-template-columns:5.5rem minmax(0,1fr);gap:10px;text-align:left;white-space:normal}
.cartoes td::before{content:attr(data-rotulo);color:var(--suave)}
.cartoes .tempo{white-space:normal}
}
@media (max-width:640px){
h1{font-size:2rem}
.numeros{flex-direction:column;align-items:flex-start}
main{padding-top:32px}
}
@media print{
:root{color-scheme:light;--fundo:#fff;--superficie:#fff;--elevada:#fff;--texto:#14191b;--suave:#4a575b;--linha:#cfd6d8;--link:#0b5c99;--bom:#0f6b52;--atencao:#7a5200;--ruim:#a32a2b;--borda:#8a9699}
*{overflow-wrap:anywhere}
body{font-size:10pt}
.abas,.voltar{display:none}
main{padding:0;max-width:none}
.vista{display:block;margin-bottom:32px}
.rolagem{overflow:visible;background:none}
.botao.principal{background:transparent;color:var(--texto);border-color:var(--borda)}
.marca,.tempo,.par,td.num,.marca+.nota{white-space:normal}
table.media,table.larga,table.enorme{min-width:0;font-size:8.5pt}
th,td{padding:5px 6px}
.nota{font-size:inherit}
tr,figure{break-inside:avoid}
details::details-content{content-visibility:visible;display:block}
}
`

export const panelStyle = colors + base + views + tables + adapt
