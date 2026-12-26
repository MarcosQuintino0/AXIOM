/** Page frame: menu, top bar and content column. */
const frame = `
:root{--menu:222px;--page:clamp(24px,3.1vw,58px)}
.app{margin-left:var(--menu);min-height:100vh}
.skip{position:absolute;left:var(--space-8);top:-100px;z-index:12;padding:var(--space-12) var(--space-16);background:var(--action);color:var(--on-action);border-radius:var(--radius-control)}
.skip:focus{top:var(--space-8)}
.rail{position:fixed;inset:0 auto 0 0;z-index:9;width:var(--menu);overflow:auto;display:flex;flex-direction:column;padding:0 15px 18px;background:var(--rail);border-right:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;padding:26px 11px 30px}
.rail nav{display:grid;gap:5px}
.rail nav a,.rail-foot a{display:flex;align-items:center;gap:12px;min-height:44px;padding:10px 13px;border-radius:9px;color:var(--text-sub);font-size:.96rem;font-weight:550;text-decoration:none;transition:color .14s,background-color .14s}
.rail nav a:hover,.rail-foot a:hover{background:var(--hover);color:var(--action)}
.rail a[aria-current=page]{background:var(--selected);color:var(--action);font-weight:700}
.rail .count{margin-left:auto;padding:0 6px;border-radius:6px;background:var(--selected);color:var(--action);font-size:12px;font-weight:720}
.rail a[aria-current] .count{background:var(--panel)}
.rail-foot{margin-top:auto;padding-top:14px;border-top:1px solid var(--line)}
.rail nav+.rail-foot{margin-top:auto}
.topbar{display:flex;align-items:center;justify-content:space-between;gap:var(--space-12);height:76px;padding:0 var(--page);background:var(--rail);border-bottom:1px solid var(--line)}
.topbar>div{display:flex;align-items:center;gap:10px;min-width:0}
.topbar h1,.topbar p{margin:0;max-width:none;color:var(--text);font-size:1.5rem;font-weight:720;line-height:1.2;letter-spacing:-.027em}
.topbar .env{padding:3px 9px;border-radius:6px;background:var(--canvas);color:var(--text-muted);font-size:.765rem;font-weight:620;white-space:nowrap}
.topbar .read{color:var(--text-muted);font-size:.84rem;white-space:nowrap}
.topbar .read.stale{color:var(--warn-text)}
.icon-btn{flex:none;display:inline-grid;place-items:center;width:38px;height:38px;padding:0;border:0;border-radius:8px;background:none;color:var(--text-muted);cursor:pointer}
.icon-btn:hover{background:var(--hover);color:var(--action)}
#menu,#shade{display:none}
#theme .lucide-moon,.light #theme .lucide-sun{display:none}
.light #theme .lucide-moon{display:block}
form>p{margin-bottom:var(--space-12)}
main{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:var(--space-20);max-width:1520px;margin:0 auto;padding:32px var(--page) 60px;outline:none}
`
/** Panels, columns and headers of the screens that existed before the second version. */
const blocks = `
.page-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:var(--space-16)}
.page-head>div:first-child{min-width:0;display:grid;gap:var(--space-4)}
.panel{--pad:var(--space-24);min-width:0;padding:var(--pad);background:var(--panel);border:1px solid var(--line);border-radius:15px;display:flex;flex-direction:column;gap:var(--space-16)}
.panel-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--space-8) var(--space-16)}
.panel-head .link{margin:-10px 0}
.panel>.link:last-child,.panel>div:last-child>.link:only-child{margin-bottom:-12px}
main>div:first-child:has(>.link:only-child){margin:-8px 0 -16px}
.stack{display:flex;flex-direction:column;gap:var(--space-16);min-width:0}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12);min-width:0}
.split{display:flex;flex-wrap:wrap;align-items:flex-start;gap:var(--space-20)}
.split-main,.split-aside{display:flex;flex-direction:column;gap:var(--space-20);min-width:0}
.split-main{flex:999 1 520px}.split-aside{flex:1 1 300px}
`
const narrow = `
@media(max-width:1250px){:root{--menu:202px;--page:25px}.rail{padding-inline:12px}}
@media(max-width:1050px){
:root{--menu:0px}
.rail{width:235px;transform:translateX(-101%);visibility:hidden;transition:transform .2s,visibility .2s}
.rail.open{transform:none;visibility:visible;transition:transform .2s}
.rail.open~#shade{display:block;position:fixed;inset:0;z-index:8;background:color-mix(in srgb,var(--canvas) 70%,transparent)}
.rail .brand{padding-block:20px}
#menu{display:inline-grid}
.topbar{height:65px}
main{padding-top:23px}
}
@media(max-width:740px){
.panel{--pad:var(--space-16)}
.optional{display:none}
}
@media(max-width:630px){
:root{--page:16px}
.topbar{height:60px;padding:0 12px}
.topbar h1,.topbar p{font-size:1.24rem}
.topbar .read{display:none}
}
@media(max-width:390px){.topbar .env{display:none}}
`
export const layout = frame + blocks + narrow
