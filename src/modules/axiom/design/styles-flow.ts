/** Flow and the list of verdicts. */
export const flowStyles = `
.flow-now{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12);color:var(--text-muted)}
.flow-now .icon{color:var(--tone-text)}
.flow-now.tone-run .icon{animation:spin 1.4s linear infinite}
.flow-now h2{font:var(--weight-bold) var(--type-heading);letter-spacing:-.02em;color:var(--tone-text)}
.flow-done{display:flex;flex-direction:column;gap:var(--space-4);margin:0;padding:0;list-style:none}
.flow-done li{display:flex;gap:var(--space-12);margin:0}
.flow-done li>.icon{margin-top:var(--space-4);color:var(--pass-text)}
.flow-done a{flex:1;min-width:0;min-height:44px;color:var(--text);text-decoration:none}
.flow-done a:hover b{color:var(--action)}
.flow-repro{color:var(--text-muted)}
.flow-diverged{color:var(--fail-text);font-weight:var(--weight-bold)}
.flow-progress{display:inline-flex;align-items:center;gap:var(--space-12);white-space:nowrap}
.flow-progress progress{appearance:none;width:var(--space-48);height:var(--space-8);border:0;border-radius:var(--radius-mark);overflow:hidden;background:var(--line)}
.flow-progress progress::-webkit-progress-bar{background:var(--line)}
.flow-progress progress::-webkit-progress-value{background:var(--idle-fill)}
.flow-progress progress.complete::-webkit-progress-value{background:var(--pass-fill)}
.flow-progress progress::-moz-progress-bar{background:var(--idle-fill)}
.flow-progress progress.complete::-moz-progress-bar{background:var(--pass-fill)}
.flow-plan{margin:0}
.flow-state{flex:0 0 160px}
.flow-row b{font:var(--weight-medium) var(--type-item)}
.flow-aside{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12)}
.flow-day:not(:has(.ticket:not([hidden]))){display:none}
@media(max-width:740px){
.flow-checks th,.flow-checks td{padding-left:var(--space-8);padding-right:var(--space-8)}
.flow-state{flex-basis:100%}
}
`
