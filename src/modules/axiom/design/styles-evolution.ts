/** Product switcher, whole-row links, dated history, filters, fields and logs. */
export const evolution = `
tbody tr:has(th a){position:relative}
tbody th a::after{content:'';position:absolute;inset:0}
tbody td a,tbody td form{position:relative;z-index:1}
tbody tr:not(:has(a,button)):hover{background:transparent}
.switcher{position:relative;margin-bottom:27px}
.switcher summary{width:100%;min-height:58px;padding:var(--space-12);gap:var(--space-12);background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-panel);color:var(--text)}
.switcher summary::before{order:3;margin-left:auto;transform:rotate(45deg)}
.switcher[open]>summary::before{transform:rotate(-135deg)}
.switcher ul{margin:var(--space-8) 0 0;padding:0;list-style:none}
.switcher li{margin:0}
.switcher li a{display:flex;align-items:center;gap:var(--space-12);min-height:44px;padding:0 var(--space-12);border-radius:var(--radius-control);color:var(--text);text-decoration:none}
.switcher li a:hover{background:var(--raised)}
.switcher li a[aria-current]{background:var(--selected);color:var(--action);font-weight:var(--weight-medium)}
.group a .count{margin-left:auto;padding:0 var(--space-8);border-radius:var(--radius-tag);background:var(--raised);color:var(--text);font:var(--weight-medium) var(--type-label)}
.timeline{flex:1 1 200px;min-width:0;max-width:360px}
.timeline ol{display:flex;margin:0;padding:0;list-style:none}
.timeline li{flex:1;margin:0}
.timeline a{display:flex;align-items:flex-end;height:44px;margin:0;padding:var(--space-8) 2px;border-radius:var(--radius-mark)}
.timeline a:hover{background:var(--selected)}
.timeline i{flex:1;height:14px;border-radius:var(--radius-mark);background:var(--tone-fill)}
.timeline .full{height:28px}
.timeline p{max-width:none;display:flex;justify-content:space-between;gap:var(--space-8);font:var(--weight-regular) var(--type-label)}
.timeline-large{max-width:none}
.filters{display:flex;flex-wrap:wrap;gap:var(--space-8)}
.filter{display:inline-flex;align-items:center;gap:var(--space-8);min-height:44px;padding:0 var(--space-16);border:1px solid var(--control);border-radius:var(--radius-control);color:var(--text);text-decoration:none;font-weight:var(--weight-medium)}
.filter:hover{border-color:var(--action)}
.filter span{color:var(--text-muted);font-weight:var(--weight-regular)}
.filter[aria-current]{border-color:var(--action);background:var(--selected);color:var(--action)}
.input{width:100%;min-height:44px;padding:0 var(--space-16);border:1px solid var(--control);border-radius:var(--radius-control);background:var(--canvas);color:var(--text);font:var(--weight-regular) var(--type-body)}
.input.mono{font:500 13px/20px var(--mono)}
.log{margin:0;max-height:420px;overflow:auto;padding:var(--space-16);border:1px solid var(--line);border-radius:var(--radius-control);background:var(--canvas);color:var(--text);font:500 13px/20px var(--mono);overflow-wrap:normal}
.progress{appearance:none;display:block;width:100%;height:var(--space-8);border:0;border-radius:var(--radius-mark);overflow:hidden;background:var(--line)}
.progress::-webkit-progress-bar{background:var(--line)}
.progress::-webkit-progress-value{background:var(--run-fill)}
.progress::-moz-progress-bar{background:var(--run-fill)}
.stale{color:var(--warn-text)}
`
