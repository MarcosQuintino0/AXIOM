/** Result of an investigation, its cases and the table of what each check obtained. */
const result = `
.v2-result{width:100%;max-width:1240px;min-width:0;margin:0 auto;overflow-wrap:anywhere}
.v2-result .v2-block{scroll-margin-top:20px}
.v2-result .v2-block>p,.v2-result .v2-block>ul{max-width:82ch}
.v2-result .v2-block-title h2{min-width:0}
.v2-result .v2-block-title h2 svg{flex:none}
.v2-result .v2-verdict .v2-block-title h2{max-width:62ch;line-height:1.25;text-wrap:balance}
.v2-verdict .v2-row>.v2-related{max-width:100%;border:0;padding:0;margin:0}
.v2-related[open]{flex-basis:100%}
.v2-related summary{color:var(--action);padding:9px 0;font-size:.92rem;font-weight:600}
.v2-related li+li{margin-top:6px}
.v2-verdict .v2-finding strong{font-weight:720}
.v2-verdict>p,.v2-verdict>.v2-row,.v2-other-finding>p{margin-top:10px}
.v2-jump{display:flex;flex-wrap:wrap;gap:2px 20px;margin:0 0 14px}
.v2-jump a{display:inline-flex;align-items:center;min-height:36px;color:var(--text-muted);font-size:.89rem;font-weight:560;text-decoration:none}
.v2-jump a:hover{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-other-finding{margin-top:22px;padding-top:2px;border-top:1px solid var(--line)}
.v2-told{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:22px 0 10px}
.v2-told>div{min-width:0;padding:16px 18px;border-radius:10px;background:var(--canvas)}
.v2-told h3{margin:0 0 7px}
.v2-told p+p{margin-top:8px}
.v2-next{margin-top:24px;padding:18px;border:1px solid var(--line-strong);border-radius:10px}
.v2-next h3{margin:0 0 6px}
.v2-next>.v2-row{margin-top:12px}
.v2-next>.v2-more{margin-top:4px}
.v2-next>.v2-more .v2-btn{margin-top:12px}
.v2-next .v2-next-more{gap:4px 20px}
.v2-block .v2-criteria{padding:0;list-style:none}
.v2-criteria li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 16px;margin:0;padding:10px 0;border-top:1px solid var(--line)}
.v2-criteria li>span:first-child{flex:1 1 260px;min-width:0}
`
const cases = `
.v2-filters{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}
.v2-filters a{display:inline-flex;align-items:center;gap:7px;min-height:38px;padding:0 13px;border:1px solid var(--line-strong);border-radius:9px;color:var(--text-sub);font-size:.89rem;font-weight:600;text-decoration:none;transition:color .14s,background-color .14s}
.v2-filters a span{color:var(--text-muted);font-weight:560}
.v2-filters a:hover{background:var(--hover);color:var(--action)}
.v2-filters a[aria-current]{border-color:var(--action);background:var(--selected);color:var(--action)}
.v2-filters a[aria-current] span{color:inherit}
.v2-evidence-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 18px;scroll-margin-top:20px}
.v2-case{border-top:1px solid var(--line)}
.v2-case>summary{display:flex;gap:14px;width:100%;min-height:60px;padding:13px 6px;color:var(--text);font:inherit}
.v2-case>summary::before{flex:none;color:var(--text-muted)}
.v2-case>summary:hover{background:var(--hover)}
.v2-case>summary:hover .v2-case-name strong{color:var(--action)}
.v2-case-name{flex:1;min-width:0;display:grid;gap:3px}
.v2-case-name strong{font-weight:670}
.v2-block .v2-case-who{color:var(--text-sub);font-weight:620}
.v2-case-now>summary{border-radius:9px;background:var(--selected)}
.v2-case[open]>summary .v2-case-name strong{color:var(--action)}
.v2-case-body{min-width:0;scroll-margin-top:90px}
.v2-case>.v2-case-body{padding:2px 6px 26px 27px}
.v2-case-body>.v2-notices{margin:14px 0 0}
.v2-case-plan{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:0 28px}
.v2-case-plan>section{min-width:0}
.v2-case-body li{margin:0 0 5px}
.v2-block .v2-executions{padding:0;list-style:none}
.v2-executions>li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px;margin:0;padding:10px 0;border-top:1px solid var(--line)}
.v2-executions>li>div{flex:1 1 230px;min-width:0}
.v2-executions strong{font-weight:640}
.v2-compared{margin-bottom:20px}
.v2-finding+.v2-readings{margin-top:18px}
`
const readings = `
.v2-readings{width:100%;border-collapse:collapse;table-layout:fixed;font-size:.95rem}
.v2-readings+.v2-readings{margin-top:20px}
.v2-readings caption{padding:0 0 8px;color:var(--text-sub);font-weight:640;text-align:left}
.v2-readings th,.v2-readings td{padding:11px 14px 11px 0;border-top:1px solid var(--line);text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}
.v2-readings thead th{padding-top:0;border-top:0;color:var(--text-muted);font-size:.86rem;font-weight:560}
.v2-readings th:first-child{width:40%}
.v2-readings tbody th{color:var(--text-sub);font-weight:500}
.v2-readings .v2-differs th{padding-left:10px;color:var(--text);font-weight:670}
.v2-readings .v2-differs>*{background:var(--fail-surface)}
.v2-readings .v2-differs td{font-weight:670}
.v2-readings td.v2-off{color:var(--fail-text)}
.v2-readings td.v2-off svg{margin-right:6px;vertical-align:-2px}
@media(max-width:750px){
.v2-told{grid-template-columns:minmax(0,1fr)}
.v2-case>summary{flex-wrap:wrap;gap:6px 12px}
.v2-case-name{flex:1 1 calc(100% - 30px)}
.v2-case>summary>.v2-status{margin-left:19px}
.v2-case>.v2-case-body{padding:2px 0 22px}
.v2-readings th,.v2-readings td{padding-right:8px}
.v2-readings th:first-child{width:38%}
}
@media(max-width:520px){
.v2-next{padding:14px}
.v2-next>.v2-row:not(.v2-next-more)>*,.v2-next form button{width:100%}
}
`
export const resultsStyles = result + cases + readings
