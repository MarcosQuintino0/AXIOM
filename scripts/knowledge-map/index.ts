import { readFileSync } from 'node:fs'

import ts from 'typescript'

import type { KnowledgeView } from '../../src/context/knowledge/index.js'
import { day, escapeHtml, icon } from '../observatory/view/format.js'

function asset(name: string) {
  return readFileSync(new URL(name, import.meta.url), 'utf8')
}

function client() {
  return ts.transpileModule(asset('client.ts'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
    },
  }).outputText
}

// Include only fields of the public view. The data block must never terminate its script element.
function payload(view: KnowledgeView) {
  const fields = [
    'items',
    'conflicts',
    'gaps',
    'source',
    'reason',
    'key',
    'ids',
    'id',
    'kind',
    'origin',
    'line',
    'version',
    'text',
    'validFrom',
    'validTo',
    'claim',
    'review',
    'verdict',
    'reviewedOn',
    'reviewer',
    'target',
    'value',
    'derivedFrom',
    'stale',
    'digest',
  ]
  return JSON.stringify({ items: view.items, conflicts: view.conflicts, gaps: view.gaps }, fields)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
}

function header(view: KnowledgeView) {
  const stale = view.items.filter((item) => item.stale).length
  return `<header><div class="wrap bar"><strong>${icon('skills')} QA Intelligence</strong>
    <span>Mapa do produto</span></div></header>
    <main class="wrap"><section class="overview">
      <div><span class="eyebrow">${escapeHtml(view.organization)}</span><h1>${escapeHtml(view.product)}</h1></div>
      <dl><div><dt>Versão</dt><dd>${escapeHtml(view.version)}</dd></div>
        <div><dt>Revisão</dt><dd>${escapeHtml(String(view.revision))}</dd></div>
        <div><dt>Data de referência</dt><dd>${day(view.asOf)}</dd></div></dl>
    </section>
    <aside>${icon('alert')}<span><b>Cópia local estática.</b> Se o acesso a uma fonte mudar, invalide esta cópia e gere outra com as permissões atuais.</span></aside>
    ${stale ? `<p class="warning">Itens defasados nesta visão · ${stale}. Confira a disponibilidade das fontes antes de concluir.</p>` : ''}`
}

/** Render only the caller's authorized view, without opening origins or embedding external assets. */
export function renderKnowledgeMap(view: KnowledgeView): string {
  return `<!doctype html><html lang="pt-BR"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <title>${escapeHtml(view.product)} · Mapa do produto</title>
    <style>${asset('map.css')}</style></head><body>${header(view)}
    <noscript>Ative o JavaScript local para navegar no mapa.</noscript>
    <nav aria-label="Explorar o mapa" id="sections"></nav>
    <div class="workspace"><section class="panel" id="directory" aria-label="Índice">
      <label for="search">Buscar nesta seção</label>
      <div class="search">${icon('search')}<input type="search" id="search" autocomplete="off" placeholder="Digite um termo"></div>
      <div class="row"><span id="summary" aria-live="polite"></span><button id="clear">Limpar</button></div>
      <div id="results"></div><div class="row"><button id="previous">Anterior</button>
        <span id="page"></span><button id="next">Próxima</button></div>
    </section>
    <article class="panel" id="detail" aria-label="Detalhes" tabindex="-1"></article></div>
    <footer>QA Intelligence · Visão autorizada desta versão · Uso local</footer></main>
    <script type="application/json" id="payload">${payload(view)}</script>
    <script type="module">const view = JSON.parse(document.getElementById('payload').textContent)
    ${client()}</script></body></html>`
}
