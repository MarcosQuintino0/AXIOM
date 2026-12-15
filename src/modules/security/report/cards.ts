import type { Confidence, Finding, ScriptFile, Severity } from '../../../contracts/security.js'
import { maskSecrets } from '../mask.js'
import { anchor, esc, list, paragraphs } from './html.js'

export const SEVERITY_LABEL: Readonly<Record<Severity, string>> = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
  info: 'Informativa',
}

const SEVERITY_MEANING: Readonly<Record<Severity, string>> = {
  critica:
    'Pode causar perda de dinheiro, exposição de dados de muitos clientes ou controle do sistema, com pouco esforço. Corrija primeiro.',
  alta: 'Permite ver ou alterar o que não deveria, ou burlar uma regra de negócio, em condições simples. Corrija nesta rodada de trabalho.',
  media:
    'O problema existe, mas exige condições específicas ou tem alcance limitado. Planeje a correção.',
  baixa: 'Enfraquece a defesa, mas sozinho causa pouco dano. Corrija na manutenção normal.',
  info: 'Observação sem risco direto. Registre e acompanhe.',
}

const CONFIDENCE_MEANING: Readonly<Record<Confidence, string>> = {
  confirmada: 'Confirmada: o problema foi reproduzido no ambiente de teste, com a prova abaixo.',
  provavel:
    'Provável: o código ou a ferramenta indicam o problema, mas a reprodução completa não foi feita.',
  hipotese: 'Hipótese: suspeita registrada para investigação; ainda não comprovada.',
}

function code(text: string): string {
  return '<pre><code>' + esc(text) + '</code></pre>'
}

/** Windows users must call curl.exe: plain curl is an alias of Invoke-WebRequest in PowerShell. */
function powershellNote(command: string): string {
  return /^\s*curl\b/.test(command)
    ? '<p class="meta">No PowerShell, troque <code>curl</code> por <code>curl.exe</code> e use aspas duplas nos cabeçalhos.</p>'
    : ''
}

/** Helper scripts shown in full so the reader can save and run them. */
export function scriptBlocks(files: readonly ScriptFile[]): string {
  return files
    .map(
      (file) =>
        `<p>Arquivo <code>${esc(file.nome)}</code> (salve com este nome na pasta atual):</p>${code(file.conteudo)}`,
    )
    .join('')
}

function where(finding: Finding): string {
  const files = finding.componentes.map(
    (item) => `<code>${esc(item.arquivo)}${item.linha ? ':' + item.linha : ''}</code>`,
  )
  const endpoints = finding.endpoints.map((endpoint) => `<code>${esc(endpoint)}</code>`)
  if (!files.length && !endpoints.length) return '<p>Não aplicável.</p>'
  return list([...files, ...endpoints])
}

function proof(finding: Finding): string {
  const { poc } = finding
  const steps = poc.passos.map((step) => {
    const command = step.comando ? code(step.comando) + powershellNote(step.comando) : ''
    return `<p>${esc(step.descricao)}</p>${command}<p class="meta">Você deve ver: ${esc(step.resultado_esperado)}</p>`
  })
  return [
    scriptBlocks(poc.arquivos),
    poc.pre_condicoes.length
      ? '<p><strong>Antes de começar:</strong></p>' + list(poc.pre_condicoes.map(esc))
      : '',
    list(steps, true),
    `<div class="expect bad"><strong>Se o problema existir, você verá:</strong> ${esc(poc.resultado_vulneravel)}</div>`,
    `<div class="expect good"><strong>Depois da correção, você verá:</strong> ${esc(poc.resultado_corrigido)}</div>`,
    `<p><strong>Como desfazer o teste:</strong> ${esc(poc.restauracao)}</p>`,
  ].join('')
}

function chain(finding: Finding, titles: ReadonlyMap<string, string>): string {
  if (!finding.cadeia_com.length) return ''
  const links = finding.cadeia_com.map(
    (id) => `<a href="#${anchor(id)}">${esc(id)}</a> (${esc(titles.get(id) ?? '')})`,
  )
  return `<h3>Combina com</h3><p>Esta falha fica mais perigosa junto com: ${links.join(', ')}.</p>`
}

/** One card per finding, written for readers who are not security specialists. */
export function renderCard(finding: Finding, titles: ReadonlyMap<string, string>): string {
  const severity = finding.severidade
  return `<section class="card ${severity}" id="${anchor(finding.id)}">
<h2 style="border:0;margin-top:0">${esc(finding.id)} — ${esc(finding.titulo)}</h2>
<p><span class="badge ${severity}">${SEVERITY_LABEL[severity]}</span><span class="badge plain">${esc(finding.confianca)}</span><span class="badge plain">${esc(finding.categoria)}</span>${finding.cwe.map((cwe) => `<span class="badge plain">${esc(cwe)}</span>`).join('')}</p>
<h3>O que é</h3>${paragraphs(finding.resumo_simples)}
<h3>Por que importa</h3>${paragraphs(finding.por_que_importa)}
<h3>O que um atacante poderia fazer</h3>${paragraphs(finding.impacto)}
<h3>Onde está</h3>${where(finding)}
<h3>Como comprovar</h3>${proof(finding)}
<h3>Como corrigir</h3>${paragraphs(finding.correcao)}
<h3>Evidência</h3>${code(maskSecrets(finding.evidencia))}
<h3>Por que esta gravidade</h3><p>${finding.cvss_vetor ? `CVSS 3.1: <strong>${esc(finding.cvss_pontuacao ?? '?')}</strong> <code>${esc(finding.cvss_vetor)}</code>. ` : ''}${esc(finding.justificativa_gravidade ?? '')} ${esc(SEVERITY_MEANING[severity])} ${esc(CONFIDENCE_MEANING[finding.confianca])}</p>
${chain(finding, titles)}
${finding.referencias.length ? '<h3>Referências</h3>' + list(finding.referencias.map((reference) => '<code>' + esc(reference) + '</code>')) : ''}
</section>`
}
