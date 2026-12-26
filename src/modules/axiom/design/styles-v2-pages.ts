/** Library by module, permissions and settings. */
const library = `
.v2-find{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:20px}
.v2-find .search{flex:1 1 320px;max-width:none;border-color:var(--control);border-radius:10px;background:var(--panel)}
.v2-find select{flex:0 1 205px;width:auto;border-color:var(--control);border-radius:10px;background:var(--panel)}
.v2-library{display:grid;grid-template-columns:210px minmax(0,1fr);background:var(--panel);border:1px solid var(--line);border-radius:14px}
.v2-library>nav{padding:22px 16px;border-right:1px solid var(--line)}
.v2-library>nav strong{display:block;margin:0 12px 12px;font-weight:670}
.v2-module{display:flex;align-items:center;gap:10px;min-height:44px;padding:0 12px;border-radius:8px;color:var(--text);font-weight:560;text-decoration:none}
.v2-module:hover{background:var(--hover);color:var(--action)}
.v2-module[aria-current]{background:var(--selected);color:var(--action)}
.v2-shelf{min-width:0;padding:24px 28px}
.v2-shelf>.v2-section-title{margin-bottom:0}
.v2-shelf>.v2-blank{padding:24px 0;border:0}
.v2-doc-group{padding:22px 0 8px;border-bottom:1px solid var(--line)}
.v2-doc-group:last-child{border-bottom:0}
.v2-doc-group .v2-block-title{margin-bottom:1px}
.v2-doc-group .v2-block-title h2,.v2-doc-group .v2-block-title h3{font-size:1.02rem}
.v2-doc{border-bottom:1px solid var(--line)}
.v2-doc:last-child{border-bottom:0}
.v2-doc>summary{display:flex;width:100%;gap:12px;padding:14px 6px;color:var(--text)}
.v2-doc>summary::before{content:none}
.v2-doc>summary:hover,.v2-doc[open]>summary{color:var(--action)}
.v2-doc>summary>svg{transition:transform .2s cubic-bezier(.2,.85,.2,1)}
.v2-doc[open]>summary>svg{transform:rotate(-180deg)}
.v2-doc[open]{padding-bottom:15px}
.v2-doc p{max-width:70ch;margin:0 10px 14px 6px;color:var(--text-sub);line-height:1.65;white-space:pre-line}
.v2-doc>.v2-link{margin-left:6px}
.v2-reader article{padding:clamp(22px,4vw,56px)}
.v2-reading{max-width:70ch;font-size:1.045rem}
.v2-reading h2{margin:29px 0 10px;font-size:1.17rem;font-weight:720}
.v2-reading p{color:var(--text-sub);line-height:1.72;white-space:pre-line}
.v2-reading p.v2-origin{margin-top:6px;color:var(--text-muted);font-size:.86rem}
.v2-rulebox{margin-top:25px;padding:18px;border-radius:10px;background:var(--canvas)}
.v2-related{margin-top:25px;padding-top:26px;border-top:1px solid var(--line)}
.v2-related .v2-entry{padding:14px 6px}
@media(max-width:830px){.v2-library{grid-template-columns:170px minmax(0,1fr)}.v2-shelf{padding:22px 18px}}
@media(max-width:630px){
.v2-library{display:block}
.v2-library>nav{display:flex;flex-wrap:wrap;gap:4px;padding:14px;border:0}
.v2-library>nav strong{width:100%;margin:4px}
.v2-module{min-height:39px;padding:0 9px;gap:5px;font-size:.86rem}
.v2-shelf{padding-top:8px}
}
`
const settings = `
.v2-settings{display:grid;gap:20px}
.v2-scheme{display:grid;grid-template-columns:1fr 1fr;gap:4px;max-width:340px;margin:0 0 20px;padding:4px;border:0;border-radius:9px;background:var(--canvas)}
.v2-scheme button{display:flex;align-items:center;justify-content:center;gap:7px;min-height:40px;border:0;border-radius:7px;background:none;color:var(--text);font:620 .9rem/1.2 var(--ui);cursor:pointer}
.v2-scheme button[aria-pressed=true]{background:var(--selected);color:var(--action)}
.v2-tones{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.v2-tone{padding:5px;border:1px solid var(--line);border-radius:10px;background:none;color:var(--text);font:620 .88rem/1.4 var(--ui);text-align:left;cursor:pointer}
.v2-tone:hover,.v2-tone[aria-pressed=true]{border-color:var(--action);color:var(--action)}
.v2-tone-name{display:flex;align-items:center;justify-content:space-between;min-height:24px;margin:6px 4px 2px}
.v2-tone[aria-pressed=false] .v2-tone-name svg{visibility:hidden}
.v2-sample{display:grid;grid-template-columns:26% 1fr;grid-template-rows:13px 1fr;gap:5px;height:72px;padding:6px;overflow:hidden;border-radius:6px;background:var(--canvas)}
.v2-sample i{border-radius:4px;background:var(--panel)}
.v2-sample i:first-child{grid-row:span 2;background:var(--action)}
.v2-sample i:nth-child(2){width:74%;background:var(--action)}
.v2-tones+.v2-fine{margin-top:14px}
.v2-scenario{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:16px 6px;border-top:1px solid var(--line)}
.v2-block-title+p+.v2-scenario{margin-top:14px}
.v2-scenario>div{flex:1 1 260px;min-width:0}
.v2-scenario strong{font-weight:670}
.v2-settings .v2-sheet{padding:0;border:0}
.v2-rules{margin:0 0 6px;padding:0;list-style:none}
.v2-rules li{display:flex;flex-wrap:wrap;align-items:center;gap:9px;margin:0;padding:11px 0;border-bottom:1px solid var(--line);font-size:.92rem}
.v2-rules strong{margin-left:auto;font-weight:670}
.v2-rules svg{color:var(--text-sub)}
@media(max-width:750px){.v2-tones{grid-template-columns:1fr 1fr}}
`
export const v2PageStyles = library + settings
