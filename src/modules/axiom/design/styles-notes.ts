/** Release Notes: the list of tickets, with its search, and the request of one note. */
export const notesStyles = `
.v2-note-page{display:grid;gap:20px}
.v2-note-page>.search{width:100%;border-color:var(--control);border-radius:10px;background:var(--panel)}
.v2-note-group:not(:has(.ticket:not([hidden]))){display:none}
.v2-note-group:has(.ticket[hidden]) .v2-count{display:none}
.v2-notes{margin:0;padding:4px 20px;list-style:none}
.v2-note{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 20px;margin:0;padding:14px 0;border-top:1px solid var(--line)}
.v2-note:first-child{border-top:0}
.v2-note-text{flex:1 1 300px;min-width:0}
.v2-note-text strong{font-weight:670}
.v2-note-text small{margin-top:3px}
#request>.notice+.v2-start{margin-top:18px}
@media(max-width:630px){.v2-notes{padding:2px 16px}.v2-note-text{flex-basis:100%}}
`
