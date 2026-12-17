/** Inline stylesheet. No external fonts, scripts or images. Printing keeps every section open. */
export const STYLE = `
:root{--ink:#1d2433;--muted:#566075;--line:#d9deea;--bg:#f6f7fb;--card:#fff;--crit:#8b1a1a;--alta:#c0392b;--media:#b9770e;--baixa:#1f6f8b;--info:#5b6475}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:920px;margin:0 auto;padding:24px 18px 64px}
h1{font-size:1.7rem;margin:.2em 0}h2{font-size:1.25rem;margin:1.8em 0 .5em;border-bottom:2px solid var(--line);padding-bottom:.2em}
h3{font-size:1rem;margin:1.1em 0 .3em;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.meta{color:var(--muted);font-size:.92rem}
.card{background:var(--card);border:1px solid var(--line);border-left:6px solid var(--info);border-radius:8px;padding:16px 18px;margin:18px 0;break-inside:avoid-page}
.card.critica{border-left-color:var(--crit)}.card.alta{border-left-color:var(--alta)}.card.media{border-left-color:var(--media)}.card.baixa{border-left-color:var(--baixa)}
.badge{display:inline-block;border-radius:4px;padding:1px 8px;font-size:.8rem;font-weight:700;color:#fff;margin-right:6px;background:var(--info)}
.badge.critica{background:var(--crit)}.badge.alta{background:var(--alta)}.badge.media{background:var(--media)}.badge.baixa{background:var(--baixa)}
.badge.plain{background:#eef0f6;color:var(--ink);border:1px solid var(--line)}
pre{background:#10151f;color:#e8ecf5;border-radius:6px;padding:10px 12px;overflow-x:auto;white-space:pre-wrap;word-break:break-word;font:.85rem/1.45 ui-monospace,Consolas,monospace}
code{font-family:ui-monospace,Consolas,monospace;font-size:.9em;background:#eef0f6;padding:0 4px;border-radius:3px}pre code{background:none;padding:0}
.expect{border-left:4px solid var(--line);padding:2px 10px;margin:6px 0;background:#fafbfe}.bad{border-color:var(--alta)}.good{border-color:#2e7d32}
table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{border:1px solid var(--line);padding:5px 8px;text-align:left;vertical-align:top}th{background:#eef0f6}
.summary li{margin:.25em 0}.note{background:#fff8e1;border:1px solid #f0d98a;border-radius:6px;padding:8px 12px}
dt{font-weight:700;margin-top:.6em}dd{margin:0 0 0 1em}a{color:#0b57d0}
@media print{body{background:#fff}main{max-width:none;padding:0}.card{break-inside:avoid;border-color:#999}pre{background:#fff;color:#000;border:1px solid #999}a{color:inherit}}
`
