import { overviewStyle } from './style-overview.js'

/**
 * Colours by function, light and dark. The system preference is the default and the theme radios
 * replace it by changing only `color-scheme`, which every `light-dark()` value follows.
 */
const tokens = `
:root{color-scheme:light dark;
--bg:light-dark(#f5f7fa,#10131c);--panel:light-dark(#fff,#191e2b);--text:light-dark(#151d33,#f5f7ff);--muted:light-dark(#516079,#b0b9cd);
--line:light-dark(#e2e7ef,#2c3446);--control:light-dark(#76839b,#76839b);--action:light-dark(#354cd9,#a6b4ff);--action-hover:light-dark(#2639b0,#c3cdff);--on-action:light-dark(#fff,#10131c);
--selected:light-dark(#ebefff,#293456);--highlight:light-dark(#354bdb,#243881);--on-highlight:#fff;
--good:light-dark(#087356,#63e2bb);--good-soft:light-dark(#e1f7ef,#173e3b);--gap:light-dark(#a34d0b,#ffbe75);--gap-soft:light-dark(#fff0dd,#463426);
--bad:light-dark(#b42318,#ffaaa2);--bad-soft:light-dark(#fde8e6,#4a2528);--doubt:light-dark(#6b3fa0,#d0b8ff);--doubt-soft:light-dark(#f0e8fb,#382b4e);
--chart-proven:light-dark(#5067ea,#859aff);--chart-gap:light-dark(#f6b66f,#f4ac68);--chart-failed:light-dark(#d6453a,#ff7d73);--chart-doubt:light-dark(#9466cf,#b795f0);
--chart-idle:light-dark(#b3bbd2,#6b7590);--chart-declared:light-dark(#5b9fb3,#6fb5c8);--chart-quiet:light-dark(#d3d9e5,#465069);
--sans:Geist,"Geist Sans",system-ui,"Segoe UI",Arial,sans-serif;--mono:"Geist Mono",ui-monospace,Consolas,monospace}
:root:has(#tema-claro:checked){color-scheme:light}
:root:has(#tema-escuro:checked){color-scheme:dark}
`

const base = `
*{box-sizing:border-box}
html{scroll-padding-top:96px}
body{margin:0;background:var(--bg);color:var(--text);font:15px/22px var(--sans);overflow-wrap:anywhere}
a{color:var(--action);text-underline-offset:3px}
a:focus-visible,summary:focus-visible,.scroll:focus-visible,.target:focus-visible{outline:3px solid var(--action);outline-offset:2px}
.sr,.skip:not(:focus){position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}
.skip:focus{position:absolute;top:8px;left:8px;z-index:10;padding:8px 14px;border-radius:8px;background:var(--action);color:var(--on-action);font-weight:600}
.sprite{position:absolute;width:0;height:0;overflow:hidden}
.icon{width:20px;height:20px;vertical-align:middle}
h1{margin:0;font-size:38px;line-height:46px;font-weight:700;letter-spacing:-1.45px}
h2{margin:48px 0 10px;font-size:28px;line-height:36px;font-weight:600;letter-spacing:-0.7px}
h3,h4,h5,h6{margin:18px 0 8px;font-size:16px;line-height:24px;font-weight:600}
h5,h6{font-size:15px}
ul{padding-left:20px}li{margin:4px 0}
p{margin:8px 0}
code{font:14px/20px var(--mono)}
.muted,.empty,.more{color:var(--muted)}
.empty{padding:14px 18px;border:1px dashed var(--control);border-radius:12px}
.intro{max-width:86ch;margin:0 0 18px;color:var(--muted)}
main,main>section{min-width:0}
`

const content = `
.actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}
article.action{--tone:var(--action);min-width:0;padding:20px 24px;border:1px solid var(--line);border-radius:18px;background:var(--panel)}
article.action.bad{--tone:var(--bad)}article.action.doubt{--tone:var(--doubt)}article.action.gap{--tone:var(--gap)}
.action h3{margin:0 0 8px}
.action h3 b{margin-right:6px;color:var(--tone);font-size:28px;line-height:36px;font-variant-numeric:tabular-nums}
.action ul{margin:0;padding-left:18px}
.more{font-size:14px;line-height:20px}

.filters{display:flex;flex-wrap:wrap;gap:8px;min-width:0;margin:0 0 14px;padding:0;border:0}
.filters legend{margin-bottom:6px;padding:0;color:var(--muted);font-size:14px;font-weight:500}
.filters label{position:relative;max-width:100%}
.filters input{position:absolute;top:0;left:0;width:1px;height:1px;margin:0;opacity:0}
.filters input+span{display:inline-block;padding:7px 14px;border:1px solid var(--control);border-radius:10px;background:var(--panel);cursor:pointer}
.filters input:checked+span{border-color:var(--action);background:var(--selected);color:var(--action);font-weight:600}
.filters input:focus-visible+span{outline:3px solid var(--action);outline-offset:3px}
.filters input:disabled+span{border-style:dashed;color:var(--muted);cursor:not-allowed}
@media screen{
#operacoes:has(#f-attention:checked) .operation:not(.needs-attention):not(:has(:target)){display:none}
#operacoes:has(#f-proof:checked) .operation:not(.needs-proof):not(:has(:target)){display:none}
#operacoes:has(#f-rule:checked) .operation:not(.no-rule):not(:has(:target)){display:none}
#operacoes:has(#f-attention:checked) .op-group:not(:has(.operation.needs-attention)):not(:has(:target)){display:none}
#operacoes:has(#f-proof:checked) .op-group:not(:has(.operation.needs-proof)):not(:has(:target)){display:none}
#operacoes:has(#f-rule:checked) .op-group:not(:has(.operation.no-rule)):not(:has(:target)){display:none}
.op-group:has(>.group:target) .operation{display:block!important}
}

.group{margin:26px 0 8px;font-size:18px}
.group::first-letter{text-transform:uppercase}
details{min-width:0;margin:8px 0;border:1px solid var(--line);border-radius:12px;background:var(--panel)}
details details{background:var(--bg)}
details details details{background:var(--panel)}
details details details details{background:var(--bg)}
summary{padding:11px 12px;border-radius:11px;cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary::before{content:"";display:inline-block;flex:none;width:7px;height:7px;margin:0 12px 1px 2px;border:solid var(--action);border-width:2px 2px 0 0;transform:rotate(45deg)}
details[open]>summary::before{transform:rotate(135deg)}
summary:hover{background:var(--selected)}
.body{min-width:0;padding:0 8px 10px}
.operation>summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.operation>summary::before{margin:0 0 0 2px}
.operation[open]{border-color:var(--control)}
.target{scroll-margin-top:64px}
.path{flex:1 1 12ch;min-width:0;font-weight:500}
.method{flex:none;display:inline-block;min-width:7ch;margin-right:8px;font:600 14px/20px var(--mono);color:var(--action)}
.method.get{color:var(--good)}.method.delete{color:var(--doubt)}.method.put,.method.patch{color:var(--gap)}

.scope-note{padding:10px 14px;border-radius:10px;background:var(--selected);color:var(--text)}
.tally{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.chip,.tag{display:inline-block;max-width:100%;padding:2px 9px;border-radius:7px;font-size:13px;line-height:20px;font-weight:500;text-decoration:none}
.chip,.cell{background:var(--bg);color:var(--muted)}
.chip .icon{width:16px;height:16px;margin-top:-2px}
.tag{padding:1px 8px;border:1px solid var(--control);color:var(--muted)}
.tag.effect{border-color:var(--action);color:var(--action)}
:is(.chip,.cell):is(.proven,.complete,.no-impact){background:var(--good-soft);color:var(--good)}
:is(.chip,.cell):is(.failed,.blocked,.blocker,.conflict,.mismatch){background:var(--bad-soft);color:var(--bad)}
:is(.chip,.cell):is(.doubtful,.review,.ambiguous,.stale,.undecided){background:var(--doubt-soft);color:var(--doubt)}
:is(.chip,.cell):is(.gap,.missing,.partial,.unproven){background:var(--gap-soft);color:var(--gap)}
:is(.chip,.cell):is(.declared,.recommended){background:var(--selected);color:var(--action)}

.facts{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin:8px 0}
.facts div{display:grid;grid-template-columns:minmax(0,190px) minmax(0,1fr);gap:2px 12px}
dt{color:var(--muted)}dd{min-width:0;margin:0}
.attempts{padding-left:18px}
.attempts li{margin:6px 0}

article.review{margin:0 0 12px;padding:20px 28px;border:1px solid var(--line);border-radius:18px;background:var(--panel)}
.review h3{margin:0 0 6px}
.review h3 span:not([aria-hidden]):not(.chip){font-family:var(--mono);font-size:14px}
.review dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px 24px;margin:16px 0 0;padding-top:16px;border-top:1px solid var(--line)}
.review dt{margin-bottom:4px;font-size:14px;font-weight:500}

.panel.flush{padding:0;overflow:hidden}
.flush>.legend{gap:8px 12px;margin:0;padding:18px 28px}
.scroll{position:relative;max-width:100%;max-height:max(320px,68vh);overflow:auto;scroll-padding:95px 8px 8px 330px;border-top:1px solid var(--line)}
.scroll:focus-visible{outline-offset:-3px}
.matrix{min-width:100%;border-collapse:separate;border-spacing:0}
.matrix th,.matrix td{padding:12px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle;overflow-wrap:normal}
.matrix thead th{position:sticky;top:0;z-index:2;min-width:96px;max-width:130px;background:var(--bg);color:var(--muted);font-size:14px;line-height:20px;font-weight:500;text-align:center}
.matrix thead th:first-child{position:sticky;left:0;z-index:3;padding-left:28px;text-align:left}
.matrix tbody th[scope=row]{position:sticky;left:0;z-index:1;min-width:300px;max-width:420px;padding-left:28px;background:var(--panel);font-weight:500;overflow-wrap:anywhere}
.matrix tbody th a{color:var(--text);text-decoration:none}
.matrix tbody th a:hover{text-decoration:underline}
.matrix tbody th .tag{display:table;margin-top:6px}
.module-row b{display:inline-block;font-weight:600}
.module-row b::first-letter{text-transform:uppercase}
.matrix .module-row th{padding:14px 28px 10px;font-size:16px;font-weight:600}
.module-row span{position:sticky;left:28px;display:inline-block;max-width:min(70vw,900px);overflow-wrap:anywhere}
.module-row .icon{margin-top:-3px;color:var(--action)}
.matrix td{position:relative;text-align:center}
.matrix td.absent{color:var(--muted)}
.matrix td.total{font-weight:600;font-variant-numeric:tabular-nums}
.matrix tbody:last-child tr:last-child>*{border-bottom:0}
.matrix tbody tr:not(.module-row):is(:hover,:has(a:focus-visible))>*{background:var(--selected)}
.matrix tbody tr:not(.module-row):is(:hover,:has(a:focus-visible))>th{box-shadow:inset 4px 0 0 var(--action)}
a.cell{display:inline-grid;place-items:center;min-width:70px;height:34px;border-radius:7px;text-decoration:none}
a.cell:hover{outline:1px solid var(--action);outline-offset:3px}

@media (min-width:641px){.body{padding:0 16px 14px}summary{padding:11px 16px}}
@media (max-width:1024px){.review dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:640px){
h1{font-size:28px;line-height:36px;letter-spacing:-1px}
h2{margin-top:36px;font-size:24px;line-height:32px}
.facts div,.review dl{grid-template-columns:minmax(0,1fr)}
.body ul,.body ol{padding-left:16px}
article.review,article.action{padding:16px}
.flush>.legend{padding:14px 16px}
.scroll{scroll-padding-left:158px}
.matrix thead th:first-child,.matrix tbody th[scope=row]{min-width:140px;max-width:150px;padding-left:12px}
.matrix .module-row th{padding-left:12px}
.module-row span{left:12px}
}
@media (prefers-reduced-motion:no-preference){
html{scroll-behavior:smooth}
a,.filters input+span,.theme input+span,summary{transition:background-color 0.15s,color 0.15s}
summary::before{transition:transform 0.15s}
}
`

const print = `
@media print{
:root{color-scheme:light!important;--bg:#fff;--line:#999;--highlight:#fff;--on-highlight:#151d33}
*{transition:none!important}
nav,.skip,.filters,.theme,.button,.waves,.foot a{display:none}
.topbar{position:static}
.wrap{max-width:none;padding:0}
.overview,.actions{display:block}
.panel,.counts li,article.action,article.review{margin:0 0 10px;break-inside:avoid}
.panel.flush{break-inside:auto;overflow:visible}
.highlight{border-color:var(--line)}
.scroll{max-height:none;overflow:visible}
.matrix th,.matrix td{padding:4px;white-space:normal;overflow-wrap:anywhere}
.matrix thead th,.matrix thead th:first-child,.matrix tbody th[scope=row]{position:static;min-width:0;padding-left:4px}
a.cell{min-width:28px}
details::details-content{content-visibility:visible;height:auto}
}
`

/** Style sheet of the whole page, offline and printable in light colours. */
export const style = tokens + base + overviewStyle + content + print
