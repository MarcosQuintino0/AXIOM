/** Investigations of a registered product: the question, the opinion and its evidence. */
export const investigateStyles = `
.v2-investigate .v2-section{margin-top:30px}
.v2-investigate>.v2-fine{margin-top:16px}
.v2-guarded{min-width:0;margin:0;padding:0;border:0}
.v2-guarded .v2-btn:disabled{cursor:not-allowed}
.v2-ask h2{font-size:1.29rem;font-weight:720}
.v2-ask .v2-guarded{margin-top:16px}
.v2-ask .field small{font-weight:450;color:var(--text-sub)}
.v2-ask>.v2-fine{max-width:78ch;margin-top:16px}
.v2-missing{margin:16px 0;padding:16px 18px;border-radius:10px;background:var(--warn-surface)}
.v2-missing h3{margin:0 0 8px;font-size:1rem;font-weight:700;color:var(--warn-text)}
.v2-missing ul{margin:0;padding-left:18px;color:var(--text)}
.v2-missing li{margin:0}
.v2-missing li+li{margin-top:6px}
.v2-investigate .banner h2{font-size:1.9rem;line-height:1.15;font-weight:740}
.v2-investigate .banner p{max-width:78ch;margin-top:8px;font-size:1.05rem;line-height:1.55;white-space:pre-wrap}
.v2-understood{display:grid;gap:8px;padding:0 4px}
.v2-understood p{max-width:82ch}
.v2-investigate .v2-stream>.v2-section-title{margin:16px 0 0}
.v2-investigate .v2-stage{margin:18px 0 6px}
.v2-investigate .v2-stage figcaption .v2-fine{display:inline-flex;align-items:center;gap:6px}
.v2-investigate .v2-block h3+.v2-compare{margin-top:10px}
.v2-test-media{margin-top:20px;padding-top:4px;border-top:1px solid var(--line)}
.v2-investigate .v2-block>.v2-quiet:last-child{margin-top:14px}
.v2-clips{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:0 16px}
.v2-investigate .v2-log .facts{margin-top:12px}
.v2-investigate .v2-log .table-box{margin-top:8px}
@media(max-width:520px){.v2-ask .v2-btn{width:100%}}
`
