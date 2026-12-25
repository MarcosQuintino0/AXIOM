/** Tables, lists, history, summary, comparison, steps and recorded text. */
export const data = `
.table-box{position:relative;overflow-x:auto;margin:0 calc(-1 * var(--pad,0px))}
.panel .table-box:last-child{margin-bottom:calc(-1 * var(--space-16))}
table{width:100%;border-collapse:collapse;text-align:left}
th,td{padding:var(--space-16) var(--space-12);border-top:1px solid var(--line);vertical-align:middle;overflow-wrap:break-word;text-align:left}
thead th{border-top:0;padding-top:0;padding-bottom:var(--space-12);font:var(--weight-medium) var(--type-label);color:var(--text-muted)}
tr>:first-child{padding-left:var(--pad,0px)}tr>:last-child{padding-right:var(--pad,0px)}
tbody tr:hover{background:var(--raised)}
th a,td a{color:var(--text);text-decoration:underline;text-decoration-color:var(--control)}
th a,td a{display:inline-block;padding:var(--space-4) 0;margin:calc(-1 * var(--space-4)) 0}
.end{text-align:right}
.two{display:flex;flex-direction:column;gap:var(--space-4)}
.entry{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12) var(--space-16);padding:var(--space-16) 0;border-top:1px solid var(--line);color:var(--text);text-decoration:none}
a.entry:hover b{color:var(--action)}
.entry:last-child{padding-bottom:0}
.entry-text{flex:1 1 200px;min-width:0;display:grid;gap:var(--space-4)}
.facts{display:flex;flex-direction:column;gap:var(--space-12)}
.facts div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:var(--space-4) var(--space-16)}
.facts dt{color:var(--text-muted)}.facts dd{min-width:0;font-weight:var(--weight-medium)}
.history{display:flex;align-items:flex-end;gap:var(--space-4);height:28px;min-width:150px;flex:1 1 150px;max-width:320px}
.history i{flex:1;border-radius:var(--radius-mark);background:var(--tone-fill)}
.history .full{height:28px}.history .half{height:14px}.history .absent{height:4px;background:var(--line)}
.summary{flex:1 1 320px;min-width:0;display:flex;flex-direction:column;gap:var(--space-12)}
.panel>.summary{flex:none}
.summary h2{font:var(--weight-medium) var(--type-body);color:var(--text-muted)}
.summary ul{display:flex;gap:var(--space-8);margin:0;padding:0;list-style:none}
.summary li{flex:1 1 0;min-width:72px;margin:0;display:flex;flex-direction:column;gap:var(--space-4)}
.summary i{height:12px;border-radius:var(--radius-mark);background:var(--tone-fill)}
.summary b{font:var(--weight-bold) var(--type-title)}
.summary span{font:var(--weight-regular) var(--type-label);color:var(--text-muted)}
.compare{display:flex;flex-wrap:wrap;gap:var(--space-8)}
.value{position:relative;flex:1 1 90px;min-width:0;display:flex;flex-direction:column;padding:var(--space-12) var(--space-16);border-radius:var(--radius-control);background:var(--raised);color:var(--text-muted);font:var(--weight-regular) var(--type-support)}
.value b{color:var(--text);font:var(--weight-bold) var(--type-title)}
.value.diverged{background:var(--fail-surface);color:var(--fail-text)}.value.diverged b{color:var(--fail-text)}
.steps-box{position:relative;overflow-x:auto;padding:var(--space-4)}
.steps{display:flex;min-width:820px;margin:0;padding:0;list-style:none}
.steps li{position:relative;flex:1;margin:0;color:var(--text-muted);font:var(--weight-regular) var(--type-support)}
.steps li:not(:last-child)::after{content:'';position:absolute;left:36px;right:8px;top:13px;height:2px;background:var(--line)}
.steps li.done:not(:last-child)::after{background:var(--pass-fill)}
.steps li>a,.steps li>span{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-8);min-height:56px;color:inherit;text-decoration:none}
.step-mark{width:28px;height:28px;display:grid;place-items:center;border:1px solid var(--control);border-radius:50%;font:var(--weight-bold) var(--type-label)}
.steps .done{color:var(--text)}.steps .done .step-mark{border-color:var(--pass-surface);background:var(--pass-surface);color:var(--pass-text)}
.steps .now{color:var(--run-text)}.steps .now .step-mark{border:2px solid var(--run-text)}
.steps .selected{font-weight:var(--weight-bold)}.steps .selected.done .step-mark{border-color:var(--action);background:var(--action);color:var(--on-action)}
.prose{display:flex;flex-direction:column;gap:var(--space-12)}
.prose p{white-space:pre-line}
.prose .finding{padding-top:var(--space-16);border-top:1px solid var(--line);color:var(--text);font-weight:var(--weight-medium)}
.prose .result{color:var(--text)}
.prose .verdict{color:var(--text);font:var(--weight-bold) var(--type-heading);letter-spacing:-.02em}
`
