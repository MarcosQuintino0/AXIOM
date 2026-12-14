import { readFileSync } from 'node:fs'

import ts from 'typescript'

import { escapeHtml as escape } from '../../src/modules/dashboard/html.js'
import { layer } from '../architecture.js'
import { evidenceOverview, growth, priorityPanel } from './evidence-panel.js'
import type { DependencyMap, FileSummary } from './map.js'

type References = Map<string, string>

function asset(name: string) {
  return readFileSync(new URL(name, import.meta.url), 'utf8')
}

function link(path: string, refs: References, detail: string) {
  const id = refs.get(path)
  const label = escape(path) + '<small>' + escape(detail) + '</small>'
  return id ? `<a href="#${id}">${label}</a>` : `<p>${label}</p>`
}

function listLink(node: FileSummary, refs: References) {
  const debt = Object.keys(node.debt).length
  const priority = node.priority
  const delta = growth(priority?.delta)
  const change =
    delta !== null && delta > 0 ? '<small class="warn">Acoplamento crescente</small>' : ''
  const status = priority
    ? priority.points + ' pontos · ' + priority.missing.length + ' lacunas'
    : debt + ' limites'
  return `<a data-file="${escape(node.path)}" href="#${refs.get(node.path)}"
    data-rank="${priority?.rank ?? debt}" data-growth="${delta ?? -100000}" data-lines="${priority?.lines ?? 0}" data-complexity="${priority?.complexity ?? 0}"
    data-layer="${escape(layer(node.path))}" data-debt="${debt}" data-changes="${node.changes}" data-consumers="${node.consumers.length}" data-edges="${node.runtime}">
    ${escape(node.path)}
    <small>${status} · ${node.changes} alterações · ${node.consumers.length} consumidores</small>${change}</a>`
}

function renderDetails(node: FileSummary, refs: References, index: number) {
  const changes = Object.entries(node.debt).map(
    ([scope, value]) => `<li><code>${escape(scope)}</code> · ${value}</li>`,
  )
  const labels = { runtime: 'Execução', type: 'Tipo', augmentation: 'Extensão' }
  const outgoing = node.imports.map((edge) =>
    link(edge.target, refs, labels[edge.kind] + ' · linha ' + edge.line),
  )
  const consumers = node.consumers.map((path) => link(path, refs, 'Execução'))
  return `<div data-panel="${escape(node.path)}" id="${refs.get(node.path)}" ${index ? 'hidden' : ''}>
    <p>${node.changes} alterações na amostra · ${node.runtime} dependências em execução · ${node.consumers.length} consumidores diretos</p>
    ${priorityPanel(node)}
    <section><h3>Limites estruturais antigos</h3>${changes.length ? '<ul>' + changes.join('') + '</ul>' : 'Nenhum limite registrado neste arquivo.'}</section>
    <div class="edges">
    <section><h3>Quem usa este arquivo</h3>${consumers.join('') || 'Sem consumo direto em execução.'}</section>
    <section><h3>O que este arquivo usa</h3>${outgoing.join('') || 'Sem referência local resolvida.'}</section>
    </div>
  </div>`
}

function directory(nodes: FileSummary[], refs: References) {
  const layers = [...new Set(nodes.map((node) => layer(node.path)))]
  const options = layers.map((name) => `<option value="${escape(name)}">${escape(name)}</option>`)
  return `<aside><label>Buscar arquivo<input type="search" id="filter" placeholder="Ex. core/session"></label>
    <label>Camada<select id="scope"><option value="">Todas</option>${options.join('')}</select></label>
    <label>Ordenar por<select id="order"><option value="rank">Prioridade de revisão</option>
    <option value="growth">Aumento de acoplamento</option>
    <option value="complexity">Complexidade estimada</option><option value="lines">Linhas</option>
    <option value="debt">Limites antigos</option>
    <option value="consumers">Consumidores</option><option value="edges">Dependências</option>
    <option value="changes">Frequência de mudança</option></select></label>
    <small id="count" aria-live="polite"></small><nav id="files">${nodes.map((node) => listLink(node, refs)).join('')}</nav></aside>`
}

function overview(data: DependencyMap, nodes: FileSummary[], refs: References) {
  const issues = data.issues.map(
    (issue) => `<li>${escape(issue.file)} · L${issue.line} · ${escape(issue.message)}</li>`,
  )
  const edges = nodes.reduce((total, node) => total + node.runtime, 0)
  const limits = nodes.reduce((total, node) => total + Object.keys(node.debt).length, 0)
  return `<header><div><strong class="tag">QA Intelligence / Engenharia</strong>
  <h1>Mapa de dependências</h1></div><code>${escape(data.revision)}</code></header>
  <div class="stats"><div><small>Arquivos</small><b>${nodes.length}</b></div>
  <div><small>Relações de execução</small><b>${edges}</b></div>
  <div><small>Limites antigos</small><b>${limits}</b></div>
  <div><small>Bloqueios de arquitetura</small><b>${issues.length}</b></div></div>
  ${evidenceOverview(data, refs, edges)}
  ${issues.length ? '<ul class="warn">' + issues.join('') + '</ul>' : ''}`
}

/** Generate the interactive offline dependency report with no runtime package dependency. */
export function renderMap(data: DependencyMap) {
  const nodes = [...data.nodes].sort(
    (left, right) =>
      (right.priority?.rank ?? Object.keys(right.debt).length) -
        (left.priority?.rank ?? Object.keys(left.debt).length) ||
      left.path.localeCompare(right.path),
  )
  const refs = new Map(nodes.map((node, index) => [node.path, 'file-' + index]))
  const js = ts.transpileModule(asset('navigation.ts'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Intelligence · Arquitetura</title>
    <style>${asset('panel.css')}</style></head><body>${overview(data, nodes, refs)}
    <main class="layout">${directory(nodes, refs)}<article><strong class="tag">Detalhes do arquivo</strong>
    <h2 id="active" aria-live="polite">${escape(nodes[0]?.path)}</h2>
    ${nodes.map((node, index) => renderDetails(node, refs, index)).join('')}</article></main>
    <p>Amostra de ${data.commits} commits com alterações em src, até 50 na linha principal do checkout.
    A contagem é por caminho. Mudanças de nome separam o histórico.
    O mapa considera referências locais estáticas e imports dinâmicos com destino resolvido.
    A ausência de consumidores pode indicar uma entrada pública ou independente.</p>
    <script type="module">${js}</script></body></html>`
}
