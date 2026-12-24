/** Panorama, activities and ticket. */
export const workStyles = `
.work-summaries{flex-direction:row;flex-wrap:wrap;gap:var(--space-32) var(--space-48)}
.work-summaries .summary ul{flex-wrap:wrap}
.work-summaries .summary li{min-width:max-content}
.split-aside:has(>.work-flow){flex-basis:340px}
.work-needs .entry:first-child,.work-queue .entry:first-child{border-top:1px solid var(--line)}
.work-needs b{font:var(--weight-medium) var(--type-item)}
.work-needs small{font:var(--weight-regular) var(--type-support)}
.work-lead{flex:0 0 128px}
.work-automation{display:flex;align-items:center;gap:var(--space-12)}
.work-automation>.icon{color:var(--text-muted)}
.work-group tr:has(.ticket[hidden]){display:none}
.work-group:not(:has(.ticket:not([hidden]))){display:none}
.work-group:has(.ticket[hidden]) .panel-head small{display:none}
.work-probes code{white-space:nowrap}
.work-missing{color:var(--warn-text)}
.work-description{color:var(--text);white-space:pre-line}
.work-criteria{margin:0}
.work-privacy{margin-bottom:var(--space-12)}
@media(min-width:741px){
.work-group table{table-layout:fixed}
.work-group thead th:nth-child(1){width:48%}
.work-group thead th:nth-child(4){width:20%}
}
@media(max-width:740px){
.work-lead{flex-basis:100%}
}
`
