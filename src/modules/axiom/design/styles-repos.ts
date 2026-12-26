/** Repositories: lock state in the list, the performance laboratory, the form and the rules. */
export const repoStyles = `
.repo-lock{display:flex;flex-wrap:wrap;gap:var(--space-8) var(--space-16)}
.repo-lock>span{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-4)}
.repo-env{display:inline-flex;align-items:center;gap:var(--space-8)}
.repo-limited{color:var(--run-text);font-weight:var(--weight-medium)}
.repo-lab{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-16)}
.repo-lab>div{flex:1 1 240px;min-width:0;display:grid;gap:var(--space-4)}
.repo-flow{display:flex;flex-wrap:wrap;gap:var(--space-12) var(--space-24);margin:0;padding:var(--space-16) 0 0;border-top:1px solid var(--line);list-style:none}
.repo-flow li{flex:1 1 200px;display:flex;align-items:center;gap:var(--space-12);margin:0}
.repo-form form{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-12)}
.repo-form form>*{flex:1 1 100%;min-width:0}
.repo-form form>.btn{flex:0 0 auto}
.repo-form form>a.btn{margin-right:auto}
.repo-count{font:var(--weight-regular) var(--type-support);color:var(--text-muted)}
.repo-note{display:flex;align-items:center;gap:var(--space-8)}
@media(max-width:740px){
.repo-flow li{flex-basis:100%}
}
`
