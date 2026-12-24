/** Page frame, menu, panels and columns. */
export const layout = `
.app{margin-left:240px;min-height:100vh}
.skip{position:absolute;left:var(--space-8);top:-100px;z-index:3;padding:var(--space-12) var(--space-16);background:var(--action);color:var(--on-action);border-radius:var(--radius-control)}
.skip:focus{top:var(--space-8)}
.rail{position:fixed;inset:0 auto 0 0;width:240px;overflow:auto;display:flex;flex-direction:column;gap:var(--space-24);padding:var(--space-24) var(--space-12);background:var(--rail);border-right:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:var(--space-12);min-height:44px;padding:0 var(--space-12)}
.product{display:flex;align-items:center;gap:var(--space-12);padding:var(--space-12);background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-panel)}
.product strong{display:block}
.avatar{flex:none;width:32px;height:32px;display:grid;place-items:center;background:var(--raised);border-radius:var(--radius-control);font:var(--weight-bold) var(--type-label)}
.rail nav{display:flex;flex-direction:column;gap:var(--space-20)}
.group{display:flex;flex-direction:column;gap:var(--space-4)}
.group p{padding:0 var(--space-12);font:var(--weight-regular) var(--type-label)}
.group a{display:flex;align-items:center;gap:var(--space-12);min-height:44px;padding:0 var(--space-12);border-radius:var(--radius-control);color:var(--text);text-decoration:none}
.group a:hover{background:var(--raised)}
.group a[aria-current]{background:var(--selected);color:var(--action);font-weight:var(--weight-medium)}
.topbar{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-8) var(--space-16);max-width:1584px;margin:0 auto;padding:var(--space-16) var(--space-32) 0;font:var(--weight-regular) var(--type-support);color:var(--text-muted)}
.top-product{display:inline-flex;align-items:center;min-height:44px;color:var(--text-muted);text-decoration:none}
.topbar .read{margin-left:auto}
#menu,.topbar .env,.top-brand{display:none}
form>p{margin-bottom:var(--space-12)}
#theme .icon-moon,.light #theme .icon-sun{display:none}
.light #theme .icon-moon{display:block}
main{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:var(--space-20);max-width:1584px;margin:0 auto;padding:var(--space-24) var(--space-32) var(--space-48)}
.page-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:var(--space-16)}
.page-head>div:first-child{min-width:0;display:grid;gap:var(--space-4)}
.panel{--pad:var(--space-24);min-width:0;padding:var(--pad);background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-panel);display:flex;flex-direction:column;gap:var(--space-16)}
.panel-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--space-8) var(--space-16)}
.panel-head .link{margin:-10px 0}
.panel>.link:last-child,.panel>div:last-child>.link:only-child{margin-bottom:-12px}
main>div:first-child:has(>.link:only-child){margin:-8px 0 -16px}
.stack{display:flex;flex-direction:column;gap:var(--space-16);min-width:0}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12);min-width:0}
.split{display:flex;flex-wrap:wrap;align-items:flex-start;gap:var(--space-20)}
.split-main,.split-aside{display:flex;flex-direction:column;gap:var(--space-20);min-width:0}
.split-main{flex:999 1 520px}.split-aside{flex:1 1 300px}
@media(max-width:1020px){
.app{margin-left:0;display:flex;flex-direction:column}
.topbar{order:-1;width:100%;padding:var(--space-12) var(--space-32);background:var(--rail);border-bottom:1px solid var(--line)}
#menu{display:inline-flex}.topbar .env{display:inline}.rail .brand,.top-product{display:none}
.top-brand{display:flex;align-items:center;gap:var(--space-8);min-height:44px}
.rail{position:static;display:none;width:auto;border-right:0;border-bottom:1px solid var(--line)}
.rail.open{display:flex}
main{width:100%}
}
@media(max-width:740px){
.topbar{padding:var(--space-8) var(--space-16)}
main{padding:var(--space-20) var(--space-16) var(--space-48)}
.panel{--pad:var(--space-16)}
.optional{display:none}
}
`
