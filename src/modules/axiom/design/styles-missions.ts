/** Context line, effort cards, phases, readouts and decisions of the investigation screens. */
export const missionStyles = `
.context{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-4) var(--space-16)}
.context a{display:inline-flex;align-items:center;min-height:24px}
.figures{display:flex;flex-wrap:wrap;gap:var(--space-16) var(--space-32)}
.figures div{flex:1 1 150px;min-width:0}
.figures dt,.readout dt{font:var(--weight-regular) var(--type-label);color:var(--text-muted)}
.figures dd{font-weight:var(--weight-medium)}
.figures [class^=tone-] dd{color:var(--tone-text)}
.readout{display:flex;flex-direction:column;gap:var(--space-16)}
.readout dd{max-width:72ch;margin-top:var(--space-4);white-space:pre-line}
.effort-form form{display:flex;flex-direction:column;gap:var(--space-16)}
.effort-form form>.btn{align-self:flex-end}
.efforts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:var(--space-8);margin:0;padding:0;border:0}
.effort{display:flex;flex-direction:column;gap:var(--space-8);min-width:0;min-height:44px;padding:var(--space-12) var(--space-16);border:1px solid var(--control);border-radius:var(--radius-control);cursor:pointer}
.effort:has(input:checked){border-color:var(--action);background:var(--selected)}
.effort-name{display:flex;align-items:center;gap:var(--space-8)}
.effort-name input{flex:none;width:18px;height:18px;margin:0}
.meter{display:flex;gap:var(--space-4)}
.meter i{width:var(--space-16);height:var(--space-4);border-radius:var(--radius-mark);background:var(--line)}
.meter i.on{background:var(--idle-fill)}
.effort:has(input:checked) .meter i.on{background:var(--action)}
.effort-note{display:none;flex-wrap:wrap;align-items:center;gap:var(--space-12);padding:var(--space-12) 0;border-bottom:1px solid var(--line)}
.effort-note .two{flex:1 1 200px;min-width:0}
.effort-cost{font:var(--weight-regular) var(--type-support);color:var(--text-muted)}
.effort-form:has(input[value=light]:checked) .effort-note.is-light,.effort-form:has(input[value=moderate]:checked) .effort-note.is-moderate,.effort-form:has(input[value=high]:checked) .effort-note.is-high,.effort-form:has(input[value=maximum]:checked) .effort-note.is-maximum{display:flex}
.segments{display:flex;gap:var(--space-4)}
.segments i{flex:1;height:var(--space-4);border-radius:var(--radius-mark);background:var(--line)}
.segments i.on{background:var(--run-fill)}
.phases{margin:0;padding:0;list-style:none}
.phases li{margin:0;border-top:1px solid var(--line);color:var(--text)}
.phases li>a,.phases li>span{display:flex;align-items:center;gap:var(--space-12);min-height:44px;padding:0 var(--space-8);color:inherit;text-decoration:none}
.phases .done .icon{color:var(--pass-text)}
.phases .now{background:var(--run-surface);color:var(--run-text);font-weight:var(--weight-medium)}
.phases .next{color:var(--text-muted)}
.phases a:hover,.phases a[aria-current]{background:var(--selected)}
.sentences .value{flex-basis:240px}
.sentences .value b{font:var(--weight-bold) var(--type-heading)}
.decision{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--space-12);padding-top:var(--space-16);border-top:1px solid var(--line)}
.recorded{white-space:pre-line}
@media(max-width:740px){
.decision .row,.decision .row form,.decision .row .btn,.effort-form form>.btn{width:100%}
}
`
