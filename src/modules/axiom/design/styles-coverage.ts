/** Mapa de cobertura: measures, modules, cases, pictures and dialogs. */
const frame = `
.v2-cov{width:100%;max-width:1390px;min-width:0;margin:0 auto;overflow-wrap:anywhere}
.v2-cov-reader{max-width:920px}
.v2-cov-case{max-width:1140px}
.v2-cov .v2-back{margin-bottom:14px}
.v2-cov-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:24px}
.v2-cov-head>div{min-width:0}
.v2-cov-head h1{font-size:2.05rem;font-weight:720;line-height:1.2;letter-spacing:-.027em}
.v2-cov-head p{margin-top:6px;font-size:.98rem}
.v2-cov-head>.v2-btn,.v2-cov-head>.v2-status{flex:none}
.v2-cov-head>.v2-status{margin-top:10px}
.v2-cov-accent{color:var(--action)}
.v2-cov .v2-status{white-space:nowrap}
.v2-cov-grow{flex:1;min-width:0}
.v2-cov-lead{margin:14px 0}
.v2-cov-warntext{color:var(--warn-text)}
.v2-cov-seg{display:flex;gap:3px;padding:4px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
.v2-cov-seg a{display:flex;align-items:center;justify-content:center;gap:8px;min-width:92px;min-height:36px;padding:0 12px;border-radius:8px;color:var(--text-muted);font-size:.96rem;font-weight:650;text-decoration:none}
.v2-cov-seg a:hover,.v2-cov-modules a:hover{background:var(--hover);color:var(--text)}
.v2-cov-seg a[aria-current],.v2-cov-modules a[aria-current]{background:var(--selected);color:var(--action)}
.v2-cov-note{display:flex;align-items:center;gap:14px;padding:17px 20px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--text-sub);font-size:.955rem}
.v2-cov-note+*,.v2-cov-change+*{margin-top:16px}
.v2-cov-note b{color:var(--text);font-weight:710}
.v2-cov-note p{margin-top:4px;color:inherit}
.v2-cov-note>svg{color:var(--action)}
.v2-cov-note.v2-cov-warn{border-color:transparent;background:var(--warn-surface)}
.v2-cov-warn>svg,.v2-cov-change svg:first-child{color:var(--warn-text)}
.v2-cov-note>.v2-link,.v2-cov-note>.v2-btn,.v2-cov-note>form{flex:none}
.v2-cov-warn>.v2-outline{background:var(--panel)}
.v2-cov-change{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:18px 22px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.v2-cov-change>div:first-child{display:flex;align-items:flex-start;gap:15px;min-width:0}
.v2-cov-change h2{font-size:1.08rem;font-weight:700}
.v2-cov-change p{margin:4px 0 5px;font-size:.94rem}
.v2-cov-change .v2-link svg:first-child,.v2-cov-change .v2-btn svg:first-child{color:inherit}
.v2-cov-update{flex:none;display:grid;justify-items:center;gap:2px}
.v2-cov-list{min-width:0;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.v2-cov-list>*+*{border-top:1px solid var(--line)}
.v2-cov-list>:first-child{border-radius:13px 13px 0 0}
.v2-cov-list>:last-child{border-radius:0 0 13px 13px}
.v2-cov-list>:only-child{border-radius:13px}
.v2-cov-row{display:flex;align-items:center;gap:15px;min-width:0;padding:18px 23px;color:var(--text);text-decoration:none}
.v2-cov-row strong{font-size:1.05rem;font-weight:700;letter-spacing:-.013em}
.v2-cov-row small{margin-top:4px;font-size:.89rem;line-height:1.45}
.v2-cov-row>svg,.v2-cov-matrix>svg{color:var(--text-muted);transition:transform .18s}
a.v2-cov-row:hover,a.v2-cov-matrix:hover{background:var(--hover)}
a.v2-cov-row:hover strong,a.v2-cov-matrix:hover b{color:var(--action)}
a.v2-cov-row:hover>svg,a.v2-cov-matrix:hover>svg{color:var(--action);transform:translateX(3px)}
.v2-cov-row:focus-visible,.v2-cov-matrix:focus-visible{outline-offset:-3px}
.v2-cov-glyph{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:var(--raised);color:var(--action)}
a.v2-cov-row:hover .v2-cov-glyph{background:var(--selected)}
.v2-cov-group{margin-top:30px}
.v2-cov-group>h2{display:flex;align-items:center;gap:10px;margin-bottom:14px;font-size:1.3rem;font-weight:720;letter-spacing:-.02em}
.v2-cov-group>p{margin-bottom:14px}
.v2-cov-group+.v2-cov-note{margin-top:24px}
.v2-cov-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:20px}
.v2-cov-more{margin-top:20px;border-top:1px solid var(--line);padding-top:8px}
.v2-cov-more>summary{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;color:var(--text-sub);font-size:.95rem;font-weight:660;list-style:none;cursor:pointer}
.v2-cov-more>summary::before{content:none}
.v2-cov-more>summary>svg:first-child{color:var(--action)}
.v2-cov-more>summary>svg:last-child{margin-left:auto}
.v2-cov-more[open]>summary>svg:last-child{transform:rotate(180deg)}
.v2-cov-more>p,.v2-cov-more>ul,.v2-cov-more>form{margin:8px 0 12px 28px}
.v2-cov-history>.v2-cov-more{margin:0;padding:6px 22px}
.v2-cov-history .v2-cov-more>.v2-cov-actions{margin:6px 0 16px}
.v2-cov-history .v2-cov-more>.v2-cov-more{border-top:0}
`
const map = `
.v2-cov-summary,.v2-cov-panel{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) auto;align-items:center;gap:clamp(20px,3vw,46px);margin:26px 0 0;padding:0 1px 24px;border-bottom:1px solid var(--line-strong)}
.v2-cov-panel{grid-template-columns:minmax(0,1fr) auto;margin:16px 0;padding-bottom:0;border:0}
.v2-cov-measure{min-width:0}
.v2-cov-measure>div{display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:640;letter-spacing:-.01em}
.v2-cov-measure b{font-size:1.27rem;font-weight:740;line-height:1.2}
.v2-cov-measure small{margin-top:5px;font-size:.89rem;line-height:1.35}
.v2-cov-bar{display:block;width:100%;height:6px;margin-top:9px;border-radius:4px;overflow:hidden;background:var(--dim)}
.v2-cov-bar i{display:block;height:100%;border-radius:inherit;background:var(--action)}
.v2-cov-mini{flex:0 0 78px;display:flex;flex-direction:column;gap:4px;text-align:right}
.v2-cov-mini b{font-size:1rem;font-weight:700}
.v2-cov-mini .v2-cov-bar{height:5px;margin:0}
.v2-cov-mini>span:last-child{color:var(--text-muted);font-size:.82rem;line-height:1.35}
.v2-cov-layout{display:grid;grid-template-columns:clamp(195px,17vw,236px) minmax(0,1fr);gap:clamp(24px,3vw,56px);margin-top:23px}
.v2-cov-body{min-width:0}
.v2-cov-modules{display:flex;flex-direction:column;gap:5px}
.v2-cov-modules>strong{padding:4px 13px 10px;color:var(--text-muted);font-size:.94rem}
.v2-cov-modules a{display:flex;align-items:center;gap:11px;padding:12px 13px;border-radius:9px;color:var(--text-sub);font-weight:600;text-decoration:none}
.v2-cov-modules a>span{min-width:0}
.v2-cov-modules small{margin-left:auto;color:inherit;font-size:.92rem;font-weight:700}
.v2-cov-section{display:flex;align-items:center;justify-content:space-between;gap:16px}
.v2-cov-section h2{font-size:1.55rem;font-weight:720;line-height:1.2;letter-spacing:-.027em}
.v2-cov-section p{margin-top:6px;font-size:.98rem}
.v2-cov-tools{display:flex;gap:10px;margin:21px 0 15px}
.v2-cov-query,.v2-cov select{min-height:44px;padding:0 13px;border:1px solid var(--control);border-radius:9px;background:var(--panel);color:var(--text-sub);font:500 .95rem var(--ui)}
.v2-cov select{width:auto;max-width:100%}
.v2-cov-tools select{flex:none}
.v2-cov-query{flex:1;display:flex;align-items:center;gap:10px;min-width:0;color:var(--text-muted)}
.v2-cov-query input{width:100%;height:40px;padding:0;border:0;outline:0;background:none;color:var(--text);font:inherit}
.v2-cov-query input::placeholder{color:var(--text-muted);opacity:1}
.v2-cov-query:focus-within{outline:3px solid var(--action);outline-offset:1px}
.v2-cov-counts{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 12px;max-width:35%}
.v2-cov-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 16px;margin-top:17px}
.v2-cov-foot .v2-link{font-weight:580}
.v2-cov-intro{display:grid;grid-template-columns:200px 1fr minmax(240px,1.3fr);align-items:center;gap:clamp(18px,3vw,40px);margin-bottom:25px}
.v2-cov-intro.v2-cov-plain{grid-template-columns:1fr 1.25fr}
.v2-cov-intro .v2-cov-math{margin-top:10px}
.v2-cov-intro .v2-cov-more{margin:0;padding:0;border:0}
.v2-cov-intro .v2-cov-more .v2-cov-row{padding:12px 0;border-bottom:1px solid var(--line)}
.v2-cov-intro .v2-cov-nophoto{grid-column:1/-1}
.v2-cov-intro:has(.v2-cov-nophoto){grid-template-columns:1fr 1.25fr}
.v2-cov-file{display:flex;align-items:flex-start;gap:10px;padding:12px 0;color:var(--text-sub);font-size:.92rem}
.v2-cov-cross{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin:17px 0}
.v2-cov-choice{display:flex;align-items:stretch}
.v2-cov-choice>a{flex:1;min-width:0;border-radius:inherit}
.v2-cov-choice:has(:checked){background:var(--tint)}
.v2-cov-pick{display:flex}
.v2-cov-pick label{display:grid;place-items:center;min-width:47px;padding-left:12px;cursor:pointer}
.v2-cov-pick input{width:18px;height:18px;margin:0;cursor:pointer}
.v2-cov-pick+a{padding-left:9px}
.v2-cov-drop{display:flex;align-items:center;padding:0 18px 0 4px}
.v2-cov-matrix{display:grid;grid-template-columns:1.1fr 1.25fr 1fr .87fr 20px;align-items:center;gap:15px;padding:18px 23px;color:var(--text);font-size:.965rem;text-decoration:none}
.v2-cov-matrix b{font-weight:680}
.v2-cov-matrix-head{padding-block:13px;background:var(--raised);color:var(--text-muted);font-size:.88rem;font-weight:630}
.v2-cov-matrix-head,.v2-cov-choice>.v2-cov-matrix:only-child{padding-left:56px}
.v2-cov-sticky{position:sticky;top:0;z-index:3;background:var(--canvas)}
.v2-cov-sticky:not(:empty){margin-top:14px;padding:10px 0}
.v2-cov-dock{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:12px 18px;border:1px solid var(--line-strong);border-radius:14px;background:var(--raised)}
.v2-cov-dock strong{margin-right:auto}
html:has(.v2-cov-dock){scroll-padding-top:94px}
.v2-cov-bell{white-space:nowrap}
`
const detail = `
.v2-cov-walk{display:grid;grid-template-columns:minmax(0,1.21fr) minmax(320px,1fr);align-items:start;gap:24px}
.v2-cov-side{display:grid;gap:22px;min-width:0}
.v2-cov-side>.v2-cov-list:empty{display:none}
.v2-cov-after{margin-top:20px}
.v2-cov-block{min-width:0;padding:22px 24px}
.v2-cov-block h3{display:flex;align-items:center;gap:10px;font-size:1.05rem;font-weight:700}
.v2-cov-block h3 svg{color:var(--action)}
.v2-cov-expected h3 svg{color:var(--pass-text)}
.v2-cov-block p{margin-top:9px;color:var(--text-sub);line-height:1.55}
.v2-cov-block p.v2-fine{color:var(--text-muted)}
.v2-cov-block p.v2-cov-warntext{color:var(--warn-text)}
.v2-cov-block p b{color:var(--text)}
.v2-cov-block .v2-cov-result{color:var(--text);font-weight:600}
.v2-cov-block>.v2-link{margin-top:6px}
.v2-cov-block hr{margin:18px 0}
.v2-cov-steps{counter-reset:step;display:grid;gap:14px;margin:15px 0 0;padding:0;list-style:none}
.v2-cov-steps li{counter-increment:step;display:grid;grid-template-columns:26px 1fr;gap:11px;margin:0;color:var(--text-sub);line-height:1.5}
.v2-cov-steps li::before{content:counter(step);height:26px;border-radius:50%;background:var(--selected);color:var(--action);font-size:.9rem;font-weight:690;line-height:26px;text-align:center}
.v2-cov-api{display:grid;gap:13px;padding:22px 24px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.v2-cov-api h3{display:flex;align-items:center;gap:8px}
.v2-cov-api code{color:var(--action);font-size:.94rem}
.v2-cov-hints{margin:12px 0 0;padding:0;list-style:none}
.v2-cov-hints li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin:0;padding:12px 0;border-top:1px solid var(--line)}
.v2-cov-preview{min-width:0}
.v2-cov-shot{position:relative;display:block;width:100%;border-radius:12px;overflow:hidden;cursor:zoom-in;box-shadow:0 0 0 1px var(--line-strong)}
.v2-cov-shot:hover{box-shadow:0 0 0 2px var(--action)}
.v2-cov-frame{position:relative;display:block}
.v2-cov-frame img{display:block;width:100%;height:auto}
.v2-cov-spot{position:absolute;border:3px solid var(--action);border-radius:6px;box-shadow:0 0 0 3px var(--canvas);pointer-events:none}
.v2-cov-zoom{position:absolute;left:10px;bottom:9px;display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:7px;background:var(--text);color:var(--canvas);font-size:.85rem;font-weight:640}
.v2-cov-intro .v2-cov-zoom{left:5px;bottom:5px;padding:3px 7px;font-size:.78rem}
.v2-cov-caption{display:flex;align-items:flex-start;gap:8px;margin-top:12px;color:var(--text-sub);font-size:.93rem}
.v2-cov-caption svg{margin-top:2px}
.v2-cov-caption small{margin-top:2px;font-size:.87rem}
.v2-cov-nophoto{display:flex;align-items:flex-start;gap:14px;padding:20px;border:1px dashed var(--control);border-radius:12px;color:var(--text-sub)}
.v2-cov-nophoto p{margin-top:4px;font-size:.92rem}
.v2-cov-field{display:grid;gap:6px;margin-bottom:14px;font-size:.93rem;font-weight:630}
.v2-cov-field small{font-weight:450}
.v2-cov-form{padding:22px 24px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.v2-cov-note+.v2-cov-form{margin-top:18px}
.v2-cov-form+.v2-fine{margin-top:14px}
.v2-cov-options{margin:0 0 18px;padding:0;border:0}
.v2-cov-options legend{margin-bottom:4px;padding:0;font-weight:700}
.v2-cov-option{display:flex;align-items:center;gap:14px;padding:14px 0;border-bottom:1px solid var(--line);cursor:pointer}
.v2-cov-option input{flex:none;width:20px;height:20px;margin:0;cursor:pointer}
.v2-cov-option small{margin-top:3px}
.v2-cov-decision{margin-top:16px;padding:20px 24px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.v2-cov-decision>.v2-fine{margin-top:10px}
.v2-cov-decision .v2-cov-block{padding:16px 0 0}
.v2-cov-versus{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.v2-cov-versus>div{min-width:0;padding:16px;border-radius:9px;background:var(--raised)}
.v2-cov-versus>div+div{background:var(--warn-surface)}
.v2-cov-versus p{margin-top:7px;color:var(--text)}
.v2-cov-progress{margin:16px 0 0;padding:0;list-style:none}
.v2-cov-progress li{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:0;padding:16px 22px}
.v2-cov-agent{align-items:flex-end}
.v2-cov-agent form:first-child{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px}
.v2-cov-agent .v2-cov-field{margin:0}
.v2-cov-agent select{min-height:39px}
.v2-cov-brief,.v2-cov-source{max-height:460px;margin:10px 0;padding:15px 16px;border-radius:9px;overflow:auto;background:var(--canvas);color:var(--text-sub);font:500 .82rem/1.65 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.v2-cov-source span{display:block;padding:0 6px}
.v2-cov-source i{display:inline-block;width:3.2em;color:var(--text-muted);font-style:normal;user-select:none}
.v2-cov-source .v2-cov-now{border-radius:5px;background:var(--selected);color:var(--text)}
.v2-cov-layers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:26px;margin-top:22px;padding:20px 0;border-block:1px solid var(--line-strong)}
.v2-cov-layers p{margin-top:10px;font-size:.91rem}
.v2-cov-explain p{margin-top:10px}
.v2-cov-explain h3{margin-top:23px;font-weight:700}
.v2-cov-table{width:100%;margin-top:20px;border-collapse:collapse}
.v2-cov-table caption{font-size:1.1rem;font-weight:700;letter-spacing:-.02em;text-align:left}
.v2-cov-table th,.v2-cov-table td{padding:8px 0;border:0;border-bottom:1px solid var(--line);text-align:right}
.v2-cov-table th:first-child{font-weight:600;text-align:left}
.v2-cov-table thead th{color:var(--text-muted);font-size:.89rem}
.v2-cov-table small{display:inline-block;min-width:58px;margin-left:10px}
.v2-cov-dialog{width:100%;max-width:min(96vw,1080px);max-height:93dvh;margin:auto;padding:18px 22px 21px;border:1px solid var(--line-strong);border-radius:17px;background:var(--panel);color:var(--text);overscroll-behavior:contain}
.v2-cov-dialog::backdrop{background:color-mix(in srgb,var(--canvas) 80%,transparent)}
body:has(.v2-cov-dialog){overflow:hidden}
.v2-cov-how{max-width:min(95vw,680px);padding:24px 28px}
.v2-cov-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
.v2-cov-dialog-head h2{font-size:1.32rem;font-weight:720}
.v2-cov-full{overflow:auto;max-height:calc(93dvh - 148px);margin-bottom:12px;border-radius:10px}
.v2-cov-large .v2-cov-frame{width:max(1080px,140%)}
#v2-cov-toast{position:fixed;left:50%;bottom:22px;z-index:20;width:max-content;max-width:92%;padding:13px 18px;border-radius:10px;background:var(--text);color:var(--canvas);font-weight:630;transform:translateX(-50%)}
`
const narrow = `
@media(max-width:1240px){
.v2-cov-summary{grid-template-columns:repeat(3,1fr);gap:10px 25px;padding-bottom:15px}
.v2-cov-summary .v2-cov-math{grid-column:1/-1}
.v2-cov-intro{grid-template-columns:185px 1fr 1.14fr;gap:22px}
#v2-cov-results .v2-cov-glyph,.v2-cov-modules a>svg{display:none}
}
@media(max-width:1190px){
.v2-cov-row{gap:12px;padding:17px 16px}
.v2-cov-layout{grid-template-columns:184px minmax(0,1fr);gap:20px}
.v2-cov-matrix{gap:9px;padding:16px 14px}
}
@media(max-width:930px){
.v2-cov-walk{grid-template-columns:minmax(0,1.15fr) minmax(290px,1fr);gap:16px}
.v2-cov-block{padding:18px}
}
@media(max-width:820px){
.v2-cov-change{flex-direction:column;align-items:flex-start;gap:12px;padding:16px}
.v2-cov-change .v2-cov-update,.v2-cov-change>form{margin-left:36px}
.v2-cov-update{justify-items:start}
.v2-cov-pick label{min-width:44px;padding-left:6px}
}
@media(max-width:780px){
.v2-cov-layout{display:block;margin-top:24px}
.v2-cov-modules{display:grid;grid-template-columns:1fr 1fr;margin-bottom:24px}
.v2-cov-modules>strong{grid-column:1/-1;padding:0 0 5px}
.v2-cov-modules a{min-height:44px;padding:9px;border:1px solid var(--line)}
.v2-cov-head,.v2-cov-note{flex-wrap:wrap}
.v2-cov-head h1{font-size:1.75rem}
.v2-cov-seg{width:100%}.v2-cov-seg a{flex:1}
.v2-cov-note{align-items:flex-start;gap:9px;padding:14px}
.v2-cov-note .v2-cov-grow{flex-basis:82%}
.v2-cov-note>.v2-link,.v2-cov-note>.v2-btn,.v2-cov-note>form{margin-left:30px}
.v2-cov-row{position:relative;flex-wrap:wrap;gap:8px 12px;padding:16px 38px 16px 16px}
.v2-cov-row>.v2-cov-glyph{display:none}
.v2-cov-row>.v2-cov-grow{flex-basis:100%}
.v2-cov-row>svg:last-child{position:absolute;right:12px;top:calc(50% - 9px)}
.v2-cov-counts{justify-content:flex-start;max-width:100%}
.v2-cov-mini{flex:1 1 100%;flex-direction:row;align-items:center;gap:9px}
.v2-cov-mini .v2-cov-bar{max-width:86px}
.v2-cov-mini>span:last-child{white-space:nowrap}
.v2-cov-measure>div{font-size:.92rem}.v2-cov-measure b{font-size:1.08rem}
.v2-cov-intro,.v2-cov-intro.v2-cov-plain{grid-template-columns:170px 1fr;gap:10px 22px}
.v2-cov-intro>div:last-child{grid-column:1/-1}
.v2-cov-intro.v2-cov-plain,.v2-cov-intro:has(.v2-cov-nophoto){grid-template-columns:1fr}
.v2-cov-walk{display:flex;flex-direction:column;align-items:stretch}
.v2-cov-side{display:contents}
.v2-cov-preview,.v2-cov-api{order:-1}
.v2-cov-matrix{grid-template-columns:minmax(0,1fr) auto;gap:6px}
.v2-cov-matrix>b{grid-column:1}.v2-cov-matrix>.v2-status{grid-column:2;grid-row:1}
.v2-cov-matrix>span:not(.v2-status){color:var(--text-sub);font-size:.92rem}
.v2-cov-matrix>svg,.v2-cov-matrix-head{display:none}
.v2-cov-choice>.v2-cov-matrix:only-child{padding-left:14px}
.v2-cov-drop{padding-right:12px}
}
@media(max-width:600px){
.v2-cov-summary{display:flex;flex-direction:column;align-items:stretch;gap:12px;margin-top:20px}
.v2-cov-panel{grid-template-columns:1fr;gap:8px}
.v2-cov-section{flex-wrap:wrap}.v2-cov-section .v2-btn{width:100%}
.v2-cov-section h2{font-size:1.3rem}
.v2-cov-tools{flex-wrap:wrap;gap:8px;margin-top:14px}
.v2-cov-query{flex-basis:100%}.v2-cov-tools select{width:100%}
.v2-cov-versus{grid-template-columns:1fr}
.v2-cov-block,.v2-cov-form,.v2-cov-decision{padding:16px}
.v2-cov-actions>form,.v2-cov-actions .v2-btn{width:100%}
.v2-cov-change .v2-cov-update,.v2-cov-change>form{width:100%;margin:0}
.v2-cov-change .v2-primary{width:100%}
.v2-cov-dock{gap:8px 12px;padding:10px}.v2-cov-dock .v2-primary{flex-basis:100%}
.v2-cov-dialog,.v2-cov-how{padding:12px 14px}
.v2-cov-table{font-size:.88rem}.v2-cov-table small{display:block;min-width:0;margin:0}
.v2-cov .v2-status{white-space:normal}
.v2-cov-bell{justify-content:center;min-width:40px;min-height:40px}
.v2-cov-bell span{display:none}
.v2-cov-progress li{flex-wrap:wrap}
}
@media(prefers-reduced-motion:reduce){.v2-cov *{transition:none!important}}
`
export const coverageStyles = frame + map + detail + narrow
