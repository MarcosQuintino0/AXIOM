import type {
  Comparacao,
  Consulta,
  Equivalencia,
  Par,
  Rodada,
} from '../../../contracts/performance.js'
import { medidas, situacoes } from '../../../contracts/performance.js'
import { Fields, type Problems } from './shape.js'

function rodada(fields: Fields): Rodada {
  return {
    id: fields.text('id'),
    ...(fields.has('teste') ? { teste: fields.text('teste') } : {}),
    versao: fields.text('versao'),
    inicio: fields.text('inicio'),
    respostas: fields.number('respostas'),
    requisicoes_por_segundo: fields.number('requisicoes_por_segundo'),
    erros_percentual: fields.number('erros_percentual'),
    conferencias_percentual: fields.has('conferencias_percentual')
      ? fields.number('conferencias_percentual')
      : null,
    descartadas: fields.number('descartadas'),
    ...(fields.has('primeira_ms') ? { primeira_ms: fields.number('primeira_ms') } : {}),
    mediana_ms: fields.number('mediana_ms'),
    p95_ms: fields.number('p95_ms'),
    p99_ms: fields.number('p99_ms'),
    maximo_ms: fields.number('maximo_ms'),
    log: fields.text('log'),
    resumo: fields.text('resumo'),
  }
}

function par(fields: Fields): Par {
  return {
    ordem: fields.choice('ordem', ['original-alterada', 'alterada-original']),
    original: rodada(fields.child('original')),
    alterada: rodada(fields.child('alterada')),
  }
}

function consulta(fields: Fields): Consulta {
  return {
    sql: fields.text('sql'),
    chamadas_por_requisicao: fields.number('chamadas_por_requisicao'),
    tempo_medio_ms: fields.number('tempo_medio_ms'),
    linhas_por_requisicao: fields.number('linhas_por_requisicao'),
  }
}

function equivalencia(fields: Fields): Equivalencia {
  return {
    comparadas: fields.number('comparadas'),
    iguais: fields.number('iguais'),
    diferencas: fields.children('diferencas').map((item) => ({
      requisicao: item.text('requisicao'),
      caminho: item.text('caminho'),
      original: String(item.raw('original') ?? ''),
      alterada: String(item.raw('alterada') ?? ''),
    })),
    ...(fields.has('da_api') ? { da_api: fields.number('da_api') } : {}),
    ...(fields.has('requisicoes')
      ? { requisicoes: fields.list('requisicoes').filter((item) => typeof item === 'string') }
      : {}),
  }
}

function estabilidade(fields: Fields): NonNullable<Comparacao['estabilidade']> {
  return {
    diferenca_percentual: fields.number('diferenca_percentual'),
    limite_percentual: fields.number('limite_percentual'),
    estavel: fields.flag('estavel'),
  }
}

function resumo(fields: Fields): Comparacao['resumo'] {
  return {
    original_ms: fields.number('original_ms'),
    alterada_ms: fields.number('alterada_ms'),
    ganho_percentual: fields.number('ganho_percentual'),
    ganho_ms: fields.number('ganho_ms'),
    pares_favoraveis: fields.number('pares_favoraveis'),
  }
}

function totals(fields: Fields): NonNullable<Comparacao['consultas_totais']> {
  const numbers = (name: 'original' | 'alterada') =>
    fields.list(name).map((item) => {
      if (typeof item === 'number' && Number.isFinite(item)) return item
      fields.problems.add(fields.where, `"${name}" só aceita números`)
      return 0
    })
  return { original: numbers('original'), alterada: numbers('alterada') }
}

/** Fields that only newer comparisons record. */
function extras(
  fields: Fields,
): Pick<
  Comparacao,
  | 'consultas_totais'
  | 'consultas_na_primeira_chamada'
  | 'tempo_no_banco'
  | 'meta_alcancada'
  | 'leitura_conferida'
  | 'mudanca'
> {
  const time = fields.has('tempo_no_banco') ? fields.child('tempo_no_banco') : null
  const first = fields.has('consultas_na_primeira_chamada')
    ? fields.child('consultas_na_primeira_chamada')
    : null
  const change = fields.has('mudanca') ? fields.child('mudanca') : null
  return {
    ...(fields.has('consultas_totais')
      ? { consultas_totais: totals(fields.child('consultas_totais')) }
      : {}),
    ...(first
      ? {
          consultas_na_primeira_chamada: {
            original: first.number('original'),
            alterada: first.number('alterada'),
          },
        }
      : {}),
    ...(time
      ? {
          tempo_no_banco: {
            requisicao: time.text('requisicao'),
            original_ms: time.number('original_ms'),
            alterada_ms: time.number('alterada_ms'),
          },
        }
      : {}),
    ...(fields.has('meta_alcancada') ? { meta_alcancada: fields.flag('meta_alcancada') } : {}),
    ...(fields.has('leitura_conferida')
      ? { leitura_conferida: fields.flag('leitura_conferida') }
      : {}),
    ...(change
      ? { mudanca: { arquivo: change.text('arquivo'), sha256: change.text('sha256') } }
      : {}),
  }
}

/** Validate a comparison file produced by `qa performance comparar`. */
export function parseComparison(value: unknown, where: string, problems: Problems): Comparacao {
  const fields = new Fields(value, where, problems)
  fields.choice('formato', ['performance-comparacao-v1'])
  const consultas = fields.has('consultas') ? fields.child('consultas') : null
  const pares = fields.children('pares').map(par)
  if (!pares.length) problems.add(where, 'a comparação não tem nenhum par de rodadas')
  const verdict = fields.child('veredito')
  return {
    formato: 'performance-comparacao-v1',
    id: fields.text('id'),
    teste: fields.text('teste'),
    api: fields.text('api'),
    medida_principal: fields.choice('medida_principal', medidas),
    original: fields.text('original'),
    alterada: fields.text('alterada'),
    estabilidade: fields.has('estabilidade') ? estabilidade(fields.child('estabilidade')) : null,
    pares,
    resumo: resumo(fields.child('resumo')),
    equivalencia: fields.has('equivalencia') ? equivalencia(fields.child('equivalencia')) : null,
    consultas: consultas && {
      original: consultas.children('original').map(consulta),
      alterada: consultas.children('alterada').map(consulta),
    },
    veredito: {
      situacao: verdict.choice('situacao', situacoes),
      motivos: verdict.strings('motivos'),
    },
    ambiente: fields.texts('ambiente'),
    ...extras(fields),
  }
}
