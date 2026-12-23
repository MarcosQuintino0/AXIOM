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
    versao: fields.text('versao'),
    inicio: fields.text('inicio'),
    respostas: fields.number('respostas'),
    requisicoes_por_segundo: fields.number('requisicoes_por_segundo'),
    erros_percentual: fields.number('erros_percentual'),
    conferencias_percentual: fields.has('conferencias_percentual')
      ? fields.number('conferencias_percentual')
      : null,
    descartadas: fields.number('descartadas'),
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
  }
}
