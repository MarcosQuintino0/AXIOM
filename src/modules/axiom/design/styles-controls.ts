/** Buttons, links, fields, badges, notices and banners. */
export const controls = `
.btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--space-8);min-height:44px;padding:0 var(--space-16);border:1px solid var(--control);border-radius:var(--radius-control);background:var(--panel);color:var(--text);font:var(--weight-medium) var(--type-body);text-decoration:none;cursor:pointer;overflow-wrap:break-word;transition:filter .15s,border-color .15s}
.btn:hover{filter:brightness(1.08);border-color:var(--action)}
.btn:active{filter:brightness(.94)}
.btn-primary{background:var(--action);border-color:var(--action);color:var(--on-action)}
.btn-quiet{background:transparent;border-color:transparent;color:var(--action);padding:0 var(--space-12)}
.btn-danger{background:transparent;border-color:var(--fail-fill);color:var(--fail-text)}
.btn-danger:hover{border-color:var(--fail-text)}
.btn-full{display:flex;width:100%}
.btn:disabled{background:var(--raised);border-color:var(--line);color:var(--text-muted);cursor:not-allowed;filter:none}
.link{display:inline-flex;align-items:center;gap:var(--space-8);min-height:44px;font:var(--weight-medium) var(--type-support);color:var(--action);text-decoration:none}
.link:hover{text-decoration:underline}
.field{display:flex;flex-direction:column;gap:var(--space-8);margin-bottom:var(--space-12);font-weight:var(--weight-medium)}
textarea,select,.search{width:100%;border:1px solid var(--control);border-radius:var(--radius-control);background:var(--canvas);color:var(--text);font:var(--weight-regular) var(--type-body)}
textarea{padding:var(--space-12) var(--space-16);resize:vertical;white-space:pre-wrap}
select{min-height:44px;padding:0 var(--space-12)}
.search{display:flex;align-items:center;gap:var(--space-8);max-width:460px;min-height:44px;padding:0 var(--space-16);color:var(--text-muted)}
.search:focus-within{outline:3px solid var(--action);outline-offset:2px}
.search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:var(--text);font:inherit;min-height:42px}
.choices{margin:0 0 var(--space-12);padding:0;border:0;display:flex;flex-direction:column;gap:var(--space-8)}
.choices legend{padding:0 0 var(--space-8);font-weight:var(--weight-medium)}
.choice{display:flex;gap:var(--space-12);padding:var(--space-12) var(--space-16);border:1px solid var(--control);border-radius:var(--radius-control);cursor:pointer}
.choice:has(input:checked){border-color:var(--action);background:var(--selected)}
.choice input{flex:none;width:18px;height:18px;margin:2px 0 0}
.badge{flex:none;display:inline-flex;align-items:center;gap:var(--space-8);padding:var(--space-4) var(--space-12) var(--space-4) var(--space-8);border-radius:var(--radius-tag);background:var(--tone-surface);color:var(--tone-text);font:var(--weight-medium) var(--type-label);white-space:nowrap}
.badge.tone-run .icon{animation:spin 1.4s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.notice{display:flex;flex-wrap:wrap;gap:var(--space-12);padding:var(--space-12) var(--space-16);border-radius:var(--radius-control);background:var(--tone-surface);color:var(--tone-text);font:var(--weight-regular) var(--type-support)}
.notice strong{color:var(--tone-text)}.notice span{flex:1 1 200px;color:var(--text)}
.notice .link{margin:-12px 0}
.banner{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-16) var(--space-24);padding:var(--space-24);background:var(--tone-surface);border:1px solid var(--line);border-radius:var(--radius-panel)}
.banner.tone-fail{border-color:var(--fail-line)}
.banner-mark{flex:none;width:52px;height:52px;display:grid;place-items:center;border-radius:var(--radius-panel);background:var(--tone-text);color:var(--tone-surface)}
.banner-text{flex:1 1 320px;min-width:0}
.banner h2{font:var(--weight-bold) var(--type-title);letter-spacing:-.02em;color:var(--tone-text)}
.banner p{color:var(--text)}
.empty{display:flex;flex-direction:column;align-items:flex-start;gap:var(--space-12);color:var(--text-muted)}
.empty strong{color:var(--text);font:var(--weight-medium) var(--type-item)}
summary{display:flex;align-items:center;gap:var(--space-8);min-height:44px;width:fit-content;color:var(--action);font:var(--weight-medium) var(--type-support);cursor:pointer}
summary::before{content:'';width:7px;height:7px;border:solid;border-width:0 2px 2px 0;transform:rotate(-45deg)}
details[open]>summary::before{transform:rotate(45deg)}
summary::-webkit-details-marker{display:none}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`
