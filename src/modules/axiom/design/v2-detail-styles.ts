/** Progress band, phases, test lines, agents and result of one investigation. */
export const detailStyles = `
.v2-part{display:contents}
.v2-stream,.v2-side{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:17px;min-width:0}
.v2-notices{display:grid;gap:12px}
.v2-notices:not(:empty){margin-bottom:22px}
.v2-block{min-width:0;padding:23px 26px;background:var(--panel);border:1px solid var(--line);border-radius:15px;scroll-margin-top:24px;overflow-wrap:anywhere}
.v2-block p{max-width:none;line-height:1.57;color:var(--text)}
.v2-block .v2-quiet,.v2-block small{color:var(--text-muted);font-size:.86rem;line-height:1.45}
.v2-block:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.v2-literal{white-space:pre-wrap;overflow-wrap:anywhere}
.v2-groups{display:grid;grid-template-columns:minmax(0,1fr);gap:32px}

.v2-band{margin-bottom:22px;padding:18px 23px 15px}
.v2-band-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px}
.v2-band-now{display:flex;align-items:center;gap:14px;min-width:0;flex:1 1 260px}
.v2-band-now>svg{color:var(--progress)}
.v2-band-now.working>svg{animation:spin 1.2s linear infinite}
.v2-band h2{margin-top:3px;font-size:1.14rem;font-weight:720;line-height:1.3;letter-spacing:-.02em}
.v2-band progress{display:block;width:100%;height:6px;margin:16px 0 0;border:0;border-radius:5px;overflow:hidden;appearance:none;background:var(--dim)}
.v2-band progress::-webkit-progress-bar{background:var(--dim)}
.v2-band progress::-webkit-progress-value{background:var(--progress);transition:width .3s}
.v2-band progress::-moz-progress-bar{background:var(--progress)}

.v2-side .v2-block{padding:18px 14px}
.v2-phases{margin:0;padding:0;list-style:none}
.v2-phases li{margin:0}
.v2-phases a,.v2-phases span.v2-phase{display:flex;align-items:center;gap:10px;min-height:43px;padding:0 9px;border-radius:8px;color:var(--text-sub);font-size:.905rem;font-weight:560;text-decoration:none}
.v2-phases a>svg:last-child{margin-left:auto}
.v2-phases a:hover{background:var(--hover);color:var(--action)}
.v2-phases .done svg:first-child{color:var(--pass-text)}
.v2-phases .next .v2-phase{color:var(--text-muted)}
.v2-phases .now a{background:var(--selected);color:var(--action);font-weight:700}
.v2-phases small{margin-left:auto;font-size:.76rem;color:inherit}

.v2-guide label{display:flex;align-items:center;gap:9px;font-size:.975rem;font-weight:720}
.v2-guide label svg{color:var(--action)}
.v2-guide textarea{min-height:70px;margin:13px 0 9px;padding:10px;border:1px solid var(--control);border-radius:9px;background:var(--canvas);font-size:.95rem}
.v2-guide button{width:100%}
.v2-sent{margin:12px 0 0;padding:0;list-style:none;font-size:.86rem}
.v2-sent li{margin:0;padding:9px 0;border-top:1px solid var(--line)}
.v2-foot{display:grid;justify-items:start;gap:12px;padding:0 7px}
.v2-foot p{font-size:.86rem;color:var(--text-muted)}

.v2-line{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 0;border-top:1px solid var(--line);color:inherit;text-decoration:none}
.v2-line>div{min-width:0}
.v2-line:last-child{padding-bottom:4px}
.v2-line strong{display:block;font-weight:670}
.v2-line small{margin-top:3px}
.v2-line small.v2-off{color:var(--fail-text)}
.v2-line small.v2-ok{color:var(--pass-text)}
a.v2-line:hover strong{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-line.now{padding:14px 12px;border-color:transparent;border-radius:9px;background:var(--selected)}
.v2-line.now strong{color:var(--action)}

.v2-agent{padding:16px 0;border-top:1px solid var(--line)}
.v2-agent:last-child{padding-bottom:2px}
.v2-agent-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px}
.v2-agent-name{display:flex;align-items:center;gap:11px;min-width:0}
.v2-agent-name>svg{color:var(--action)}
.v2-answer{margin-top:12px;padding:14px 16px;border-radius:9px;background:var(--canvas)}
.v2-answer>small{margin-bottom:6px}
.v2-answer>small.v2-off{color:var(--fail-text)}
.v2-answer p+p{margin-top:9px}
.v2-task{margin-top:7px}
.v2-raw>summary{min-height:36px;font-size:.84rem}
.v2-raw pre{max-height:420px;margin:6px 0 0;overflow:auto;font:500 .79rem/1.6 var(--mono);color:var(--text-sub);white-space:pre-wrap;overflow-wrap:anywhere}
.v2-shot{display:block;max-width:100%;height:auto;margin-top:14px;border:1px solid var(--line);border-radius:9px}

.v2-start form{display:grid;gap:18px;justify-items:start}
.v2-start form>*{width:100%}
.v2-start form>button{width:auto}
.v2-resolution pre .v2-new{color:var(--pass-text)}
.v2-resolution pre .v2-gone{color:var(--fail-text)}
.v2-rule{margin:12px 0;padding:12px 14px;border-radius:8px;background:var(--canvas)}
.v2-block .v2-rule p{color:var(--text-sub)}
.v2-block ul,.v2-block ol{margin:0;color:var(--text-sub)}
.v2-block h3{margin:20px 0 9px;font-size:1.02rem;font-weight:700}

.v2-verdict{padding:30px}
.v2-verdict>.v2-block-title h2,.v2-verdict>div:first-child h2{font-size:1.42rem}
.v2-finding{max-width:71ch;font-size:1.05rem}
.v2-resolution{margin-top:25px;padding:18px;border-radius:10px;background:var(--canvas)}
.v2-resolution pre{margin:14px 0 12px;padding:15px 16px;border-radius:8px;background:var(--panel);font:500 .81rem/1.7 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.v2-how{margin-top:25px}
.v2-how a,.v2-how div.v2-step{display:flex;align-items:flex-start;gap:10px;min-height:32px;padding:5px 0;color:var(--text-sub);text-decoration:none}
.v2-how svg{flex:none;margin-top:3px;color:var(--text-muted)}
.v2-how a:hover{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-end{display:flex;flex-wrap:wrap;gap:15px;margin-top:25px;padding-top:21px;border-top:1px solid var(--line)}

.v2-more>summary,.v2-log>summary{font-size:.95rem;font-weight:650}
.v2-log>summary{color:var(--text)}
.v2-more{margin-top:18px}
.v2-more>.v2-stream{margin-top:16px}
.v2-records{margin:12px 0 0;padding:0;list-style:none}
.v2-records li{display:grid;grid-template-columns:76px minmax(90px,150px) minmax(0,1fr);gap:4px 14px;margin:0;padding:10px 0;border-top:1px solid var(--line);font-size:.9rem}
.v2-records time,.v2-records span{color:var(--text-muted)}
#v2-ready{position:fixed;right:22px;bottom:22px;z-index:5;display:flex;align-items:center;gap:14px;padding:13px 19px;border-radius:9px;background:var(--text);color:var(--canvas);font-weight:620}
#v2-ready a{color:inherit;text-decoration:underline}

@media(min-width:751px) and (min-height:720px){.v2-side{position:sticky;top:18px;align-self:start}}
@media(max-width:1150px){.v2-stream .v2-block,.v2-verdict{padding:20px}}
@media(max-width:750px){
.v2-side{display:contents}
.v2-guide,.v2-foot{order:3}
.v2-phases{display:flex;flex-wrap:wrap;gap:6px 8px}
.v2-phases a,.v2-phases span.v2-phase{min-height:36px;gap:5px;padding:0 7px;font-size:.81rem}
.v2-phases a>svg:last-child:not(:first-child),.v2-phases small{display:none}
.v2-line{flex-wrap:wrap}
.v2-records li{grid-template-columns:auto minmax(0,1fr)}
.v2-records li>:last-child{grid-column:1/-1}
}
@media(max-width:520px){
.v2-stream .v2-block,.v2-verdict{padding:17px}
.v2-resolution{padding:14px}
.v2-end>*,.v2-end form button{width:100%}
}
`
