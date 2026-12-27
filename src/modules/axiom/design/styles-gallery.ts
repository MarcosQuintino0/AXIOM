/** Private media of a ticket. Keep the entire image visible, including text near the edges. */
export const galleryStyles = `
.v2-zoho-gallery{min-width:0;padding-block:16px;border-top:1px solid var(--line)}
.v2-zoho-gallery h3 small{font-weight:500;margin-left:.5em}
.v2-zoho-images{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))}
.v2-zoho-images a{display:grid;gap:6px;overflow-wrap:anywhere;font-size:.88rem;color:var(--action);text-decoration:none}
.v2-zoho-images img{background:var(--raised);border-radius:8px;border:1px solid var(--line);width:100%;height:118px;object-fit:contain;transition:border-color .15s}
.v2-zoho-images a:is(:hover,:focus-visible) img{border-color:var(--action)}
.v2-zoho-tools{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:flex-start}
.v2-zoho-tools details[open]{flex-basis:100%}
.v2-zoho-tools p{font-size:.9rem}
`
