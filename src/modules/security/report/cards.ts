import type { Confidence, Finding, ScriptFile, Severity } from '../../../contracts/security.js'
import { explainVector } from '../cvss.js'
import { maskSecrets } from '../mask.js'
import { declaredFile, ensureGlobOff, isRestoreCommand, restoreLines } from '../proof-text.js'
import { manualBrowserSteps } from './browser-steps.js'
import { burstFileName, type BurstRules, portableBurstScript } from './burst-script.js'
import { termsIn } from './glossary.js'
import { anchor, esc, list, paragraphs } from './html.js'
import { FINAL_RESET, resultMarker } from './library.js'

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

/** Helper scripts shown in full so the reader can save and run them. */
export function scriptBlocks(files: readonly ScriptFile[]): string {
  return files
    .map(
      (file) =>
        `<p>Arquivo <code>${esc(file.nome)}</code> (salve com este nome na pasta atual):</p>${code(file.conteudo)}`,
    )
    .join('')
}

function severityReason(finding: Finding): string {
  if (!finding.cvss_vetor) return ''
  const reasons = explainVector(finding.cvss_vetor)
  const because = reasons.length
    ? `Gravidade ${SEVERITY_LABEL[finding.severidade].toLowerCase()} porque: ${reasons.join('; ')}. `
    : ''
  return `${esc(because)}<span class="meta">CVSS 3.1: ${esc(finding.cvss_pontuacao ?? '?')} <code>${esc(finding.cvss_vetor)}</code></span> `
}

/** One plain line for each technical term the card uses, so the reader need not scroll to the glossary. */
function plainTerms(finding: Finding): string {
  const text = [
    finding.resumo_simples,
    finding.por_que_importa,
    finding.impacto,
    finding.titulo,
  ].join('\n')
  const terms = termsIn(text).filter((term) => term.name !== 'Prova de conceito')
  return terms.length
    ? '<p class="meta">' +
        terms.map((term) => `<strong>${esc(term.name)}</strong>: ${esc(term.meaning)}`).join(' ') +
        '</p>'
    : ''
}

function where(finding: Finding): string {
  const files = finding.componentes.map(
    (item) => `<code>${esc(item.arquivo)}${item.linha ? ':' + item.linha : ''}</code>`,
  )
  const endpoints = finding.endpoints.map((endpoint) => `<code>${esc(endpoint)}</code>`)
  if (!files.length && !endpoints.length) return '<p>Não aplicável.</p>'
  return list([...files, ...endpoints])
}

/**
 * A burst step gets a script that needs only Node, and a browser step gets plain manual steps, so
 * a reader without the QA CLI can repeat the proof. The CLI command stays as the operator option.
 */
function portableScript(
  command: string,
  files: readonly ScriptFile[],
  rules: BurstRules,
  name: string,
): string {
  if (command.includes('seguranca navegador')) {
    const spec = declaredFile(command, 'roteiro', files)
    const steps = spec ? manualBrowserSteps(spec.conteudo) : []
    return steps.length ? `<p>No seu navegador:</p>${list(steps.map(esc), true)}` : ''
  }
  const spec = declaredFile(command, 'pedido', files)
  const script = spec ? portableBurstScript(spec.conteudo, rules) : undefined
  return script
    ? `<p>Salve como <code>${esc(name)}</code> e rode <code>node ${esc(name)}</code> (Node 18 ou mais novo, no mesmo terminal da preparação; variável definida por um passo anterior precisa de <code>export NOME</code> antes).</p>${code(script)}`
    : ''
}

/** The reset as one quiet line: the output goes to a log and one status line is printed. */
export function quietReset(reset: string): string {
  if (reset.includes('\n')) return reset
  return `( ${reset} ) > reset.log 2>&1 && echo "laboratório reiniciado (ok)" || echo "laboratório reiniciado (falhou, veja reset.log)"`
}

const REDO =
  'Depois do reset, rode de novo a seção «Antes de começar» (a preparação): o reset apaga contas e dados criados nela.'

/** The restoration as self-sufficient HTML: the exact commands, never "provas.sh does it". */
function restoreHtml(text: string, reset: string | undefined): string {
  const lines = restoreLines(text)
  const resetsLab = reset !== undefined && lines.some((line) => line === reset)
  if (text.trim() === FINAL_RESET)
    return reset
      ? `<p>Quando terminar todas as comprovações, reinicie o laboratório:</p>${code(quietReset(reset))}<p>${REDO}</p>`
      : '<p>Quando terminar todas as comprovações, reinicie o laboratório com o comando de reset da missão.</p>'
  if (resetsLab)
    return `<p>Reinicie o laboratório:</p>${code(reset ? quietReset(reset) : text)}<p>${REDO}</p>`
  if (lines.length && lines.every((line) => isRestoreCommand(line)))
    return `<p>Rode, nesta ordem:</p>${code(lines.join('\n'))}`
  return `<p>${esc(text)}</p>`
}

function commandHtml(command: string | undefined, script: string): string {
  if (!command) return ''
  const shown = code(ensureGlobOff(command))
  return script
    ? script + '<p class="meta">Alternativa para quem tem a CLI do QA e a missão:</p>' + shown
    : shown
}

function stepHtml(finding: Finding, shared: readonly ScriptFile[], rules: BurstRules) {
  const { poc } = finding
  let bursts = 0
  const required: string[] = []
  const visual: string[] = []
  for (const step of poc.passos) {
    const browser = step.comando?.includes('seguranca navegador') === true
    if (step.comando?.includes('seguranca rajada')) bursts++
    const script = step.comando
      ? portableScript(
          step.comando,
          [...poc.arquivos, ...shared],
          rules,
          burstFileName(finding.id, bursts),
        )
      : ''
    const command = commandHtml(step.comando, script)
    const marker = resultMarker(step)
    const seek = marker ? ` Procure por: <code>${esc(marker)}</code>.` : ''
    const html = `<p>${esc(step.descricao)}</p>${command}<p class="meta">Você deve ver: ${esc(step.resultado_esperado)}${seek}</p>`
    ;(browser ? visual : required).push(html)
  }
  return { required, visual }
}

function proof(finding: Finding, shared: readonly ScriptFile[], rules: BurstRules): string {
  const { poc } = finding
  const { required, visual } = stepHtml(finding, shared, rules)
  return [
    scriptBlocks(poc.arquivos),
    poc.pre_condicoes.length
      ? '<p><strong>Antes de começar:</strong></p>' + list(poc.pre_condicoes.map(esc))
      : '',
    list(required, true),
    visual.length
      ? '<h3>Confirmação visual (opcional)</h3><p class="meta">A prova acima já basta; este passo só mostra o efeito no navegador.</p>' +
        visual.join('')
      : '',
    `<div class="expect bad"><strong>Se o problema existir, você verá:</strong> ${esc(poc.resultado_vulneravel)}</div>`,
    `<div class="expect good"><strong>Depois da correção, você verá:</strong> ${esc(poc.resultado_corrigido)}</div>`,
    `<h3>Como desfazer o teste</h3>${restoreHtml(poc.restauracao, rules.reset)}`,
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
export function renderCard(
  finding: Finding,
  titles: ReadonlyMap<string, string>,
  shared: readonly ScriptFile[] = [],
  rules: BurstRules = { cap: 5, mutating: false },
): string {
  const severity = finding.severidade
  return `<section class="card ${severity}" id="${anchor(finding.id)}">
<h2 style="border:0;margin-top:0">${esc(finding.id)} — ${esc(finding.titulo)}</h2>
<p><span class="badge ${severity}">${SEVERITY_LABEL[severity]}</span><span class="badge plain">${esc(finding.confianca)}</span><span class="badge plain">${esc(finding.categoria)}</span>${finding.cwe.map((cwe) => `<span class="badge plain">${esc(cwe)}</span>`).join('')}</p>
<h3>O que é</h3>${paragraphs(finding.resumo_simples)}${plainTerms(finding)}
<h3>Por que importa</h3>${paragraphs(finding.por_que_importa)}
<h3>O que um atacante poderia fazer</h3>${paragraphs(finding.impacto)}
<h3>Onde está</h3>${where(finding)}${finding.usos.length ? '<p>Onde o código vulnerável é usado:</p>' + list(finding.usos.map(esc)) : ''}
<h3>Como comprovar</h3>${proof(finding, shared, rules)}
<h3>Como corrigir</h3>${paragraphs(finding.correcao)}
<h3>Evidência</h3>${code(maskSecrets(finding.evidencia))}
<h3>Por que esta gravidade</h3><p>${severityReason(finding)} ${esc(finding.justificativa_gravidade ?? '')} ${esc(SEVERITY_MEANING[severity])} ${esc(CONFIDENCE_MEANING[finding.confianca])}</p>
${chain(finding, titles)}
${finding.referencias.length ? '<h3>Referências</h3>' + list(finding.referencias.map((reference) => '<code>' + esc(reference) + '</code>')) : ''}
</section>`
}
