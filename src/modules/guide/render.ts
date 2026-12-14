import { readFileSync } from 'node:fs'

import { redact } from '../../context/safety.js'
import type { GuideDatabase, GuideFinding, GuideReport, GuideStep } from './types.js'

const asset = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const css = asset('guide.css')
const client = asset('../../../dist/modules/guide/guide.js').split('//# sourceMappingURL=')[0]!

const html = (value: unknown) =>
  redact(String(value ?? ''))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const icons = {
  logo: 'M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0m-11 0 2 2 4-4m3 8 5 5',
  file: 'M5 3h9l5 5v13H5z M14 3v6h5M9 13h6m-6 4h5',
  print: 'M6 9V3h12v6M6 18H3V9h18v9h-3M6 14h12v7H6zM17 11h1',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6',
  alert: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v6m0 4h.01',
  db: 'M3 6a9 3 0 1 1 18 0 9 3 0 1 1-18 0v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0',
  screen: 'M3 4h18v13H3zM8 21h8m-4 0v-4',
  zoom: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  book: 'M12 6q-6-4-10-2v15q4-2 10 1 6-3 10-1V4q-4-2-10 2v14',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
}
const icon = (key: keyof typeof icons) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`
function dataPanel(data: GuideDatabase): string {
  const message: Record<string, string> = {
    'not-authorized':
      'Sem autorização para ler o banco. Confira a massa pelas telas permitidas ou peça dados sintéticos ao responsável.',
    'not-linked':
      'Nenhuma leitura vinculada a este achado. A disponibilidade dos dados precisa ser conferida.',
    empty:
      'Nenhum registro compatível na leitura. Solicite dados sintéticos adequados antes de reproduzir.',
  }
  if (!('run' in data)) return `<p>${message[data.status]}</p>`
  const quote = (value: string) => '"' + html(value) + '"'
  const sql = `SELECT ${data.columns.map(quote).join(', ')}
FROM main.${quote(data.table)}
WHERE ${data.filters.map((key) => quote(key) + ' = ?').join(' AND ')}
LIMIT ?`
  return `<p>${message[data.status] ?? `<strong>${data.hasMore ? 'Mais de ' : ''}${data.count} registro(s) na consulta.</strong>`}
  ${data.ids.length ? 'Identificadores sintéticos sugeridos (' + html(data.idColumn) + ') <b>' + data.ids.map(html).join(', ') + '</b>.' : ''}</p>
  <p class="muted">SQLite · ${html(data.run)} · passo ${data.step} · ${html(data.at)}. Confira a disponibilidade atual antes de testar.</p>
  <details><summary>Ver SELECT de leitura</summary><pre>${sql}</pre>
  <p>Até ${data.limit} linhas exibíveis. O leitor pede uma linha extra para detectar mais resultados. Parâmetros e demais valores ficam na sessão.</p></details>`
}

function drawing(step: GuideStep, index: number): string {
  const cursor =
    '<svg class="cursor" viewBox="0 0 30 36" aria-hidden="true"><path d="m3 2 22 16-10 1 6 11-6 3-5-12-7 6Z"/></svg>'
  const label = {
    button: 'Botão',
    row: 'Linha',
    field: 'Campo',
    api: 'Operação',
    read: 'Conferência',
  }[step.kind]
  return `<article class="frame" data-frame>
    <div class="caption">${icon('screen')} Ilustração · ${label}
      ${step.at ? ' · passo técnico ' + step.at : ''}</div>
    <div class="window">
      <div class="bar"><i></i><i></i><i></i><span>${html(step.screen ?? step.title)}</span></div>
      <div class="mock">
        <aside aria-hidden="true">${icon('grid')}${icon('file')}${icon('check')}</aside>
        <div class="surface"><h3>${html(step.title)}</h3>
          ${step.fields.map(([key, value]) => `<div class="field"><span>${html(key)}</span><b>${html(value)}</b></div>`).join('')}
          ${step.target ? `<button class="target ${step.kind}" data-next><span class="pin">${index + 1}</span>${html(step.target)}${cursor}</button>` : ''}
          ${!step.fields.length && !step.target ? `<p class="plain">${html(step.instruction)}</p>` : ''}
        </div>
      </div>
    </div>
    <p class="hint">${step.target ? 'O destaque avança no guia. Nenhuma ação é enviada ao sistema.' : 'Esquema de apoio à reprodução manual.'}</p>
    <p class="paper">${html(step.instruction)}</p><p class="paper">Esperado · ${html(step.expected)}</p>
  </article>`
}

function guideSteps(finding: GuideFinding): GuideStep[] {
  const steps = finding.guide.steps ?? [
    {
      title: 'Reproduza o cenário descrito',
      instruction: finding.steps,
      expected: finding.expected,
      kind: 'read' as const,
      fields: [],
    },
  ]
  return [
    ...steps,
    {
      title: 'Compare o resultado',
      instruction:
        'Compare a sua observação com a evidência. Registre o resultado do teste manual abaixo.',
      expected: finding.expected,
      kind: 'read',
      screen: 'Resultado da investigação',
      fields: [
        ['Esperado', finding.expected],
        ['Observado', finding.observed],
      ],
    },
  ]
}

function stepEntry(step: GuideStep, index: number): string {
  return `
<div class="step"><button data-index="${index}"><span>${index + 1}</span>${html(step.title)}</button>
<div class="copy"><p class="plain">${html(step.instruction)}</p><p class="expect"><b>O que esperar</b><br>${html(step.expected)}</p></div></div>`
}

function pageHeader(finding: GuideFinding): string {
  const { guide } = finding
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${html(finding.id)} · ${html(finding.title)} | QA Intelligence</title><style>${css}</style></head>
<body><header><div class="wrap line"><strong class="brand">${icon('logo')} QA Intelligence</strong>
<div class="line tools"><a href="#prova">${icon('file')} Evidências</a><button id="print">${icon('print')} Imprimir / PDF</button></div></div></header>
<main class="wrap" data-finding="${html(finding.id)}">
<div class="tags"><b>${html(finding.id)}</b><span>${html(guide.channel)} · ${html(finding.run)}</span>
${guide.severity ? `<span>Severidade ${html(guide.severity)}</span>` : ''}<span id="badge">Validação manual pendente</span></div>
<h1>${html(finding.title)}</h1><p class="lead">${html(finding.impact)}</p>
<section class="facts"><div>${icon('check')}<div><small>Esperado pela regra</small><strong>${html(finding.expected)}</strong></div></div>
<div>${icon('alert')}<div><small>Observado na investigação</small><strong>${html(finding.observed)}</strong></div></div>
<a href="#dados">${icon('db')}<div><small>Dados para o teste</small><b>${{ found: 'Consultar candidatos', empty: 'Sem dados compatíveis', 'not-authorized': 'Sem acesso ao banco', 'not-linked': 'Conferir preparação' }[guide.database.status]}</b></div></a></section>
`
}

function walkthrough(
  report: GuideReport,
  guide: GuideFinding['guide'],
  steps: readonly GuideStep[],
): string {
  return `<div class="line heading"><h2>Reprodução passo a passo</h2><button id="reset">Reiniciar guia</button></div>
<p class="notice">Ambiente de laboratório · ${html(report.version)}. Desenhos ilustrativos, sem conexão com o produto.
${guide.channel === 'API' ? 'A evidência é da API. A interface não foi validada.' : ''}</p>
${guide.setup ? `<div class="setup"><b>Antes de começar</b><p>${html(guide.setup)}</p></div>` : ''}
<section class="guide">
<div class="visual"><button id="zoom" aria-haspopup="dialog">${icon('zoom')} Ampliar</button>${steps.map(drawing).join('')}</div>
<div class="steps"><div id="count" aria-live="polite"></div><div class="list">${steps.map(stepEntry).join('')}</div>
<div class="line nav"><button id="prev">Anterior</button><button class="primary" data-next id="next">Próximo passo ${icon('arrow')}</button></div></div></section>
`
}

function evidencePanel(report: GuideReport, finding: GuideFinding): string {
  const { guide } = finding
  return `<div class="cards"><section><h3>${icon('book')} Por que pode ser um bug?</h3>
<blockquote>${html(guide.rule ?? finding.expected)}</blockquote><p>Fonte · ${html(finding.source)}</p>
<p><b>Explicação alternativa</b><br>${html(finding.alternative)}</p>${guide.control ? `<p><b>Controle de comparação</b><br>${html(guide.control)}</p>` : ''}</section>
<section id="dados"><h3>${icon('db')} Dados para reproduzir</h3>${dataPanel(guide.database)}</section></div>
<section id="prova"><h3>${icon('file')} Evidências e limites</h3>
<p>${html(report.id)} · ${html(finding.run)}${finding.replay ? ' · Repetição ' + html(finding.replay) : ''} · ${html(finding.state)}</p>
<p class="plain">${html(finding.steps)}</p>
<p>Na pasta da sessão, consulte <code>${html(finding.run)}/plan.json</code> e <code>${html(finding.run)}/result.json</code>.</p>
${report.limitations.length ? `<ul>${report.limitations.map((limitation) => `<li>${html(limitation)}</li>`).join('')}</ul>` : ''}</section>
`
}

function validationForm(report: GuideReport): string {
  return `<section id="manual"><h3>Você reproduziu o problema?</h3>
<p>Preencha depois do teste no ambiente autorizado. Esta ficha fica na aba e não altera a revisão oficial. Baixe o registro antes de recarregar.</p>
<form><label for="outcome">Resultado da validação</label>
<select id="outcome" required><option value="">Selecione uma opção</option>
${['Reproduzi o bug', 'Não reproduzi', 'Resultado diferente', 'Regra a esclarecer', 'Sem dados compatíveis', 'Não consegui executar'].map((outcome) => `<option>${outcome}</option>`).join('')}</select>
<label for="notes">Ambiente, versão e resultado observado</label>
<textarea id="notes" maxlength="2000" placeholder="Use apenas informações sintéticas e necessárias."></textarea>
<button class="primary">Baixar validação em texto</button></form><p class="paper plain" id="saved"></p></section>
<footer>QA Intelligence · Guia local de reprodução · ${html(report.closed)}</footer></main>
<dialog><div class="line"><b>Tela ilustrativa</b><button id="dismiss">Fechar</button></div><div id="large"></div></dialog>
<script type="module">${client}</script></body></html>`
}

/** Render the offline manual guide using verified evidence and the recorded report. */
export function guidePage(report: GuideReport, finding: GuideFinding): string {
  return (
    pageHeader(finding) +
    walkthrough(report, finding.guide, guideSteps(finding)) +
    evidencePanel(report, finding) +
    validationForm(report)
  )
}
