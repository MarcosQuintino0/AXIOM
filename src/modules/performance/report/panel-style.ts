/**
 * Screen stylesheet of the dashboard. It is dark by request of the QA team, who read it next to
 * the browser DevTools and the editor. The printed ticket keeps its own light stylesheet.
 */
const colors = `:root{color-scheme:dark;
--fundo:#0e1217;--superficie:#151a21;--elevada:#1c232c;--texto:#e9edf2;--suave:#a6b0bd;--linha:#2b343f;
--antes:#7f8a98;--depois:#55b4f5;--bom:#5fd08a;--atencao:#e8b84a;--ruim:#f28b82;
--mais:#133324;--menos:#3d1f22;--codigo:#10151b}`

const base = `
*{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:24px;scrollbar-color:var(--linha) var(--fundo)}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
body{margin:0;background:var(--fundo);color:var(--texto);font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:break-word}
h1,h2,h3{line-height:1.25;text-wrap:balance;margin:0}
h1{font-size:1.6rem;letter-spacing:-.01em}
h2{font-size:1.3rem}
h3{font-size:1rem;margin:28px 0 8px}
p,ul,ol{max-width:70ch;margin:0 0 12px}
ul,ol{padding-left:1.2em}
a{color:var(--depois);text-underline-offset:3px;text-decoration-thickness:1px}
a:hover{color:#8accfa}
a:focus-visible,summary:focus-visible{outline:2px solid var(--depois);outline-offset:3px;border-radius:3px}
::selection{background:#24577d;color:#fff}
code,pre{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:.86em}
code.sql{overflow-wrap:anywhere}
pre{background:var(--codigo);border:1px solid var(--linha);padding:12px 14px;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 16px}
.diff span{display:block}
.diff .mais{background:var(--mais)}
.diff .menos{background:var(--menos)}
.diff .meta,.suave{color:var(--suave)}
.prova{display:block}
img{max-width:100%;height:auto}
.oculto{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
`

const tables = `
table{width:100%;border-collapse:collapse;margin:0 0 16px;font-size:.92rem}
th,td{text-align:left;vertical-align:top;padding:10px 16px 10px 0;border-bottom:1px solid var(--linha)}
th{font-weight:600;color:var(--suave);font-size:.85rem}
th:last-child,td:last-child{padding-right:0}
tbody tr:last-child td{border-bottom:0}
.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.larga{overflow-x:auto}
.apis td{vertical-align:middle;padding-block:14px}
.apis tbody tr:hover{background:var(--elevada)}
.apis a{font-weight:600}
.apis td:first-child,.apis th:first-child{padding-left:16px}
.apis td:last-child,.apis th:last-child{padding-right:16px}
.barras{min-width:240px}
.barra{display:grid;grid-template-columns:minmax(0,1fr) 5.4rem;gap:10px;align-items:center;font-variant-numeric:tabular-nums;font-size:.88rem;line-height:1.5}
.barra i{display:block;height:8px;min-width:2px;border-radius:0 3px 3px 0}
.barra .antes{background:var(--antes)}
.barra .depois{background:var(--depois)}
.barra:first-child{color:var(--suave)}
.ganho{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
`

const status = `
.situacao,.impacto{font-weight:600;white-space:nowrap}
.situacao::before,nav a::before{content:"";display:inline-block;width:.55em;height:.55em;border-radius:50%;margin-right:.55em;background:var(--suave);flex:none}
.situacao.comprovado::before,nav .comprovado::before{background:var(--bom)}
.situacao.promissor::before,nav .promissor::before{background:var(--atencao)}
.situacao.descartado::before,nav .descartado::before{background:var(--ruim)}
.situacao.hipotese::before,nav .hipotese::before{background:transparent;box-shadow:inset 0 0 0 2px var(--suave)}
.impacto.impacto-confirmado{color:var(--ruim)}
.impacto.possivel-impacto{color:var(--atencao)}
.contagem{display:flex;flex-wrap:wrap;gap:6px 28px;list-style:none;padding:0;margin:14px 0 0;max-width:none}
`

const layout = `
.pagina{display:grid;grid-template-columns:272px minmax(0,1fr);min-height:100vh}
nav{position:sticky;top:0;height:100vh;overflow-y:auto;padding:28px 16px;background:var(--superficie);border-right:1px solid var(--linha);font-size:.92rem}
nav strong{display:block;padding:0 10px 14px}
nav ul{list-style:none;margin:0 0 18px;padding:0}
nav a{display:flex;align-items:baseline;padding:7px 10px;border-radius:6px;color:var(--texto);text-decoration:none;overflow-wrap:anywhere}
nav a:hover{background:var(--elevada);color:var(--texto)}
nav .plano::before{display:none}
main{padding:36px 48px 72px;max-width:1240px;width:100%}
.conclusao{font-size:1.1rem;margin:8px 0 0}
.quadro{background:var(--superficie);border:1px solid var(--linha);border-radius:8px;margin:28px 0 12px}
.quadro table{margin:0}
section{margin-top:64px;padding-top:28px;border-top:1px solid var(--linha)}
section>header{display:flex;flex-wrap:wrap;gap:8px 24px;justify-content:space-between;align-items:flex-start;margin-bottom:20px}
section>h2{margin-bottom:14px}
section>header p{margin:6px 0 0;max-width:none}
.chamado{display:flex;gap:16px;white-space:nowrap}
.lado{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 48px;align-items:start}
.lado h3:first-child{margin-top:0}
.telas{display:grid;grid-template-columns:minmax(0,1fr);max-width:920px;gap:20px;margin-top:8px}
.telas figure{margin:0}
.telas img{display:block;width:100%;border:1px solid var(--linha);border-radius:6px}
.telas figcaption{margin-top:8px;color:var(--suave);font-size:.88rem}
details{border-top:1px solid var(--linha)}
details:last-of-type{border-bottom:1px solid var(--linha)}
summary{cursor:pointer;font-weight:600;padding:12px 0}
summary:hover{color:var(--depois)}
summary::marker{color:var(--suave)}
details[open]>summary{margin-bottom:4px}
.tecnico{margin-top:28px}
td details,td details:last-of-type{border:0}
td summary{font-weight:400;color:var(--depois);padding:4px 0}
.manter{list-style:none;padding:0;max-width:none;margin:16px 0 0}
.manter li{display:grid;grid-template-columns:minmax(0,18rem) minmax(0,70ch);gap:4px 24px;padding:12px 0;border-bottom:1px solid var(--linha)}
`

const small = `
@media (max-width:1100px){.lado{display:block}.lado>div+div{margin-top:28px}}
@media (max-width:860px){
.pagina{display:block}
html{scroll-padding-top:64px}
nav{z-index:1;height:auto;display:flex;gap:4px;overflow-x:auto;padding:8px 12px;border-right:0;border-bottom:1px solid var(--linha);white-space:nowrap}
nav strong{display:none}
nav ul{display:flex;gap:4px;margin:0}
main{padding:24px 16px 48px}
section{margin-top:44px}
.manter li{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){
table,tbody,tr,td{display:block;width:100%}
thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
tr{border-bottom:1px solid var(--linha);padding:10px 0}
td{display:grid;grid-template-columns:minmax(6.5rem,36%) minmax(0,1fr);gap:10px;border:0;padding:3px 0;text-align:left}
td[data-rotulo="Consulta"],td[data-rotulo="Consulta"]::before{display:block}
td.num{text-align:left}
td>.prova{grid-column:2}
td::before{content:attr(data-rotulo);color:var(--suave)}
.apis td,.apis td:first-child,.apis td:last-child{padding:4px 16px}
.barras{min-width:0}
}
`

export const panelStyle = colors + base + tables + status + layout + small
