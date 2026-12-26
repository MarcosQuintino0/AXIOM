/** Evidence of one case, review of the delivery and preferences of the evidence. */
const page = `
.v2-proof{width:100%;max-width:1240px;min-width:0;margin:0 auto;overflow-wrap:anywhere}
.v2-proof>.v2-compare{margin:0 0 20px}
.v2-proof>.v2-compare>div:not(.v2-off){background:var(--panel)}
.v2-proof>.v2-stream{margin-top:20px}
.v2-rounds{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px}
.v2-rounds a{display:inline-flex;align-items:center;gap:7px;min-height:39px;padding:0 14px;border:1px solid var(--line-strong);border-radius:9px;color:var(--text-sub);font-size:.9rem;font-weight:620;text-decoration:none;transition:color .14s,background-color .14s}
.v2-rounds a:hover{background:var(--hover);color:var(--action)}
.v2-rounds a[aria-current]{border-color:var(--action);background:var(--selected);color:var(--action)}
.v2-theatre{display:grid;grid-template-columns:minmax(0,1fr) 312px;gap:20px;align-items:start}
.v2-theatre>div{min-width:0}
.v2-theatre .v2-block{padding:20px 18px}
.v2-stage{border:1px solid var(--line);border-radius:15px;background:var(--panel);overflow:hidden;scroll-margin-top:16px}
.v2-stage video,.v2-stage img{display:block;width:100%;height:auto;max-height:74vh;object-fit:contain;background:var(--canvas)}
.v2-stage .v2-zoom{display:block;cursor:zoom-in}
.v2-stage .v2-zoom:focus-visible,.v2-stage video:focus-visible{outline-offset:-3px}
.v2-stage figcaption{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;padding:13px 18px}
.v2-stage figcaption strong{flex:1 1 220px;font-weight:670}
.v2-stage-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}
.v2-media-failed{max-width:none;padding:18px;background:var(--warn-surface);color:var(--text)}
.v2-film{display:grid;grid-template-columns:repeat(auto-fill,minmax(142px,1fr));gap:12px;margin:14px 0 0;padding:0;list-style:none}
.v2-film li{margin:0}
.v2-film a{display:grid;gap:6px;color:var(--text-sub);font-size:.86rem;font-weight:560;line-height:1.35;text-decoration:none}
.v2-film-image{position:relative;display:grid;place-items:center;aspect-ratio:16/10;overflow:hidden;border:1px solid var(--line);border-radius:9px;background:var(--canvas);transition:border-color .14s}
.v2-film-image img{width:100%;height:100%;object-fit:cover;object-position:top}
.v2-film-play{position:absolute;display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:var(--action);color:var(--on-action)}
.v2-film a:hover{color:var(--action)}
.v2-film a:hover .v2-film-image{border-color:var(--action)}
.v2-film a[aria-current]{color:var(--action);font-weight:670}
.v2-film a[aria-current] .v2-film-image{border-color:var(--action);outline:2px solid var(--action)}
.v2-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(225px,100%),1fr));gap:20px 16px}
.v2-block .v2-gallery{padding:0;list-style:none}
.v2-gallery li{margin:0}
.v2-gallery a{display:grid;justify-items:start;gap:4px;color:var(--text);text-decoration:none}
.v2-gallery .v2-film-image{width:100%;margin-bottom:5px;color:var(--text-muted)}
.v2-gallery strong{font-weight:670;line-height:1.35}
.v2-gallery a:hover strong{color:var(--action);text-decoration:underline;text-underline-offset:3px}
.v2-gallery a:hover .v2-film-image{border-color:var(--action)}
`
const facts = `
.v2-moments{counter-reset:moment;margin:0;padding:0;list-style:none}
.v2-block .v2-moments{padding:0}
.v2-moments li{margin:0;counter-increment:moment}
.v2-moment{display:flex;align-items:flex-start;gap:10px;width:100%;min-height:42px;padding:10px 8px;border:0;border-radius:8px;background:none;color:var(--text);font:500 .92rem/1.4 var(--ui);text-align:left}
.v2-moment::before{content:counter(moment);flex:none;min-width:1.2em;color:var(--text-muted);font-weight:620}
.v2-moment-text{flex:1;min-width:0}
.v2-moment-time{flex:none;color:var(--action);font-weight:620}
button.v2-moment{cursor:pointer;transition:color .14s,background-color .14s}
button.v2-moment:hover{background:var(--hover)}
button.v2-moment[aria-current]{background:var(--selected);color:var(--action)}
.v2-changes{width:100%;border-collapse:collapse;font-size:.93rem}
.v2-changes th,.v2-changes td{padding:10px 12px 10px 0;border-top:1px solid var(--line);text-align:left;vertical-align:top;font-weight:450;white-space:pre-line}
.v2-changes thead th{border-top:0;color:var(--text-muted);font-size:.86rem}
.v2-changes tbody th{width:26%;color:var(--text-sub)}
.v2-changes td{width:37%}
.v2-changes strong{font-weight:670}
.v2-exchange{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:4px 0 14px}
.v2-exchange>div{min-width:0;padding:14px 16px;border-radius:9px;background:var(--canvas)}
.v2-exchange h4{margin:0 0 8px;font-size:.9rem;font-weight:670}
.v2-exchange dl>div{display:flex;flex-wrap:wrap;gap:2px 12px;padding:4px 0;font:500 .81rem/1.5 var(--mono)}
.v2-exchange dt{color:var(--text-muted)}
.v2-pair{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.v2-pair>div{min-width:0}
.v2-pair img{display:block;width:100%;height:auto;margin:10px 0;border:1px solid var(--line);border-radius:9px}
.v2-about{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:16px 22px;margin:0 0 16px}
.v2-about dt{color:var(--text-muted);font-size:.86rem}
.v2-about dd{margin-top:3px;font-weight:560}
.v2-note-form form{display:grid;justify-items:start;gap:10px;margin-top:16px}
.v2-note-form label{width:100%;font-weight:620}
.v2-note-form textarea{margin-top:8px}
.v2-excerpt{margin:8px 0;padding:10px 12px;border-radius:8px;background:var(--canvas);font:500 .79rem/1.6 var(--mono);color:var(--text-sub);white-space:pre-wrap;overflow-wrap:anywhere}
`
const delivery = `
.v2-delivery textarea{line-height:1.6}
.v2-delivery fieldset{min-width:0;margin:0;padding:0;border:0}
.v2-delivery legend{padding:16px 0 8px;font-weight:670}
.v2-attachments{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(255px,100%),1fr));gap:10px}
.v2-attachment{display:flex;align-items:center;gap:12px;min-width:0;padding:10px 12px;border:1px solid var(--line-strong);border-radius:10px;cursor:pointer;transition:background-color .14s,border-color .14s}
.v2-attachment:hover{background:var(--hover)}
.v2-attachment:has(:checked){border-color:var(--action);background:var(--selected)}
.v2-attachment:has(:disabled){cursor:not-allowed;background:var(--canvas)}
.v2-attachment>span:last-child{min-width:0}
.v2-attachment strong{display:block;font-size:.92rem;font-weight:620}
.v2-attachment input,.v2-toggle input{flex:none;width:19px;height:19px;margin:0}
.v2-attachment-image{flex:none;display:grid;place-items:center;width:64px;height:42px;overflow:hidden;border-radius:6px;background:var(--canvas);color:var(--text-muted)}
.v2-attachment-image img{width:100%;height:100%;object-fit:cover;object-position:top}
.v2-send{position:sticky;bottom:12px;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 18px;border:1px solid var(--line-strong);border-radius:14px;background:var(--panel)}
.v2-send p{flex:1 1 170px;color:var(--text-sub);font-size:.9rem}
.v2-proposal{padding:18px 0;border-top:1px solid var(--line)}
.v2-proposal textarea{margin:12px 0}
.v2-toggle{display:flex;align-items:flex-start;gap:13px;padding:14px 6px;border-top:1px solid var(--line);border-radius:0;cursor:pointer}
.v2-surface p+form>.v2-toggle:first-of-type{margin-top:14px}
.v2-toggle strong{font-weight:620}
.v2-numbers{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:18px;margin:14px 0 18px}
.v2-numbers label{font-weight:620}
.v2-numbers input{display:block;width:100%;min-height:44px;margin:8px 0 6px;padding:0 12px;border:1px solid var(--control);border-radius:9px;background:var(--canvas);color:var(--text);font:450 1rem var(--ui)}
@media(max-width:1150px){.v2-theatre{grid-template-columns:minmax(0,1fr)}}
@media(max-width:750px){
.v2-exchange,.v2-pair{grid-template-columns:minmax(0,1fr)}
.v2-film{grid-template-columns:repeat(2,minmax(0,1fr))}
.v2-send{position:static}
}
@media(max-width:520px){
.v2-send .v2-btn{width:100%}
.v2-theatre .v2-block{padding:16px 12px}
}
`
export const proofStyles = page + facts + delivery
