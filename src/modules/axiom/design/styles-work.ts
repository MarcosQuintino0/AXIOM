/** Panorama, tickets, ticket and simulation. */
export const workStyles = `
.split-aside:has(>.work-flow){flex-basis:340px}
.work-needs .entry:first-child{border-top:1px solid var(--line)}
.work-needs b{font:var(--weight-medium) var(--type-item)}
.work-needs small{font:var(--weight-regular) var(--type-support)}
.work-lead{flex:0 0 160px}
.work-running{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12) var(--space-20);padding:var(--space-16) var(--space-24);border-radius:var(--radius-panel);background:var(--tone-surface);color:var(--text);text-decoration:none}
.work-running>.icon:first-child{color:var(--tone-text);animation:spin 1.4s linear infinite}
.work-running>span{flex:1 1 240px;min-width:0}
.work-running b{font:var(--weight-medium) var(--type-item)}
.work-running .progress{flex:0 1 220px}
.work-group tr:has(.ticket[hidden]){display:none}
.work-group:not(:has(.ticket:not([hidden]))){display:none}
.work-group:has(.ticket[hidden]) .panel-head small{display:none}
.work-probes code{white-space:nowrap}
.work-missing{color:var(--warn-text)}
.work-description{color:var(--text);white-space:pre-line}
.work-criteria,.work-plan{margin:0}
.work-privacy{margin-bottom:var(--space-12)}
.steps.work-path{min-width:0;flex-wrap:wrap;gap:var(--space-12) var(--space-32)}
.steps.work-path li{flex:0 0 auto}
.steps.work-path li::after{display:none}
.steps.work-path li>span{flex-direction:row;align-items:center;min-height:0}
.work-tests{display:flex;flex-direction:column;gap:var(--space-8);max-height:60vh;overflow:auto;padding:var(--space-4)}
.work-tests .choice{min-height:44px}
@media(min-width:741px){
.work-group table{table-layout:fixed}
.work-group thead th:first-child{width:40%}
.work-group thead th:last-child{width:24%}
}
@media(max-width:740px){
.work-lead{flex-basis:100%}
}
`
