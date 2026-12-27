/** Fila de QA: the two columns of the main page and the page of one ticket. */
const board = `
.v2-qa{scroll-margin-top:18px}
.v2-lanes{display:flex;align-items:flex-start;gap:26px}
.v2-n1{--cards:1}.v2-n2{--cards:2}.v2-n3{--cards:3}
.v2-lane{flex:var(--cards) 1 0;min-width:0}
.v2-lane-head{display:flex;align-items:center;gap:9px;min-height:34px;margin-bottom:12px}
.v2-lane-head h3{font-size:1.02rem;font-weight:700;letter-spacing:-.015em}
.v2-lane-icon{display:inline-flex;flex:none;color:var(--tone-text)}
.v2-qa-cards{display:grid;grid-template-columns:repeat(var(--cards),minmax(0,1fr));gap:16px}
.v2-qa-card{overflow-wrap:anywhere}
.v2-qa-card .v2-ticket-head{flex-wrap:wrap;gap:4px 10px}
.v2-qa-card h3{margin:14px 0 14px;font-size:1.04rem;line-height:1.32}
.v2-qa-card .v2-ticket-foot{flex-wrap:wrap;gap:10px;padding-top:4px}
.v2-qa-code{display:inline-flex;align-items:center;gap:5px;min-height:24px;color:var(--text-sub);font-size:.88rem;font-weight:650}
a.v2-qa-code{color:var(--action);text-decoration:none}
a.v2-qa-code:hover{text-decoration:underline;text-underline-offset:3px}
.v2-qa-type{display:inline-flex;align-items:center;gap:6px;color:var(--text-sub);font-size:.84rem;font-weight:560}
.v2-qa-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.v2-qa-card .v2-qa-tags{margin-bottom:14px}
.v2-qa-tag{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:6px;background:var(--dim);color:var(--text-sub);font-size:.8rem;font-weight:600}
.v2-qa-tag.tone-fail{background:var(--fail-surface);color:var(--fail-text)}
.v2-qa-owner{display:inline-flex;align-items:center;gap:8px;min-width:0;color:var(--text-sub);font-size:.85rem}
.v2-qa-owner b{flex:none;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--selected);color:var(--action);font-size:.72rem;font-weight:700}
.v2-qa-more{display:flex;justify-content:center;margin-top:18px}
@media(max-width:1250px){.v2-lanes{gap:18px}.v2-n3{--cards:2}.v2-even .v2-n2{--cards:1}.v2-qa-cards{gap:12px}}
@media(max-width:830px){.v2-lanes{flex-direction:column;gap:24px}.v2-lane{flex:none;width:100%}.v2-lanes .v2-lane{--cards:1}}
`
const ticket = `
.v2-qa-page{width:100%;max-width:1240px;min-width:0;margin:0 auto;overflow-wrap:anywhere}
.v2-qa-head{margin-bottom:8px}
.v2-qa-page .v2-page-title h1{max-width:70ch}
.v2-qa-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px 22px;margin:0 0 22px;padding:18px 22px;background:var(--panel);border:1px solid var(--line);border-radius:15px}
.v2-qa-facts dt{margin-bottom:5px;color:var(--text-muted);font-size:.84rem}
.v2-qa-facts dd{margin:0;font-weight:600}
.v2-qa-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(264px,29%);gap:20px;align-items:start}
.v2-qa-long{display:flex;flex-direction:column-reverse}
.v2-qa-long>.v2-more[open]{order:0}
.v2-qa-long>.v2-more[open]+.v2-qa-start{display:none}
.v2-qa-long .v2-more>.v2-literal{margin-top:12px}
.v2-qa-long>.v2-more[open]{margin-top:0}
.v2-qa-cols aside .v2-block>p{margin-top:12px}
.v2-qa-comments,.v2-qa-files,.v2-qa-ready{margin:0;padding:0;list-style:none}
.v2-qa-comments li,.v2-qa-files li{margin:0;padding:13px 0;border-top:1px solid var(--line)}
.v2-qa-comments li:first-child,.v2-qa-files li:first-child{border-top:0;padding-top:0}
.v2-qa-comments li>div{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin-bottom:6px}
.v2-qa-files li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 14px}
.v2-qa-files strong{font-weight:620}
.v2-qa-sub{border-top:1px solid var(--line)}
.v2-qa-sub>summary{display:flex;align-items:flex-start;gap:12px;padding:14px 0;color:var(--text)}
.v2-qa-sub>summary .v2-status{margin-left:auto}
.v2-qa-sub>.stack{padding:4px 0 18px}
.v2-qa-sub h4{margin:0;font-size:.95rem;font-weight:700}
.v2-qa-child{display:grid;gap:6px;min-width:0}
.v2-qa-child strong{font-weight:670}
.v2-qa-counts{width:100%;border-collapse:collapse;font-size:.9rem}
.v2-qa-counts th,.v2-qa-counts td{padding:8px 4px;border-top:0;border-bottom:1px solid var(--line);text-align:right;font-weight:600}
.v2-qa-counts th[scope=row]{text-align:left;font-weight:520}
.v2-qa-counts thead td{border-bottom:1px solid var(--line)}
.v2-qa-counts thead th{color:var(--text-muted);font-size:.8rem}
.v2-qa-ready li{display:flex;align-items:flex-start;gap:9px;margin:0;padding:6px 0}
.v2-qa-ready svg{flex:none;margin-top:3px;color:var(--tone-text)}
.v2-qa-cols aside .v2-btn{margin-top:14px}
.v2-qa-preview{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.v2-qa-preview>div{min-width:0;padding:14px 16px;border-radius:10px;background:var(--canvas);overflow-wrap:anywhere}
.v2-qa-preview ul{margin:10px 0 0;padding-left:18px;font-size:.88rem}
@media(max-width:1050px){.v2-qa-facts{grid-template-columns:1fr 1fr}.v2-qa-cols{grid-template-columns:minmax(0,1fr)}}
@media(max-width:630px){.v2-qa-facts,.v2-qa-preview{grid-template-columns:minmax(0,1fr)}.v2-qa-facts{padding:16px}.v2-qa-sub>summary{flex-wrap:wrap}.v2-qa-sub>summary .v2-status{margin-left:0}}
`
export const qaQueueStyles = board + ticket
