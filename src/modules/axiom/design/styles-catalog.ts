/** Path of the page, tiles, tabs, server search and statements. */
export const catalogStyles = `
.crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-8);min-width:0}
.crumbs a{display:inline-flex;align-items:center;min-height:44px;color:var(--action);text-decoration:none}
.crumbs a:hover{text-decoration:underline}
.crumbs a.top-product{color:var(--text);font-weight:var(--weight-medium)}
.crumbs span[aria-hidden]{color:var(--control)}
.tile{flex:none;width:44px;height:44px;display:grid;place-items:center;border-radius:var(--radius-control);background:var(--tone-surface);color:var(--tone-text)}
.asset{display:flex;align-items:center;gap:var(--space-16);min-width:0}
.asset .two{min-width:0}
.asset .two>span{font:var(--weight-medium) var(--type-item)}
.asset a{text-decoration:none}
tr:hover .asset a{color:var(--action)}
.row-arrow{display:inline-flex;color:var(--action)}
.tabs-bar{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:var(--space-12) var(--space-24);border-bottom:1px solid var(--line)}
.tabs-bar .search{flex:0 1 340px;margin-bottom:var(--space-12)}
.tabs{display:flex;flex-wrap:wrap;gap:var(--space-4) var(--space-24)}
.tabs a{display:inline-flex;align-items:center;gap:var(--space-8);min-height:44px;padding:0 var(--space-4);margin-bottom:-1px;border-bottom:2px solid transparent;color:var(--text-muted);font-weight:var(--weight-medium);text-decoration:none}
.tabs a:hover{color:var(--text)}
.tabs a[aria-current]{border-color:var(--action);color:var(--action)}
.search button{flex:none;display:inline-grid;place-items:center;width:44px;min-height:42px;margin-left:calc(-1 * var(--space-16));padding:0;border:0;border-radius:var(--radius-control);background:transparent;color:inherit;cursor:pointer}
.search button:hover{color:var(--action)}
.search:has(button:focus-visible){outline:0}
.statement{display:flex;align-items:flex-start;gap:var(--space-16);padding:var(--space-20) var(--space-24);border-radius:var(--radius-panel);background:var(--tone-surface);color:var(--tone-text)}
.statement>.icon{margin-top:var(--space-12)}
.statement>div{min-width:0;display:grid;gap:var(--space-4)}
.statement h2{font:var(--weight-medium) var(--type-item);color:var(--tone-text)}
.statement p{color:var(--text)}
@media(max-width:1020px){
.crumbs{display:none}
}
@media(max-width:740px){
.asset{gap:var(--space-12)}
.tabs-bar .search{flex-basis:100%;max-width:none}
.statement{padding:var(--space-16)}
}
`
