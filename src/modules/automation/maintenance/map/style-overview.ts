/** Page frame and first screen: top bar, title, panels, chart and counts. */
export const overviewStyle = `
.wrap{width:100%;max-width:1440px;margin:0 auto;padding:0 64px}
.topbar{position:sticky;top:0;z-index:5;background:var(--panel);border-bottom:1px solid var(--line)}
.topbar .wrap{display:flex;align-items:center;min-height:76px}
.brand{display:flex;flex:none;align-items:center;gap:10px;margin:0;padding-right:52px;border-right:1px solid var(--line);font-size:21px;line-height:28px;font-weight:600;letter-spacing:-0.5px}
.logo{width:38px;height:36px;color:var(--action)}
.topbar nav{flex:1;min-width:0;padding-left:38px}
.tabs{display:flex;flex-wrap:wrap;gap:0 52px;margin:0;padding:0;list-style:none}
.tabs li{margin:0}
.tabs a{display:flex;align-items:center;min-height:76px;border:solid transparent;border-width:3px 0;color:var(--muted);font-weight:500;text-decoration:none}
.tabs a:hover{color:var(--text)}
body:not(:has(:target)) .tabs a[href="#visao-geral"],body:has(#visao-geral:target) .tabs a[href="#visao-geral"],body:has(#matriz:target) .tabs a[href="#matriz"],body:has(#revisoes:target) .tabs a[href="#revisoes"],body:has(#secoes:target) .tabs a[href="#secoes"]{border-bottom-color:var(--action);color:var(--action);font-weight:600}
.theme{display:flex;flex:none;gap:2px;margin:0;padding:3px;border:0;border-radius:999px;background:var(--bg)}
.theme label{position:relative}
.theme input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.theme input+span{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;color:var(--muted)}
.theme input:checked+span{background:var(--selected);color:var(--action)}
.theme input:hover+span{color:var(--text)}
.theme input:focus-visible+span{outline:3px solid var(--action);outline-offset:1px}

.page{padding-top:30px;padding-bottom:40px}
.hero{display:flex;align-items:center;justify-content:space-between;gap:16px 32px;margin-bottom:26px}
.hero>div{min-width:0}
.crumb{display:block;margin-top:2px;color:var(--muted);font-size:16px;line-height:24px;font-weight:400;letter-spacing:0}
.crumb i{padding:0 8px;font-style:normal}
.hero-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:8px 0 0;color:var(--muted);font-size:14px;line-height:20px}
.button{display:inline-flex;flex:none;align-items:center;justify-content:space-between;gap:32px;min-height:46px;padding:8px 18px;border-radius:10px;background:var(--action);color:var(--on-action);font-weight:600;text-decoration:none}
.button:hover{background:var(--action-hover)}

.panel{min-width:0;padding:28px;border:1px solid var(--line);border-radius:18px;background:var(--panel)}
.panel h2{margin:0;font-size:22px;line-height:28px;font-weight:600;letter-spacing:-0.5px}
.panel-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 16px}
.panel-head+*{margin-top:18px}
.overview{display:grid;grid-template-columns:minmax(0,828fr) minmax(0,460fr);gap:24px}

.highlight{position:relative;overflow:hidden;padding:26px 32px;border-color:transparent;background:var(--highlight);color:var(--on-highlight)}
.highlight h2{font-size:18px;line-height:26px;letter-spacing:0}
.highlight-text{position:relative;max-width:50%;align-content:center;height:100%}
.waves{position:absolute;top:0;right:0;width:50%;height:100%}
.score{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 16px;margin:4px 0 12px;font-variant-numeric:tabular-nums}
.score b{font-size:78px;line-height:86px;font-weight:600;letter-spacing:-3px}
.score span{font-size:34px;line-height:42px;font-weight:500;opacity:0.86}
.note{display:flex;gap:10px;margin:0;font-weight:600}
.note .icon{flex:none;width:20px;height:20px;margin-top:1px}
.note.good .icon{padding:3px;border-radius:50%;background:#b9f5dc;color:#0b4a38;stroke-width:2.4}
.open-proofs{margin:4px 0 0;font-weight:500}
.fine{margin:6px 0 0;font-size:14px;line-height:20px}

.fresh{color:var(--gap);font-size:14px;line-height:20px;font-weight:500}
.fresh::before{content:"";display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:currentColor}
.fresh.current{color:var(--good)}
.metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;padding:16px 0;border:solid var(--line);border-width:1px 0}
.metrics.single{grid-template-columns:minmax(0,1fr)}
.metrics>div+div{padding-left:24px;border-left:1px solid var(--line)}
.metrics p{margin:0;font-size:14px;line-height:20px}
.metrics .metric b{font-size:36px;line-height:44px;font-weight:600;letter-spacing:-1px}
.metrics .metric span{margin-left:6px;color:var(--muted);font-size:20px}
.run-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:14px 0 10px;font-size:14px;line-height:20px}
.run-line strong{margin-left:auto}
.run-line .icon{color:var(--muted)}
.run .tech{margin:0;border:0;background:none;font-size:14px}
.run .tech>summary{padding:6px 0;color:var(--muted)}
.run .tech>.body{padding:0}

.modules .chart-rows{margin-top:16px;border-top:1px solid var(--line)}
.legend{display:flex;flex-wrap:wrap;gap:8px 28px;margin:14px 0;padding:0;list-style:none}
.legend li{min-width:0;margin:0}
.legend.chart{color:var(--muted);font-size:14px;line-height:20px;font-variant-numeric:tabular-nums}
.key{display:inline-block;width:12px;height:12px;margin-right:9px;border-radius:3px;vertical-align:-1px;background:var(--mark)}
.module{display:grid;grid-template-columns:24px minmax(0,150px) minmax(0,1fr) minmax(0,96px) 18px;align-items:center;gap:14px;min-height:67px;padding:8px 6px 8px 0;border-radius:10px;color:var(--text);text-decoration:none}
.module:hover{background:var(--selected)}
.module>.icon{width:24px;height:24px;color:var(--muted)}
.module>.icon:last-child{width:18px;height:18px;color:var(--action)}
.module-name strong{display:block;font-size:16px;line-height:22px;font-weight:600}
.module-name strong::first-letter{text-transform:uppercase}
.module-name small{display:block;color:var(--muted);font-size:13px;line-height:20px}
.module-open{font-weight:600;font-variant-numeric:tabular-nums}
.module-open span{display:block}
.bar{display:flex;min-width:0;height:23px}
.seg{flex:0 1 auto;width:calc(100% * var(--n) / var(--max));background-image:linear-gradient(90deg,var(--mark) 0 78%,transparent 78%);background-size:calc(100% / var(--n)) 100%}
.dense .seg{min-width:3px;background:var(--mark)}
.seg,.key{print-color-adjust:exact;-webkit-print-color-adjust:exact}
.proven{--mark:var(--chart-proven)}.gap{--mark:var(--chart-gap)}.failed{--mark:var(--chart-failed)}.doubtful{--mark:var(--chart-doubt)}
.recommended{--mark:var(--chart-idle)}.declared{--mark:var(--chart-declared)}.not-assessed{--mark:var(--chart-quiet)}.not-applicable{--mark:var(--line)}
.note-line{margin:12px 0 0;font-size:13px;line-height:20px}

.featured>p{margin:8px 0 18px}
.featured-list{margin:0;padding:0;border-top:1px solid var(--line);list-style:none}
.featured-list li{margin:0;border-bottom:1px solid var(--line)}
.featured-list a{display:flex;align-items:center;gap:15px;padding:18px 0;color:var(--text);text-decoration:none}
.featured-list a:hover strong{color:var(--action)}
.featured-list a>.icon{flex:none;width:18px;height:18px;color:var(--action)}
.featured-text{flex:1;min-width:0}
.featured-text strong{display:block;font-size:16px;line-height:24px;font-weight:600}
.featured-text>span{display:block;color:var(--muted);font-size:13px;line-height:20px}
.badge{display:grid;flex:none;place-items:center;width:42px;height:42px;border-radius:10px}
.badge.bad{background:var(--bad-soft);color:var(--bad)}.badge.doubt{background:var(--doubt-soft);color:var(--doubt)}.badge.gap{background:var(--gap-soft);color:var(--gap)}
.featured>.more{margin:14px 0 0}

.counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:12px;margin:24px 0 0;padding:0;list-style:none}
.counts li{min-width:0;margin:0;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.counts .name{display:block;color:var(--muted);font-size:14px;line-height:20px;font-weight:500}
.counts b{display:block;font-size:28px;line-height:36px;font-weight:600;font-variant-numeric:tabular-nums}
.counts small{display:block;color:var(--muted);font-size:13px;line-height:18px}
.counts .bad b{color:var(--bad)}.counts .doubt b{color:var(--doubt)}.counts .gap b{color:var(--gap)}
.index{margin:24px 0;padding:20px 28px;border:1px solid var(--line);border-radius:18px;background:var(--panel)}
.index h2{margin:0 0 8px;font-size:16px;line-height:24px}
.index ul{display:flex;flex-wrap:wrap;gap:0 24px;margin:0;padding:0;list-style:none}
.index li{margin:0}
.index a{display:inline-block;padding:5px 0}
.foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 24px;margin-top:40px;color:var(--muted);font-size:14px;line-height:20px}
.foot p{margin:0}
.mono{font-family:var(--mono);font-size:13px}

@media (max-width:1240px){.brand{padding-right:24px}.topbar nav{padding-left:24px}.tabs{gap:0 28px}}
@media (max-width:1024px){
.wrap{padding:0 32px}
.topbar{position:static}
.topbar .wrap{flex-wrap:wrap;justify-content:space-between}
.brand{min-height:60px;border:0}
.topbar nav{flex:1 0 100%;order:3;padding:0}
.tabs a{min-height:46px}
.page{padding-top:24px}
.overview{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){
.wrap{padding-inline:14px}
.brand{padding:0;font-size:18px}
.tabs{gap:0 16px;justify-content:space-between}
.hero{flex-direction:column;align-items:stretch}
.score b{font-size:54px;line-height:62px;letter-spacing:-2px}
.score span{font-size:26px;line-height:34px}
.panel,.highlight,.index{padding:20px 16px}
.highlight-text{max-width:none}
.waves{display:none}
.metrics>div+div{padding-left:14px}
.module{grid-template-columns:22px minmax(0,1fr) auto 18px;gap:6px 10px;padding:12px 0}
.module .bar{grid-column:1/-1;grid-row:2}
.legend{gap:6px 16px}
}
`
