/** Dark dashboard style sheet with a mint accent, offline and printable in light colours. */
export const style = `
:root{color-scheme:dark;--bg:#0a0f13;--panel:#121a20;--raised:#19242b;--line:#2a3a43;--control:#607884;
--text:#e9f2f0;--muted:#a2b4b4;--mint:#5eead4;--link:#7ee8d6;
--good:#86efac;--bad:#fda4a4;--doubt:#fcd34d;--gap:#fdba74;--info:#b4c6fd}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
a{color:var(--link);text-underline-offset:3px}
a:focus-visible,summary:focus-visible,.scroll:focus-visible,.target:focus{outline:3px solid var(--mint);outline-offset:2px}
.sr,.skip:not(:focus){position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}
.skip:focus{position:absolute;top:8px;left:8px;z-index:10;padding:8px 14px;border-radius:8px;background:var(--mint);color:#06221d;font-weight:600}
h1{font-size:clamp(1.55rem,4vw,2.3rem);line-height:1.15;letter-spacing:-0.02em;margin:4px 0 10px}
h2{font-size:1.3rem;line-height:1.3;letter-spacing:-0.01em;margin:40px 0 12px}
h3,h4,h5,h6{font-size:1rem;line-height:1.35;margin:18px 0 8px}
h5,h6{font-size:0.9rem}
ul{padding-left:20px}li{margin:4px 0}
p{margin:8px 0}
code{font:0.9em ui-monospace,"Cascadia Code",Consolas,monospace}
.muted,.empty{color:var(--muted)}
.empty{padding:12px 16px;border:1px dashed var(--line);border-radius:10px}

.shell{display:grid;grid-template-columns:minmax(0,1fr);max-width:1440px;margin:0 auto}
.shell>*,main,main>section,.hero{min-width:0}
.side{display:flex;align-items:center;gap:14px;padding:10px 12px;background:var(--panel);border-bottom:1px solid var(--line)}
.brand{flex:none;margin:0;max-width:40%;font-weight:700;color:var(--mint)}
.side nav{flex:1;min-width:0}
.side nav ul{display:flex;gap:4px;margin:0;padding:4px;overflow-x:auto;list-style:none}
.side nav li{flex:none;margin:0}
.side nav a{display:block;padding:6px 10px;border-radius:8px;color:var(--muted);text-decoration:none;white-space:nowrap}
.side nav a:hover{background:var(--raised);color:var(--text)}
.page{min-width:0;padding:12px 12px 48px}

.hero{padding:18px 16px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(135deg,#132a2a,var(--panel) 62%)}
.eyebrow{margin:0;color:var(--mint);font-size:0.76rem;font-weight:700;letter-spacing:0.12em;text-transform:uppercase}
.lead{max-width:72ch;color:var(--muted);font-size:1.03rem}
.hero-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.hero details{background:transparent}

.counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:10px;margin:16px 0 10px;padding:0;list-style:none}
.counts li,article.action{--tone:var(--control);min-width:0;margin:0;background:var(--panel);border:1px solid var(--line);border-radius:14px;color:var(--text)}
.counts li{border-top:3px solid var(--tone);padding:12px 14px}
.counts li.good,article.action.good{--tone:var(--good)}
.counts li.bad,article.action.bad{--tone:var(--bad)}
.counts li.doubt,article.action.doubt{--tone:var(--doubt)}
.counts li.gap,article.action.gap{--tone:var(--gap)}
article.action.info{--tone:var(--info)}
.counts .name{display:block;color:var(--muted);font-size:0.85rem;font-weight:600}
.counts b{display:block;font-size:2rem;line-height:1.2;font-variant-numeric:tabular-nums}
.counts small{display:block;color:var(--muted);line-height:1.4}
.bar{display:flex;gap:2px;height:8px;margin:0 0 8px;overflow:hidden;border-radius:999px;background:var(--raised);print-color-adjust:exact;-webkit-print-color-adjust:exact}
.bar span{min-width:0;background:currentColor}

.intro{max-width:78ch;color:var(--muted)}
.actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}
article.action{border-left:4px solid var(--tone);padding:14px 16px}
.action h3{margin:0 0 8px}
.action h3 b{margin-right:6px;color:var(--tone);font-size:1.5rem;font-variant-numeric:tabular-nums}
.action ul{margin:0;padding-left:18px}
.more{color:var(--muted);font-size:0.9rem}

.filters{display:flex;flex-wrap:wrap;gap:8px;min-width:0;margin:0 0 14px;padding:0;border:0}
.filters legend{margin-bottom:6px;padding:0;color:var(--muted);font-size:0.85rem;font-weight:600}
.filters label{position:relative;max-width:100%}
.filters input{position:absolute;top:0;left:0;width:1px;height:1px;margin:0;opacity:0}
.filters input+span{display:inline-block;padding:6px 14px;border:1px solid var(--control);border-radius:999px;background:var(--panel);cursor:pointer}
.filters input:checked+span{border-color:var(--mint);background:var(--mint);color:#06221d;font-weight:700}
.filters input:focus-visible+span{outline:3px solid var(--mint);outline-offset:3px}
.filters input:disabled+span{border-style:dashed;color:var(--muted);opacity:0.6;cursor:not-allowed}
@media screen{
#operacoes:has(#f-attention:checked) .operation:not(.needs-attention):not(:has(:target)){display:none}
#operacoes:has(#f-proof:checked) .operation:not(.needs-proof):not(:has(:target)){display:none}
#operacoes:has(#f-rule:checked) .operation:not(.no-rule):not(:has(:target)){display:none}
#operacoes:has(#f-attention:checked) .op-group:not(:has(.operation.needs-attention)):not(:has(:target)){display:none}
#operacoes:has(#f-proof:checked) .op-group:not(:has(.operation.needs-proof)):not(:has(:target)){display:none}
#operacoes:has(#f-rule:checked) .op-group:not(:has(.operation.no-rule)):not(:has(:target)){display:none}
}

.group{margin:22px 0 8px;color:var(--muted);font-size:0.82rem;letter-spacing:0.08em;text-transform:uppercase}
details{min-width:0;margin:8px 0;border:1px solid var(--line);border-radius:10px;background:var(--panel)}
details details{background:var(--bg)}
details details details{background:var(--panel)}
details details details details{background:var(--bg)}
summary{padding:9px 10px;border-radius:9px;cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary::before{content:"";display:inline-block;flex:none;width:7px;height:7px;margin:0 10px 1px 2px;border:solid var(--mint);border-width:2px 2px 0 0;transform:rotate(45deg)}
details[open]>summary::before{transform:rotate(135deg)}
summary:hover{background:var(--raised)}
.body{min-width:0;padding:0 8px 8px}
.operation>summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.operation>summary::before{margin:0 0 0 2px}
.path{flex:1 1 12ch;min-width:0;font-weight:600}
.operation[open]{border-color:var(--control)}
.method{flex:none;display:inline-block;width:8ch;padding:2px 0;border:1px solid currentColor;border-radius:6px;font:700 0.72rem/1.5 ui-monospace,Consolas,monospace;text-align:center;text-transform:uppercase}
.method.get{color:var(--info)}.method.post{color:var(--mint)}.method.put{color:var(--doubt)}.method.patch{color:var(--gap)}.method.delete{color:var(--bad)}

.target{scroll-margin-top:24px}
.scope-note{padding:10px 14px;border:1px solid var(--line);border-left:3px solid var(--mint);border-radius:10px;background:var(--panel);color:var(--muted)}
.tally{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.chip,.tag{display:inline-block;max-width:100%;border:1px solid currentColor;border-radius:999px;padding:0 9px;font-size:0.82rem;text-decoration:none}
.tag{border-color:var(--control);border-radius:6px;color:var(--muted)}
.tag.effect{border-color:var(--mint);color:var(--mint)}
.legend{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0;padding:0;list-style:none}
.legend li{margin:0;min-width:0}
.proven,.complete,.no-impact{color:var(--good)}
.failed,.blocked,.blocker{color:var(--bad)}
.doubtful,.review{color:var(--doubt)}
.gap,.missing{color:var(--gap)}
.declared,.recommended{color:var(--info)}
.not-applicable,.not-assessed,.not-executed{color:var(--muted)}

.facts{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin:8px 0}
.facts div{display:grid;grid-template-columns:minmax(0,180px) minmax(0,1fr);gap:2px 12px}
dt{color:var(--muted)}dd{min-width:0;margin:0}
.attempts{padding-left:18px}
.attempts li{margin:6px 0}

.scroll{position:relative;max-width:100%;overflow-x:auto;border:1px solid var(--line);border-radius:12px;background:var(--panel)}
.matrix{min-width:100%;border-collapse:separate;border-spacing:0}
.matrix th,.matrix td{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle;overflow-wrap:normal}
.matrix thead th{min-width:76px;max-width:120px;background:var(--raised);color:var(--muted);font-size:0.76rem;line-height:1.3;text-align:center;vertical-align:bottom}
.matrix thead th:first-child{position:sticky;left:0;z-index:2;text-align:left}
.matrix tbody th{position:sticky;left:0;z-index:1;min-width:150px;max-width:150px;border-right:1px solid var(--line);background:var(--panel);font-weight:600;overflow-wrap:anywhere}
.matrix td{position:relative;text-align:center}
.matrix tbody tr:last-child>*{border-bottom:0}
a.cell{display:inline-grid;place-items:center;min-width:32px;height:32px;padding:0 4px;border:1px solid currentColor;border-radius:8px;background:var(--raised);background:color-mix(in srgb,currentColor 16%,transparent);font-weight:700;text-decoration:none}
a.cell:hover{background:color-mix(in srgb,currentColor 28%,transparent)}

@media (min-width:600px){.hero{padding:24px 28px}.body{padding:0 14px 12px}summary{padding:10px 14px}.matrix tbody th{min-width:190px;max-width:280px}}
@media (max-width:599px){.facts div{grid-template-columns:minmax(0,1fr)}.body ul,.body ol{padding-left:16px}}
@media (min-width:1000px){
.shell{grid-template-columns:220px minmax(0,1fr)}
.side{position:sticky;top:0;align-self:start;display:block;height:100vh;overflow-y:auto;padding:24px 14px;border-right:1px solid var(--line);border-bottom:0}
.brand{max-width:none;margin:0 0 18px;padding:0 10px}
.side nav ul{display:block;overflow:visible}
.side nav li{margin:2px 0}
.side nav a{white-space:normal}
.page{padding:24px 28px 64px}
}
@media (prefers-reduced-motion:no-preference){
html{scroll-behavior:smooth}
.side nav a,.filters input+span,summary,a.cell{transition:background-color 0.15s,border-color 0.15s,color 0.15s}
summary::before{transition:transform 0.15s}
}
@media print{
:root{color-scheme:light;--bg:#fff;--panel:#fff;--raised:#fff;--line:#999;--control:#666;--text:#111;--muted:#444;--mint:#0f5c50;--link:#123c8c;
--good:#14532d;--bad:#8b1111;--doubt:#6b4200;--gap:#7c2d12;--info:#1e3a8a}
nav,.skip,.filters{display:none}
.shell,.counts,.actions{display:block}
.side{display:block;position:static;height:auto;border:0}
.page{padding:0}
.hero{background:none}
.counts li,article.action{margin:0 0 8px;break-inside:avoid}
.scroll{overflow:visible}
.matrix th,.matrix td{white-space:normal;overflow-wrap:anywhere;padding:4px}
.matrix thead th,.matrix thead th:first-child,.matrix tbody th{position:static;min-width:0}
details::details-content{content-visibility:visible;height:auto}
}
`
