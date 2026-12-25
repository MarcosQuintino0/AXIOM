import { jointSection } from './joint-words.js'
import type { ReportModel } from './model.js'
import type { ScreenReport } from './screen-model.js'
import { mainResult, screenTitle, visitNames } from './screen-words.js'
import { statusNames } from './words.js'

/** Keep text from breaking Markdown or injecting markup. */
const plain = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replace(/[\\|[\]`*]/g, '\\$&')

/** "## Telas" of the summary: one line per proven correction and per attempt. */
export function screenSection({ achados, tentativas }: ScreenReport): string[] {
  const found = achados.filter((item) => item.chamado)
  const lines = found.map(({ achado, evidence, servidor }) => {
    const main = mainResult(evidence.comparison)
    const visit = visitNames[evidence.comparison.visita_principal]
    return `- **${achado.id}** · ${plain(screenTitle(achado.acao, evidence.comparison))}. De ${main.before} para ${main.after} (${visit}). Chamado: [${achado.id}](chamados/${achado.id}.md).${servidor ? ' Muda também o servidor.' : ''}`
  })
  const attempts = tentativas
    .filter((item) => !item.repetida)
    .map((item) => {
      const measured = item.situacao ? statusNames[item.situacao] : 'Não conferida'
      const state = item.substituida ? 'Substituída, não aplicar' : measured
      return `- ${plain(item.mudanca)} (${plain(item.tela)}) · ${state}: ${plain(item.motivos.join('; '))}.`
    })
  return [
    '## Telas',
    '',
    ...(lines.length ? lines : ['Nenhuma mudança de tela foi comprovada.']),
    ...(attempts.length ? ['', '### Tentativas que não viraram chamado', '', ...attempts] : []),
  ]
}

/** Summary of a mission without API content. */
export function screenOnlySummary(model: ReportModel, telas: ScreenReport): string {
  return [
    `# Performance de ${plain(model.produto)}`,
    '',
    ...screenSection(telas),
    ...jointSection(model.conjuntos),
    '',
    '## Limites',
    '',
    ...model.limites.map((text) => `- ${plain(text)}`),
    '- Os ganhos valem para este ambiente local; não são promessa para produção.',
    '',
  ].join('\n')
}

/** Screen part of the structured result. */
export function screenResultData({ achados, tentativas }: ScreenReport) {
  return {
    achados_de_tela: achados.map(({ achado, evidence, chamado, servidor }) => ({
      achado: achado.id,
      tela: achado.tela,
      titulo: screenTitle(achado.acao, evidence.comparison),
      prioridade: achado.prioridade,
      comparacao: {
        id: evidence.comparison.id,
        veredito: evidence.comparison.veredito,
        medida_principal: evidence.comparison.medida_principal,
        resumo: evidence.comparison.resumo,
        medidas: evidence.comparison.medidas,
      },
      riscos: achado.riscos.map((risk) => ({ ...risk, avaliacaoDoDev: 'pendente' })),
      chamado: chamado ? `chamados/${achado.id}.md` : null,
      ...(servidor
        ? { servidor: { versao: servidor.versao, ordem: servidor.ordem, diff: servidor.arquivo } }
        : {}),
    })),
    tentativas_de_tela: tentativas,
  }
}
