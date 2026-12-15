import { isRecord } from '../../../contracts/record.js'
import type { SecurityMission } from '../../../contracts/security.js'
import { cvssScore, severityOf } from '../cvss.js'
import { owaspFor } from '../owasp.js'
import { classFor, DEFAULT_PRECONDITION, DEFAULT_RESTORE } from './library.js'

export interface DefaultContext {
  mission: SecurityMission
  executions: unknown[]
  candidateCount: number
  now: Date
}

type Raw = Record<string, unknown>

function pick(source: Raw, ...keys: string[]): unknown {
  return keys.map((key) => source[key]).find((value) => value !== undefined)
}

function texts(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function stepFromText(text: string): Raw {
  const [command = '', expected] = text.split(/\s=>\s/, 2)
  return { comando: command.trim(), esperado: expected?.trim() }
}

function fillStep(step: unknown, index: number, last: boolean): Raw {
  const raw = typeof step === 'string' ? stepFromText(step) : isRecord(step) ? step : {}
  return {
    descricao: pick(raw, 'descricao') ?? 'Passo ' + (index + 1),
    comando: raw['comando'],
    resultado_esperado:
      pick(raw, 'resultado_esperado', 'esperado') ??
      (last ? 'O resultado descrito acima.' : 'Resposta normal.'),
  }
}

function fillPoc(source: Raw): Raw {
  const poc = isRecord(source['poc']) ? source['poc'] : {}
  const steps = Array.isArray(poc['passos']) ? poc['passos'] : []
  const filled = steps.map((step, index) => fillStep(step, index, index === steps.length - 1))
  const lastExpected = filled.at(-1)?.['resultado_esperado']
  return {
    pre_condicoes: texts(poc['pre_condicoes']).length
      ? poc['pre_condicoes']
      : [DEFAULT_PRECONDITION],
    passos: filled,
    resultado_vulneravel: pick(poc, 'resultado_vulneravel', 'vulneravel') ?? lastExpected,
    resultado_corrigido: pick(poc, 'resultado_corrigido', 'corrigido'),
    restauracao: pick(poc, 'restauracao') ?? DEFAULT_RESTORE,
    arquivos: Array.isArray(poc['arquivos']) ? poc['arquivos'] : [],
  }
}

function fillSeverity(value: Raw): Raw {
  const vector = pick(value, 'cvss_vetor', 'cvss')
  if (typeof vector !== 'string') return {}
  const score = cvssScore(vector)
  return {
    cvss_vetor: vector,
    cvss_pontuacao: score?.toFixed(1),
    severidade: value['severidade'] ?? (score === undefined ? undefined : severityOf(score)),
  }
}

function fillFinding(value: unknown): unknown {
  if (!isRecord(value)) return value
  const cwe = texts(value['cwe'])
  const titulo = typeof value['titulo'] === 'string' ? value['titulo'] : ''
  const kind = classFor(cwe, titulo)
  return {
    ...value,
    ...fillSeverity(value),
    categoria: pick(value, 'categoria') ?? owaspFor(cwe),
    cwe,
    componentes: Array.isArray(value['componentes']) ? value['componentes'] : [],
    endpoints: texts(value['endpoints']),
    origem: pick(value, 'origem') ?? 'codigo',
    ferramentas: texts(value['ferramentas']),
    resumo_simples: pick(value, 'resumo_simples', 'resumo'),
    por_que_importa: pick(value, 'por_que_importa') ?? kind.why,
    correcao: pick(value, 'correcao') ?? kind.fix,
    cadeia_com: texts(value['cadeia_com']),
    referencias: texts(value['referencias']),
    poc: fillPoc(value),
  }
}

function fillPreparation(value: unknown, mission: SecurityMission): Raw {
  const raw = isRecord(value) ? value : {}
  const listed: unknown = raw['variaveis']
  const variables: unknown[] = Array.isArray(listed) ? listed.slice() : []
  const hasBase = variables.some((item) => isRecord(item) && item['nome'] === 'BASE')
  const first = mission.urls[0] ?? ''
  if (!hasBase)
    variables.unshift({
      nome: 'BASE',
      descricao: 'Endereço do sistema que está sendo testado.',
      bash: `BASE='${first.replace(/\/$/, '')}'`,
      powershell: `$BASE = '${first.replace(/\/$/, '')}'`,
    })
  return { variaveis: variables, arquivos: Array.isArray(raw['arquivos']) ? raw['arquivos'] : [] }
}

/** Complete a compact achados.json: the agent writes only what is specific, the module adds the rest. */
export function fillFindings(input: unknown, context: DefaultContext): unknown {
  const source = isRecord(input) ? input : {}
  const findings = Array.isArray(source['achados'])
    ? source['achados'].map(fillFinding)
    : source['achados']
  const confirmed = Array.isArray(findings)
    ? findings.filter((item) => isRecord(item) && item['confianca'] === 'confirmada').length
    : 0
  const discarded = Array.isArray(source['hipoteses_descartadas'])
    ? source['hipoteses_descartadas']
    : []
  const metrics = isRecord(source['metricas']) ? source['metricas'] : {}
  const coverage = isRecord(source['cobertura']) ? source['cobertura'] : {}
  return {
    preparacao: fillPreparation(source['preparacao'], context.mission),
    missao: {
      nome: context.mission.alvo.nome,
      versao: context.mission.alvo.versao,
      executor: context.mission.executor,
    },
    gerado_em: pick(source, 'gerado_em') ?? context.now.toISOString(),
    achados: findings,
    hipoteses_descartadas: discarded,
    cobertura: {
      categorias: texts(coverage['categorias']),
      lacunas: texts(coverage['lacunas']),
      notas: texts(coverage['notas']),
    },
    metricas: {
      candidatos: context.candidateCount,
      confirmados: confirmed,
      descartados: discarded.length,
      minutos: typeof metrics['minutos'] === 'number' ? metrics['minutos'] : 0,
    },
    execucoes: context.executions,
  }
}
