/** List of investigations, attempts of a ticket and the result of a failed test. */
const list = `
.v2-inbox-page .v2-module .v2-count{margin-left:auto}
.v2-inbox-page .v2-shelf>.v2-blank{margin-top:14px}
.v2-inbox-filters{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 2px -10px}
.v2-inbox-filters .v2-toggle{min-height:40px}
.v2-inbox,.v2-inbox-history ul{margin:0;padding:0;list-style:none}
.v2-inbox>li,.v2-inbox-history li{margin:0}
.v2-inbox-row{border-bottom:1px solid var(--line)}
.v2-inbox-row:last-child{border-bottom:0}
.v2-inbox-row>.v2-entry{border-bottom:0}
.v2-inbox-pending{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 14px;max-width:none;margin:0 6px 12px 39px;padding:7px 12px;border-radius:8px;background:var(--canvas);color:var(--text-sub);font-size:.88rem}
.v2-inbox-pending>span{min-width:0}
.v2-inbox-history{margin:0 6px 12px 39px}
.v2-inbox-history>summary{min-height:40px;font-size:.86rem}
.v2-inbox-history .v2-entry{padding:11px 6px;border-bottom:0;border-top:1px solid var(--line)}
@media(max-width:630px){.v2-inbox-pending,.v2-inbox-history{margin-left:6px}.v2-inbox-page .v2-module .v2-count{margin-left:2px}.v2-inbox-page .v2-entry>svg:last-child{display:none}}
`
const attempts = `
.v2-attempts{margin:0 0 22px}
.v2-attempts>p{display:flex;align-items:center;gap:7px;margin:0 0 8px;color:var(--text-muted);font-size:.86rem;font-weight:590}
.v2-attempts ul{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.v2-attempts li{min-width:0;margin:0}
.v2-attempts a{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;min-height:44px;padding:8px 13px;border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--text);text-decoration:none}
.v2-attempts a:hover{background:var(--hover);color:var(--action)}
.v2-attempts a[aria-current]{border-color:var(--action);background:var(--selected);color:var(--action)}
.v2-attempts strong{display:block;font-size:.9rem;font-weight:670}
.v2-attempts a[aria-current] small{color:inherit}
@media(max-width:630px){.v2-attempts li,.v2-attempts a{width:100%}.v2-attempts a{justify-content:space-between}}
`
const failure = `
.v2-verdict figure{margin:20px 0 0}
.v2-verdict figcaption{margin-top:7px;color:var(--text-muted);font-size:.86rem}
.v2-verdict .v2-why{margin-top:9px}
.v2-sides{margin-top:18px}
.v2-work{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:4px 28px;margin-top:8px}
.v2-work ul{padding-left:19px;font-size:.93rem;line-height:1.55}
.v2-work li{margin:0 0 5px}
`
export const inboxStyles = list + attempts + failure
