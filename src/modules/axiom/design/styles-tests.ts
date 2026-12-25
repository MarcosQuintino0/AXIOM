/** Automations, runs, job steps, repositories, agents and connections. */
export const testsStyles = `
.legend{display:flex;flex-wrap:wrap;align-items:flex-end;gap:var(--space-8) var(--space-20);margin:0;padding:0;list-style:none;font:var(--weight-regular) var(--type-support);color:var(--text-muted)}
.legend li{display:flex;align-items:flex-end;gap:var(--space-8);margin:0}
.legend i{width:var(--space-16);height:var(--space-12);border-radius:var(--radius-mark);background:var(--tone-fill)}
.legend .full{height:var(--space-20)}.legend .absent{height:var(--space-4);background:var(--line)}
.kind{display:flex;align-items:center;gap:var(--space-12)}
.kind .icon{color:var(--text-muted)}
.fixed{white-space:nowrap}
/* A panel is a column, where the basis of the timeline would become its height. */
.panel>.timeline{flex:none}
.job-steps{display:flex;flex-direction:column;gap:var(--space-8);margin:0;padding:0 0 0 var(--space-16);list-style:none}
.job-steps li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--space-8);margin:0}
.job-steps span:first-child{min-width:0}
.footnote{font:var(--weight-regular) var(--type-support)}
.sources{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:var(--space-20)}
@media(max-width:740px){
.tests-sheet th,.tests-sheet td{padding-left:var(--space-8);padding-right:var(--space-8)}
.tests-sheet tr>:first-child{padding-left:var(--pad)}.tests-sheet tr>:last-child{padding-right:var(--pad)}
.tests-sheet .fixed{white-space:normal}
}
`
