/** Additions to the dashboard stylesheet, used only when the mission has screen content. */
export const screenStyle = `
main:not(:has(:target))>.vista.padrao{display:block}
body:has(#vista-tela:target) .abas a[href="#vista-tela"],
body:has(.detalhe-tela:target) .abas a[href="#vista-tela"],
body:not(:has(.vista:target)):has(#vista-tela.padrao) .abas a[href="#vista-tela"]{background:var(--ativa);color:var(--texto);font-weight:600}
.barra-tempo{display:grid;grid-template-columns:4.5rem minmax(0,1fr) 5rem;gap:12px;align-items:center;margin-bottom:6px;font-variant-numeric:tabular-nums}
.barra-tempo strong{text-align:right;white-space:nowrap}
.trilho{display:flex;height:18px;background:var(--superficie);border-radius:4px;overflow:hidden}
.parte{display:block;height:100%}
.chave{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:8px}
.servidor{background:#56b4e9}
.executando{background:#cc79a7}
.baixando{background:#e69f00}
.outro{background:#8a9699}
.compacta{max-width:640px}
.compacta th,.compacta td{padding:6px 14px}
.medidas td .nota,.medidas td.num .nota{text-align:right}
@media screen and (min-width:641px){.medidas tbody th{white-space:nowrap}}
@media screen and (max-width:640px){.medidas td .nota,.medidas td.num .nota{text-align:left}}
@media print{.parte,.chave{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`
