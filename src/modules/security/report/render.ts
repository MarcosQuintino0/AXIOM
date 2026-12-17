import type { Finding, FindingsFile, Severity, ToolExecution } from '../../../contracts/security.js'
import { parseFindings, severities } from '../../../contracts/security.js'
import { maskDeepExcept, maskSecrets } from '../mask.js'
import type { BurstRules } from './burst-script.js'
import { CALC_NAME, CALC_SCRIPT, usesCalc } from './calc-script.js'
import { quietReset, renderCard, scriptBlocks, SEVERITY_LABEL } from './cards.js'
import { termsIn } from './glossary.js'
import { GUARD_NAME, guardScript, usesGuard } from './guard-script.js'
import { anchor, esc, list, paragraphs } from './html.js'
import { resetLast } from './library.js'
import { STYLE } from './style.js'

const BAR_COLORS: Readonly<Record<Severity, string>> = {
  critica: '#8b1a1a',
  alta: '#c0392b',
  media: '#b9770e',
  baixa: '#1f6f8b',
  info: '#5b6475',
}

function counts(findings: readonly Finding[]): Map<Severity, number> {
  const result = new Map<Severity, number>(severities.map((severity) => [severity, 0]))
  for (const finding of findings)
    result.set(finding.severidade, (result.get(finding.severidade) ?? 0) + 1)
  return result
}

/** Horizontal bars as inline SVG with text labels, so the chart works in print and screen readers. */
function chart(findings: readonly Finding[]): string {
  const tally = counts(findings)
  const max = Math.max(1, ...tally.values())
  const rows = severities.map((severity, index) => {
    const value = tally.get(severity) ?? 0
    const width = Math.round((value / max) * 360)
    const y = index * 30 + 8
    return `<text x="0" y="${y + 14}" font-size="14" fill="#1d2433">${SEVERITY_LABEL[severity]}</text><rect x="100" y="${y}" width="${Math.max(width, 2)}" height="20" fill="${BAR_COLORS[severity]}"/><text x="${110 + width}" y="${y + 15}" font-size="14" fill="#1d2433">${value}</text>`
  })
  const label =
    'Achados por gravidade: ' +
    severities.map((severity) => `${SEVERITY_LABEL[severity]} ${tally.get(severity)}`).join(', ')
  return `<svg role="img" aria-label="${esc(label)}" viewBox="0 0 520 ${severities.length * 30 + 12}" width="100%" style="max-width:520px"><title>${esc(label)}</title>${rows.join('')}</svg>`
}

function summary(findings: readonly Finding[]): string {
  if (!findings.length)
    return '<p class="note">Nenhuma falha foi confirmada nesta rodada. Isso não prova que o sistema é seguro: veja o que foi coberto e o que ficou de fora no apêndice.</p>'
  const ordered = [...findings].sort(
    (left, right) => severities.indexOf(left.severidade) - severities.indexOf(right.severidade),
  )
  const items = ordered.map(
    (finding) =>
      `<a href="#${anchor(finding.id)}"><strong>${esc(finding.id)}</strong></a> <span class="badge ${finding.severidade}">${SEVERITY_LABEL[finding.severidade]}</span> ${esc(finding.resumo_simples.split('\n')[0] ?? '')}`,
  )
  return `<ul class="summary">${items.map((item) => '<li>' + item + '</li>').join('')}</ul>`
}

/** The fixed helper the tool wrote, shown once so the reader can save and read it. */
function calcBlock(file: FindingsFile): string {
  return usesCalc(file)
    ? `<h3>${CALC_NAME}</h3><p>Auxiliar fixo escrito pela ferramenta (sem rede, sem gravar arquivos): salve com este nome na pasta atual. O <code>provas.sh</code> já o cria.</p><pre><code>${esc(CALC_SCRIPT)}</code></pre>`
    : ''
}

/** The fixed guard the tool wrote, loaded before every node script of a proof. */
function guardBlock(file: FindingsFile, rules: BurstRules | undefined): string {
  return usesGuard(file) && rules
    ? `<h3>${GUARD_NAME}</h3><p>Guarda fixa escrita pela ferramenta: os scripts node rodam com <code>node --import ./qa-guard.mjs</code>, que só deixa passar URLs da missão, não segue redirecionamentos e limita o número de requisições. Salve com este nome na pasta atual; o <code>provas.sh</code> já o cria.</p><pre><code>${esc(guardScript(rules))}</code></pre>`
    : ''
}

function preparation(file: FindingsFile, rules: BurstRules | undefined): string {
  const { variaveis, arquivos } = file.preparacao
  const reset = rules?.reset
  if (!variaveis.length && !arquivos.length && !usesCalc(file) && !usesGuard(file)) return ''
  const rows = variaveis.map(
    (item) =>
      `<h3>${esc(item.nome)}</h3><p>${esc(item.descricao)}</p><pre><code>${esc(item.bash)}</code></pre>`,
  )
  return `<h2>Antes de começar</h2><div class="note">${reset ? `<p>Comece com o laboratório recém-reiniciado: <code>${esc(quietReset(reset))}</code></p>` : ''}<p>Primeiro salve os arquivos listados abaixo, na pasta atual. Depois rode os comandos no mesmo terminal, um por vez (não una nem cole todos de uma vez, e não use pipe entre eles). Eles definem os dados usados nas comprovações.</p><p>No Windows, use o Git Bash (instalado com o Git para Windows): os comandos estão escritos para ele.</p></div>${scriptBlocks(arquivos)}${calcBlock(file)}${guardBlock(file, rules)}${rows.join('')}`
}

function howToRead(): string {
  return `<p>Cada problema tem um cartão com a mesma ordem: o que é, por que importa, onde está, como comprovar, como corrigir e a evidência.</p>
<ul><li><strong>Gravidade</strong> diz o tamanho do dano possível: crítica, alta, média, baixa ou informativa.</li>
<li><strong>Confiança</strong> diz quanto temos de certeza: <em>confirmada</em> foi reproduzida; <em>provável</em> tem forte indício; <em>hipótese</em> ainda precisa de teste.</li>
<li>Os comandos em caixa escura podem ser copiados e colados. Eles usam somente dados de teste e dizem como desfazer o teste.</li></ul>`
}

function execTable(executions: readonly ToolExecution[]): string {
  if (!executions.length) return '<p>Nenhuma ferramenta automática foi registrada.</p>'
  const rows = executions.map(
    (run) =>
      `<tr><td>${esc(run.ferramenta)}</td><td>${esc(run.status)}</td><td>${run.duracao_s} s</td><td>${run.codigo_saida ?? '-'}</td><td>${esc(run.imagem.slice(0, 19))}</td><td>${esc(maskSecrets(run.nota ?? ''))}</td></tr>`,
  )
  return `<table><tr><th>Ferramenta</th><th>Situação</th><th>Duração</th><th>Saída</th><th>Imagem</th><th>Nota</th></tr>${rows.join('')}</table>`
}

function appendix(file: FindingsFile): string {
  const discarded = file.hipoteses_descartadas.map(
    (item) => `<strong>${esc(item.hipotese)}</strong>: ${esc(item.motivo)}`,
  )
  return `<h2>Apêndice técnico</h2>
<h3>Missão</h3><p>${esc(file.missao.nome)} ${esc(file.missao.versao)}, executada por ${esc(file.missao.executor)}.</p>
<h3>Ferramentas executadas</h3>${execTable(file.execucoes)}
<h3>Hipóteses descartadas</h3>${discarded.length ? list(discarded) : '<p>Nenhuma registrada.</p>'}
<h3>Cobertura</h3><p>Categorias examinadas: ${esc(file.cobertura.categorias.join(', ') || 'não informado')}.</p>
${file.cobertura.lacunas.length ? '<p>Não coberto:</p>' + list(file.cobertura.lacunas.map(esc)) : ''}
${file.cobertura.notas.length ? '<p>Observações (itens do laboratório, não são falhas do sistema):</p>' + list(file.cobertura.notas.map(esc)) : ''}
<h3>Números</h3><p>${file.metricas.candidatos} candidatos analisados, ${file.metricas.confirmados} confirmados, ${file.metricas.descartados} descartados, ${file.metricas.minutos} minutos.</p>`
}

function glossary(file: FindingsFile): string {
  const text = JSON.stringify(file.achados)
  const terms = termsIn(text)
  if (!terms.length) return ''
  return `<h2>Glossário</h2><dl>${terms.map((term) => `<dt>${esc(term.name)}</dt><dd>${esc(term.meaning)}</dd>`).join('')}</dl>`
}

/** Commands, scripts and their names are shown as written so every step stays runnable. */
const KEEP_VERBATIM: ReadonlySet<string> = new Set(['comando', 'bash', 'powershell', 'nome'])

/** Literal values the proof itself creates or uses (preparation and steps): test accounts, not secrets. */
function syntheticValues(file: FindingsFile): ReadonlySet<string> {
  const text = [
    ...file.preparacao.variaveis.map((item) => item.bash),
    ...file.preparacao.arquivos.map((item) => item.conteudo),
    ...file.achados.flatMap((item) => item.poc.passos.map((step) => step.comando ?? '')),
  ].join('\n')
  const words = text.split(/[\s'"=:,;&|<>(){}[\]]+/)
  return new Set(words.filter((word) => word.length >= 6 && !word.startsWith('$')))
}

/** Validate the findings against the contract and render one self-contained HTML document. */
export function renderReport(input: unknown, rules?: BurstRules): string {
  const parsed = parseFindings(input)
  const file = parseFindings(maskDeepExcept(parsed, KEEP_VERBATIM, syntheticValues(parsed)))
  const titles = new Map(file.achados.map((finding) => [finding.id, finding.titulo]))
  const ordered = resetLast(
    [...file.achados].sort(
      (left, right) => severities.indexOf(left.severidade) - severities.indexOf(right.severidade),
    ),
    rules?.reset,
  )
  const title = `Relatório de segurança — ${file.missao.nome} ${file.missao.versao}`
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body><main>
<h1>${esc(title)}</h1>
<p class="meta">Gerado em ${esc(file.gerado_em)}. Executor: ${esc(file.missao.executor)}. Todos os testes usaram dados sintéticos em ambiente autorizado.</p>
<h2>Resumo: o que encontramos</h2>${summary(file.achados)}
<h2>Panorama por gravidade</h2>${chart(file.achados)}
<h2>Como ler este relatório</h2>${howToRead()}
${preparation(file, rules)}
<h2>Achados</h2>${ordered.map((finding) => renderCard(finding, titles, file.preparacao.arquivos, rules)).join('\n')}
${glossary(file)}
${appendix(file)}
${paragraphs('Este relatório descreve falhas encontradas em um sistema autorizado. Não o compartilhe fora das pessoas responsáveis pela correção.')}
</main></body></html>
`
}
