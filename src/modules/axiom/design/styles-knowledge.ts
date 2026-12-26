/** Rule list, evidence blocks and notes of the Knowledge Core. */
export const knowledgeStyles = `
.core-note{display:flex;align-items:center;gap:var(--space-8);font:var(--weight-regular) var(--type-support);color:var(--text-muted)}
.core-rule{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-4) var(--space-16);min-width:0}
.core-rule code{min-width:0}
.core-rule a{text-decoration:none}
tr:hover .core-rule a{color:var(--action)}
.core-state{display:flex;flex-wrap:wrap;gap:var(--space-8)}
.core-block{display:grid;gap:var(--space-8);padding:var(--space-16) 0;border-top:1px solid var(--line)}
.core-block h3{font:var(--weight-regular) var(--type-support);color:var(--text-muted)}
.core-block p{color:var(--text);white-space:pre-line}
.core-block p.core-observed{color:var(--warn-text)}
.core-block p.core-origin{display:flex;align-items:center;gap:var(--space-8);font:var(--weight-regular) var(--type-label);color:var(--text-muted)}
.core-related{display:grid;justify-items:start;gap:var(--space-4);padding-top:var(--space-16);border-top:1px solid var(--line)}
`
