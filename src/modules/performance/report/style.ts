const tokens = (values: string[]) =>
  [
    'fundo',
    'superficie',
    'texto',
    'suave',
    'linha',
    'antes',
    'depois',
    'bom',
    'atencao',
    'ruim',
    'mais',
    'menos',
    'codigo',
  ]
    .map((name, index) => `--${name}:${values[index]}`)
    .join(';')

const light = tokens([
  '#f6f7f8',
  '#ffffff',
  '#191b1e',
  '#55595f',
  '#d9dce0',
  '#85898f',
  '#1f6fca',
  '#0b6b1f',
  '#7a5200',
  '#b02a2b',
  '#e3f4e6',
  '#fbe7e7',
  '#f1f3f5',
])
const dark = tokens([
  '#111214',
  '#191a1d',
  '#ececee',
  '#a7abb1',
  '#33363b',
  '#777b82',
  '#3d93ef',
  '#5ccb6c',
  '#e3b341',
  '#f08584',
  '#14321b',
  '#3b1c1e',
  '#222428',
])

const base = `
*{box-sizing:border-box}
body{margin:0;background:var(--superficie);color:var(--texto);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:break-word}
h1,h2,h3{line-height:1.25;text-wrap:balance;margin:0 0 .5em}
h1{font-size:1.55rem}
h2{font-size:1.2rem;margin-top:2.2em;padding-bottom:.3em;border-bottom:1px solid var(--linha)}
h3{font-size:1rem;margin-top:1.6em}
p,ul,ol{max-width:72ch;margin:0 0 .8em}
a{color:var(--depois);text-underline-offset:2px}
a:focus-visible,summary:focus-visible{outline:2px solid var(--depois);outline-offset:2px}
::selection{background:var(--depois);color:#fff}
table{width:100%;border-collapse:collapse;margin:.4em 0 1.2em;font-size:.9rem}
th,td{text-align:left;vertical-align:top;padding:7px 10px 7px 0;border-bottom:1px solid var(--linha)}
th{font-weight:600;color:var(--suave)}
.num{text-align:right;font-variant-numeric:tabular-nums}
th:last-child,td:last-child{padding-right:0}
code,pre{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-size:.82rem}
code.sql{overflow-wrap:anywhere}
pre{background:var(--codigo);padding:10px 12px;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;margin:.4em 0 1.2em}
.diff span{display:block}
.diff .mais{background:var(--mais)}
.diff .menos{background:var(--menos)}
.diff .meta{color:var(--suave)}
.suave{color:var(--suave)}
.prova{display:block}
.situacao,.impacto{font-weight:600;white-space:nowrap}
.situacao::before{content:"";display:inline-block;width:.6em;height:.6em;border-radius:50%;margin-right:.4em;background:var(--suave)}
.situacao.comprovado::before{background:var(--bom)}
.situacao.promissor::before{background:var(--atencao)}
.situacao.descartado::before{background:var(--ruim)}
.situacao.hipotese::before{background:transparent;border:2px solid var(--suave)}
.impacto.impacto-confirmado{color:var(--ruim)}
.impacto.possivel-impacto{color:var(--atencao)}
.grafico{margin:.8em 0 1.4em;max-width:520px}
.grafico svg{display:block;width:100%;height:auto}
.grafico figcaption{margin-bottom:.5em}
.legenda{display:block;color:var(--suave);font-size:.85rem}
.chave{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 5px 0 0}
.legenda .chave+.chave{margin-left:14px}
.chave.antes{background:var(--antes)}
.chave.depois{background:var(--depois)}
.barra-antes{fill:var(--antes)}
.barra-depois{fill:var(--depois)}
.rotulo,.valor{fill:var(--texto);font-size:11.5px}
.nota{fill:var(--suave);font-size:10px}
.eixo{stroke:var(--suave);stroke-width:1}
img{max-width:100%;height:auto}
`

const panel = `
html{scroll-padding-top:56px}
body{background:var(--fundo)}
nav{position:sticky;top:0;z-index:1;display:flex;gap:20px;overflow-x:auto;white-space:nowrap;padding:12px max(16px,calc((100% - 1280px)/2 + 40px));background:var(--superficie);border-bottom:1px solid var(--linha);font-size:.9rem}
main{max-width:1280px;margin:0 auto;padding:28px 40px 56px;background:var(--superficie);min-height:100vh}
.conclusao{font-size:1.3rem;font-weight:600;max-width:60ch;margin-bottom:.8em}
.numeros{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 32px;margin:0 0 1.4em;padding:16px 0;border-block:1px solid var(--linha)}
.numeros div{display:flex;flex-direction:column}
.numeros dt{font-size:.9rem;font-weight:600;flex:1}
.numeros dd{margin:0;font-size:.85rem}
.numeros dd:first-of-type{font-size:2rem;font-weight:600;line-height:1.25;margin-top:4px}
.geral{margin:1.4em 0 2em}
.geral ul{list-style:none;padding:0;margin:.8em 0 0;max-width:none}
.geral li{display:grid;grid-template-columns:minmax(0,18rem) 2.5rem minmax(0,1fr);gap:4px 12px;align-items:center;padding:8px 0;border-bottom:1px solid var(--linha)}
.faixa{display:flex;align-items:center;gap:10px;margin:2px 0;font-size:.85rem;font-variant-numeric:tabular-nums}
.trilho{flex:1}
.trilho i{display:block;height:11px;min-width:2px;border-radius:0 4px 4px 0}
.trilho i.antes{background:var(--antes)}
.trilho i.depois{background:var(--depois)}
.medida{min-width:5.5rem}
.oculto{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.lado{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:0 40px;align-items:start}
summary{cursor:pointer;font-weight:600;margin:.6em 0}
td details summary{font-weight:400;color:var(--depois);margin:.3em 0}
.tabela-larga{overflow-x:auto}
@media (max-width:900px){
.lado{display:block}
.numeros{grid-template-columns:repeat(2,1fr)}
}
@media (max-width:640px){
main{padding:20px 16px 40px}
.geral li{display:block}
table,tbody,tr,td{display:block;width:100%}
thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
tr{border-bottom:1px solid var(--linha);padding:8px 0}
td{display:grid;grid-template-columns:minmax(6.5rem,38%) 1fr;gap:10px;border:0;padding:2px 0;text-align:left}
td[data-rotulo="Consulta"],td[data-rotulo="Consulta"]::before{display:block}
td.num{text-align:left}
td::before{content:attr(data-rotulo);color:var(--suave)}
}
`

const paper = `
body{font-size:10pt;line-height:1.42}
h1{font-size:17pt}
h2{font-size:12.5pt;margin-top:1.2em;break-after:avoid}
h3{font-size:11pt;margin-top:1.1em;break-after:avoid}
table{font-size:9pt}
thead{display:table-header-group}
tr,figure,li,p,.bloco{break-inside:avoid}
.junto,.evidencia:not(.longa){break-inside:avoid}
pre{font-size:8pt}
pre.diff span{break-inside:avoid}
figure img{display:block;width:88%;border:1px solid var(--linha);border-radius:4px}
figure{margin:.6em 0 1em}
figcaption{font-size:9pt;color:var(--suave)}
.grafico{max-width:420px}
.grafico figcaption{color:var(--texto)}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
`

/** Screen stylesheet of the dashboard: follows the system theme, `data-theme` overrides it. */
export const panelStyle = `:root{color-scheme:light;${light}}
@media screen and (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;${dark}}}
:root[data-theme="dark"]{color-scheme:dark;${dark}}
${base}${panel}`

/** Ticket stylesheet: always light, made for A4. */
export const paperStyle = `:root{color-scheme:light;${light}}${base}${paper}`

/** Wrap a body in a self-contained page; `title` and `body` must already be escaped. */
export function document(title: string, style: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${title}</title>
<style>${style}</style>
</head>
<body>
${body}
</body>
</html>
`
}
