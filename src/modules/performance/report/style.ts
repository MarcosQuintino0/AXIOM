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
