/** Why a comparison did not become a ticket, told from its data in everyday words. */
import type { ComparacaoDeTela, DiferencaDeTela } from '../../../contracts/screen-compare.js'
import { newFailures } from '../screen/compare/failures.js'
import { MIN_PAIRS } from '../screen/compare/verdict.js'
import type { ScreenEvidence } from './screen-evidence.js'
import { mainResult, type MeasureRow, measureRows } from './screen-words.js'

const moved: Partial<Record<MeasureRow['key'], (after: string, before: string) => string>> = {
  dados_prontos_ms: (after, before) =>
    `os dados passaram a aparecer em ${after} em vez de ${before}`,
  conteudo_principal_ms: (after, before) =>
    `o conteúdo principal passou a aparecer em ${after} em vez de ${before}`,
  tela_travada_ms: (after, before) =>
    `a tela passou a ficar travada por ${after} em vez de ${before}`,
  tela_pulando: (after, before) => `a tela passou a pular mais (${after} em vez de ${before})`,
  bytes_total: (after, before) => `a tela passou a baixar ${after} em vez de ${before}`,
  requisicoes: (after, before) =>
    `a tela passou a fazer ${after} pedidos de dados e arquivos em vez de ${before}`,
}

const when = { primeira: 'na primeira visita', retorno: 'ao voltar' }

function gotWorse(comparison: ComparacaoDeTela): string[] {
  return measureRows(comparison).flatMap((row) => {
    const worse = row.real && row.larger
    const phrase = worse ? moved[row.key] : undefined
    return phrase ? [`${when[row.visita]}, ${phrase(row.after, row.before)}`] : []
  })
}

const kindsOfDifference: Record<DiferencaDeTela['tipo'], string> = {
  'texto-ou-controle': 'o que a tela mostra mudou',
  console: 'apareceu um erro',
  chamadas: 'mudaram as chamadas ao servidor',
  imagem: 'a aparência mudou',
}

function behaviourChanged({ comportamento }: ComparacaoDeTela): string | null {
  const [first] = comportamento?.reprovam ?? []
  if (!first) return null
  const where = first.situacao.replace(/^(?:conferir|estado): /, '')
  return `a tela deixou de se comportar como antes: em "${where}", ${kindsOfDifference[first.tipo]}`
}

function noProof(comparison: ComparacaoDeTela): string {
  const { pares, resumo, comportamento, veredito } = comparison
  const main = mainResult(comparison)
  if (pares.length < MIN_PAIRS && resumo.pares_favoraveis < pares.length)
    return 'o teste parou cedo: a mudança já não foi melhor em uma repetição, então não há como comprovar'
  if (resumo.pares_favoraveis < pares.length)
    return `o resultado oscilou: só ${resumo.pares_favoraveis} de ${pares.length} repetições ficaram melhores`
  if (veredito.situacao === 'descartado')
    return `não melhorou: de ${main.before} para ${main.after}`
  if (!comportamento?.roteiro_completo)
    return 'o teste não conferiu o resto da tela, então não há prova de que ela continua funcionando'
  return `o ganho foi pequeno demais para comprovar: de ${main.before} para ${main.after}`
}

/** The verdict of a comparison that is not proven, without the words of the tool. */
function verdictReasons(comparison: ComparacaoDeTela): string[] {
  const { comportamento, estabilidade } = comparison
  if (comportamento && !comportamento.leitura_confiavel)
    return ['a leitura da tela não foi confiável, então nada se conclui dela']
  const changed = behaviourChanged(comparison)
  if (changed) return [changed]
  if (!estabilidade.estavel)
    return ['o computador oscilou demais durante o teste, então não dá para concluir']
  const [failed] = newFailures(comparison.pares)
  if (failed)
    return [
      `na versão nova, a chamada ${failed} falhou em mais visitas do que na atual; sem parte dos dados a tela fica pronta antes, então o tempo não vale`,
    ]
  const worse = comparison.veredito.situacao === 'descartado' ? gotWorse(comparison) : []
  return worse.length ? worse.slice(0, 3) : [noProof(comparison)]
}

/**
 * Why this comparison cannot be delivered as a ticket; empty when it can. `untested` are the routes
 * the screen now asks more of and that no API load test with the new calls covers.
 */
export function withheld({ comparison }: ScreenEvidence, untested: readonly string[]): string[] {
  const proven =
    comparison.veredito.situacao === 'comprovado' &&
    comparison.comportamento?.leitura_confiavel !== false
  if (!proven) return verdictReasons(comparison)
  return untested.length
    ? [
        `a tela passa a pedir mais do servidor: antes do chamado, compare a API (k6) com a nova quantidade de chamadas em ${untested.join(', ')}, e anote a comparação em "comparacao_api"`,
      ]
    : []
}
