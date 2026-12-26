/** Shared pieces of the second version: titles, actions, states, lists and comparison. */
export const v2Styles = `
.v2-wide,.v2-reader{width:100%;max-width:1090px;min-width:0;margin:0 auto;overflow-wrap:anywhere}
.v2-reader{max-width:875px}
.v2-surface,.v2-sheet,.v2-blank{min-width:0;background:var(--panel);border:1px solid var(--line);border-radius:15px}
.v2-surface{padding:23px 26px}
.v2-surface p{line-height:1.57}
.v2-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;min-width:0}
.v2-section-title{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;min-height:39px;margin-bottom:14px}
.v2-section-title h2,.v2-surface h2,.v2-page-title h1{line-height:1.2;letter-spacing:-.027em;text-wrap:balance}
.v2-section-title h2{font-size:1.29rem;font-weight:720}
.v2-count{padding:2px 8px;border-radius:6px;background:var(--dim);color:var(--text-sub);font-size:.84rem;font-weight:620}
.v2-trail{display:flex;flex-wrap:wrap;gap:4px 20px;margin-bottom:16px}
.v2-link{display:inline-flex;align-items:center;gap:7px;min-height:32px;padding:0;border:0;background:none;color:var(--action);font:620 .9rem/1.4 var(--ui);text-decoration:none;cursor:pointer}
.v2-link:hover{text-decoration:underline;text-underline-offset:3px}
.v2-crumb{color:var(--text-muted);font-weight:550}
.v2-page-title{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-bottom:23px}
.v2-page-title>div:first-child{min-width:0}
.v2-page-title h1{max-width:52ch;font-size:clamp(1.36rem,2.2vw,1.9rem);font-weight:720}
.v2-page-title p{margin-top:7px;font-size:.925rem}
.v2-page-title .v2-status{font-size:1rem}
.v2-block-title{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:17px}
.v2-block-title h2{display:flex;align-items:center;gap:9px;font-size:1.09rem;font-weight:720;letter-spacing:-.019em}
.v2-block-title h2 svg{color:var(--action)}
.v2-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:39px;padding:0 15px;border:1px solid transparent;border-radius:9px;font:620 .903rem/1.2 var(--ui);text-decoration:none;cursor:pointer;transition:color .14s,background-color .14s,border-color .14s}
.v2-btn:active{filter:brightness(.93)}
.v2-btn:disabled{cursor:progress;opacity:.66}
.v2-primary{background:var(--action);color:var(--on-action);font-weight:650}
.v2-primary:hover{background:color-mix(in srgb,var(--action) 90%,var(--text))}
.v2-outline{border-color:var(--line-strong);background:var(--panel);color:var(--text)}
.v2-outline:hover{background:var(--hover);color:var(--action)}
.v2-soft{background:var(--selected);color:var(--action)}
.v2-soft:hover{background:color-mix(in srgb,var(--action) 10%,var(--selected))}
.v2-compact{min-height:35px;padding:0 12px;font-size:.85rem}
.v2-split{display:flex;gap:1px}
.v2-split .v2-btn:not(.v2-arrow){border-radius:9px 0 0 9px}
.v2-arrow{padding:0 9px;border-radius:0 9px 9px 0;background:var(--selected);color:var(--action)}
.v2-arrow:hover{background:color-mix(in srgb,var(--action) 10%,var(--selected))}
.v2-split:has(.v2-primary) .v2-arrow{background:var(--action);color:var(--on-action)}
.v2-split:has(.v2-primary) .v2-arrow:hover{background:color-mix(in srgb,var(--action) 90%,var(--text))}
.v2-status{flex:none;display:inline-flex;align-items:center;gap:6px;color:var(--tone-text);font-size:.89rem;font-weight:640}
.v2-status.tone-run svg{animation:spin 1.6s linear infinite}
.v2-pill{display:inline-flex;align-items:center;gap:6px;color:var(--text-sub);font-size:.89rem;font-weight:510}
.v2-sheet{padding:0 22px}
.v2-entry{display:flex;align-items:center;gap:14px;padding:19px 6px;border-bottom:1px solid var(--line);color:var(--text);text-decoration:none;transition:color .14s,background-color .14s}
.v2-entry:last-child{border-bottom:0}
.v2-entry:hover{background:var(--hover);color:var(--action)}
.v2-entry>svg{color:var(--text-muted)}
.v2-entry>svg:last-child{transition:transform .2s cubic-bezier(.2,.85,.2,1)}
.v2-entry:hover>svg:last-child{transform:translateX(3px);color:var(--action)}
.v2-entry-text{flex:1;min-width:0;display:grid;gap:3px}
.v2-entry-text strong{font-weight:670}
.v2-entry-text small{font-size:.86rem}
.v2-blank{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:28px}
.v2-blank>div{flex:1;min-width:145px}
.v2-blank>svg{color:var(--action)}
.v2-blank p{margin-top:4px}
.v2-surface .v2-blank,.v2-sheet .v2-blank{padding:14px 0;border:0}
.v2-cols{display:grid;grid-template-columns:minmax(228px,26%) minmax(0,1fr);gap:22px;align-items:start}
.v2-compare{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:21px}
.v2-compare>div{min-width:0;padding:18px;border-radius:10px;background:var(--canvas)}
.v2-compare small{margin-bottom:4px;color:var(--text-sub);font-size:.86rem;font-weight:570}
.v2-compare strong{display:block;font-weight:670;white-space:pre-wrap}
.v2-compare .v2-off{background:var(--fail-surface)}
.v2-compare .v2-off small,.v2-compare .v2-off strong{color:var(--fail-text)}
.v2-compare+p{margin:14px 0 6px}
.v2-actions{display:flex;flex-wrap:wrap;align-items:center;gap:13px;margin:23px 0 11px}
.v2-failure strong a{color:inherit;text-decoration:none}
.v2-failure strong a:hover{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-failure-mark{flex:none;display:inline-flex;color:var(--tone-text)}
.v2-lock svg{vertical-align:-3px}
.v2-fine{color:var(--text-muted);font-size:.86rem}
.v2-fine .v2-link{min-height:24px;font-size:inherit}
.v2-symbol{flex:none;display:grid;place-items:center;width:37px;height:37px;border-radius:10px;background:var(--tint);color:var(--action)}
.light .v2-look-1{background:var(--run-surface);color:var(--run-text)}
.light .v2-look-2{background:var(--warn-surface);color:var(--warn-text)}
.light .v2-look-3{background:var(--pass-surface);color:var(--pass-text)}
@media(max-width:1150px){.v2-cols{gap:15px;grid-template-columns:226px minmax(0,1fr)}.v2-surface{padding:20px}}
@media(max-width:750px){
.v2-cols,.v2-compare{grid-template-columns:minmax(0,1fr)}
.v2-entry{flex-wrap:wrap;gap:8px 14px}
.v2-entry-text{flex-basis:70%}
}
@media(max-width:630px){
.v2-sheet{padding:0 13px}.v2-surface{padding:17px}.v2-blank{padding:18px}
.v2-section-title h2{font-size:1.1rem}
.v2-btn{min-height:40px}
}
`
