/** Main page: ticket cards and thirty days of each automation. The page of one run. */
const cards = `
main>.v2-section+.v2-section{margin-top:16px}
.v2-tickets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}
.v2-ticket{display:flex;flex-direction:column;min-width:0;padding:19px 20px;background:var(--panel);border:1px solid var(--line);border-radius:14px;transition:border-color .15s}
.v2-ticket:hover{border-color:var(--line-strong)}
.v2-ticket-head,.v2-ticket-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
.v2-ticket-id{display:flex;flex-wrap:wrap;align-items:center;gap:4px 9px;min-width:0;color:var(--text-muted);font-size:.86rem}
.v2-ticket-id b{display:inline-flex;align-items:center;gap:5px;color:var(--text-sub);font-weight:630}
.v2-ticket-id b+span::before{content:'';display:inline-block;width:3px;height:3px;margin-right:9px;border-radius:50%;background:var(--line-strong);vertical-align:middle}
.v2-priority{flex:none;display:inline-flex;align-items:center;gap:4px;color:var(--tone-text);font-size:.797rem;font-weight:660}
.v2-priority svg{stroke-width:3.5}
.v2-priority.tone-warn path:nth-child(3),.v2-priority.tone-run path:nth-child(n+2){opacity:.22}
.v2-ticket h3{margin:18px 0 7px;font-size:1.129rem;font-weight:720;line-height:1.25;letter-spacing:-.026em}
.v2-ticket h3 a{color:var(--text);text-decoration:none}
.v2-ticket h3 a:hover{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-ticket p{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;margin-bottom:22px;color:var(--text-sub);font-size:.93rem;line-height:1.45}
.v2-ticket-foot{margin-top:auto}
.v2-ticket-foot small{font-size:.822rem}
.v2-ticket-foot .v2-btn{min-height:34px;padding:0 12px;font-size:.875rem}
.v2-ticket-foot .v2-arrow{padding:0 8px}
.v2-more-tickets{margin-top:14px}
@media(max-width:1250px){.v2-tickets{gap:12px}.v2-ticket{padding:16px}.v2-ticket h3{font-size:1.06rem}}
@media(max-width:830px){.v2-tickets{grid-template-columns:minmax(0,1fr)}.v2-ticket h3{margin:10px 0 5px}.v2-ticket p{margin-bottom:12px}}
@media(max-width:630px){.v2-ticket{padding:14px}.v2-ticket-foot .v2-btn{min-height:40px}}
`
const calendar = `
.v2-history{--side:22px;background:var(--panel);border:1px solid var(--line);border-radius:14px}
.v2-history-tools{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;min-height:63px;padding:12px var(--side);border-bottom:1px solid var(--line)}
.v2-history-tools .v2-row{color:var(--text-sub);font-size:.917rem}
.v2-toggle{display:inline-flex;align-items:center;gap:7px;min-height:34px;padding:0 10px;border-radius:9px;color:var(--text-sub);font-size:.862rem;font-weight:620;text-decoration:none}
.v2-toggle:hover{background:var(--hover);color:var(--action)}
.v2-toggle[aria-current]{background:var(--selected);color:var(--action)}
.v2-suite{display:grid;align-items:center;grid-template-columns:minmax(170px,1.7fr) minmax(112px,1fr) minmax(260px,3.5fr) 74px 26px;gap:18px;padding:0 var(--side)}
.v2-suite-head{min-height:45px;background:color-mix(in srgb,var(--canvas) 70%,var(--panel));color:var(--text-muted);font-size:.816rem;font-weight:590}
.v2-suite-head>span:nth-child(4),.v2-total{text-align:center}
.v2-ticks,.v2-days{display:grid;grid-template-columns:repeat(30,1fr);align-items:center;min-width:0}
.v2-ticks small{width:0;overflow:visible;white-space:nowrap;overflow-wrap:normal;font-size:.76rem;font-weight:520}
.v2-ticks small:last-child{justify-self:end;direction:rtl;transform:translateX(8px)}
.v2-suite-row{min-height:79px;border-top:1px solid var(--line)}
.v2-suite-row:hover{background:color-mix(in srgb,var(--hover) 50%,var(--panel))}
.v2-suite-row a{color:var(--text);text-decoration:none}
.v2-suite-name{display:flex;align-items:center;gap:11px;min-width:0;padding:12px 0}
.v2-suite-name>span:last-child,.v2-latest{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0}
.v2-suite-name strong{font-size:.985rem;font-weight:670;line-height:1.21;letter-spacing:-.014em}
.v2-suite-name:hover strong,.v2-total:hover{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-suite-name small,.v2-latest small{font-size:.8rem}
.v2-latest.failed .v2-status{margin-left:-8px;padding:3px 8px;border-radius:7px;background:var(--fail-surface);font-weight:700}
.v2-latest.failed:hover .v2-status{text-decoration:underline;text-underline-offset:3px}
.v2-days{height:46px}
.v2-day{display:flex;align-items:center;height:42px;min-width:0;padding:0 1.55px}
.v2-cell{display:block;width:100%;height:10px;border-radius:3px;background:var(--dim);transition:height .17s cubic-bezier(.2,.9,.2,1),background-color .17s}
.v2-cell.pass{height:26px;background:var(--bar-pass)}
.v2-cell.fail{height:34px;background:var(--bar-fail)}
.v2-cell.run{height:30px;background:var(--bar-run)}
.v2-cell.other{height:18px;background:var(--idle-fill)}
.v2-cell.unread{outline:1px dashed var(--line-strong);background:transparent}
.v2-day:hover .v2-cell,.v2-day:focus-visible .v2-cell{height:37px}
.v2-day.highlight .v2-cell{outline:2px solid var(--text);outline-offset:1px}
.v2-total{font-weight:660}
.v2-total span{display:none}
.v2-legend{display:flex;flex-wrap:wrap;align-items:center;gap:10px 21px;padding:15px var(--side);border-top:1px solid var(--line);color:var(--text-muted);font-size:.8rem}
.v2-legend span{display:inline-flex;align-items:center;gap:6px}
.v2-legend .v2-cell{width:10px;height:10px}
.v2-legend small{margin-left:auto;font-size:.8rem}
.v2-history .v2-blank{padding:22px var(--side);border:0;background:none}
.v2-history>.v2-fine{padding:0 var(--side) 14px}
#tip{position:fixed;z-index:18;padding:7px 12px;border-radius:7px;background:var(--text);color:var(--canvas);font-size:.835rem;font-weight:560;pointer-events:none}
@media(max-width:1250px){.v2-history{--side:16px}.v2-suite{gap:12px;grid-template-columns:minmax(163px,1.75fr) minmax(104px,1.15fr) minmax(237px,3.3fr) 63px 25px}.v2-day{padding:0 1px}}
@media(max-width:830px){
.v2-suite{grid-template-columns:minmax(0,1fr) auto auto 28px;gap:5px 18px}
.v2-suite-row{padding-block:13px}.v2-suite-name{padding:0}
.v2-days{grid-area:2/1/3/5}.v2-suite-head{display:none}
.v2-total{color:var(--text-muted);font-size:.84rem;font-weight:520}.v2-total span{display:inline}
}
@media(max-width:630px){
.v2-suite{grid-template-columns:minmax(0,1fr) auto;gap:8px 5px}
.v2-days{grid-area:2/1/3/3}.v2-expand{display:none}
.v2-total{grid-column:1/3;justify-self:start;display:inline-flex;align-items:center;gap:4px;min-height:40px}
.v2-latest{align-items:flex-end}.v2-legend small{flex-basis:100%;margin:0}
}
@media(max-width:385px){.v2-suite-row .v2-symbol{display:none}}
`
const runPage = `
.v2-days-picker{display:flex;flex-wrap:wrap;gap:6px}
.v2-days-picker select{flex:1;width:auto;min-width:0;min-height:39px;border-color:var(--control);background:var(--panel)}
.v2-branch{display:flex;flex-wrap:wrap;align-items:center;gap:13px;margin-bottom:22px;color:var(--text-sub)}
.v2-branch>span{display:inline-flex;align-items:center;gap:9px}
.v2-branch>.v2-link{margin-left:auto}
.v2-jobs{padding:18px 14px}
.v2-jobs .v2-block-title{padding:0 9px}
.v2-job{display:flex;align-items:center;gap:9px;min-height:48px;padding:9px 12px;border-radius:8px;color:var(--text);font-size:.9rem;font-weight:620;text-decoration:none}
.v2-job:hover{background:var(--hover);color:var(--action)}
.v2-job>svg:first-child{color:var(--tone-text)}
.v2-job.tone-run>svg:first-child{animation:spin 1.6s linear infinite}
.v2-job>svg:last-child{margin-left:auto;transition:transform .2s}
.v2-job:hover>svg:last-child{transform:translateX(3px)}
.v2-job[aria-current]{background:var(--selected);color:var(--action)}
#job>.v2-block-title{padding-bottom:17px;border-bottom:1px solid var(--line)}
.v2-failed-count{color:var(--fail-text);font-size:.9rem;font-weight:620}
.v2-evidence h3{margin:6px 0;font-size:1.33rem;font-weight:720;line-height:1.2;letter-spacing:-.027em}
.v2-evidence details,.v2-job-log{padding:16px 0;border-bottom:1px solid var(--line)}
.v2-evidence summary,.v2-job-log summary,.v2-run-more>summary{color:var(--text);font-size:.95rem;font-weight:650}
.v2-other-tests{margin-top:20px}
.v2-other-tests .v2-entry{padding:11px 6px}
.v2-run-more{margin-top:18px}
.v2-run-more>summary{color:var(--action)}
.v2-run-more>div{margin-top:16px}
@media(max-width:750px){.v2-jobs{display:grid;grid-template-columns:1fr 1fr;gap:5px}.v2-jobs .v2-block-title{grid-column:span 2;margin-bottom:4px}.v2-job{padding:7px}.v2-job>svg:last-child{display:none}}
@media(max-width:520px){.v2-branch>.v2-link{margin-left:0}.v2-days-picker{width:100%}}
@media(max-width:390px){.v2-jobs{display:block}}
`
export const v2PanelStyles = cards + calendar + runPage
