/** Offline style sheet of the benchmark page, with light, dark, narrow and print layouts. */
export const style = `
:root{color-scheme:light dark;--bg:#fff;--panel:#f4f7f8;--line:#8a9aa2;--text:#111a1f;--muted:#44555c;--accent:#0f5c50;--link:#123c8c}
@media (prefers-color-scheme:dark){:root{--bg:#0a0f13;--panel:#121a20;--line:#4a606b;--text:#e9f2f0;--muted:#a2b4b4;--accent:#5eead4;--link:#7ee8d6}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}
main,header{max-width:1100px;margin:0 auto;padding:12px}
a{color:var(--link)}
a:focus-visible,.scroll:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
h1{font-size:1.7rem;line-height:1.2;margin:8px 0}
h2{font-size:1.35rem;margin:36px 0 8px;border-bottom:2px solid var(--line)}
h3{font-size:1.1rem;margin:24px 0 8px}
h4{font-size:1rem;margin:16px 0 6px}
.notice{padding:10px 14px;border:1px solid var(--line);border-left:5px solid var(--accent);border-radius:8px;background:var(--panel)}
.muted{color:var(--muted)}
.scroll{max-width:100%;overflow-x:auto;margin:10px 0}
table{width:100%;border-collapse:collapse}
caption{text-align:left;font-weight:600;padding:4px 0}
th,td{padding:6px 8px;border:1px solid var(--line);text-align:left;vertical-align:top;overflow-wrap:normal}
thead th{background:var(--panel)}
td.text,tbody th{overflow-wrap:anywhere}
.lanes{list-style:none;padding:0}
.lanes li{margin:10px 0}
.track{height:12px;border:1px solid var(--line);border-radius:6px;background:var(--panel);overflow:hidden}
.fill{display:block;height:100%;background:var(--accent);print-color-adjust:exact;-webkit-print-color-adjust:exact}
@media (max-width:599px){body{font-size:14px}th,td{padding:4px 5px}}
@media print{
:root{color-scheme:light;--bg:#fff;--panel:#fff;--line:#888;--text:#111;--muted:#444;--accent:#0f5c50;--link:#123c8c}
.scroll{overflow:visible}
th,td{overflow-wrap:anywhere}
tr,.lanes li{break-inside:avoid}
}
`
