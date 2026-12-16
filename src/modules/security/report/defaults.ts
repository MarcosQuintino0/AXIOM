import { isRecord } from '../../../contracts/record.js'
import type { SecurityMission } from '../../../contracts/security.js'
import { cvssScore, severityOf } from '../cvss.js'
import { owaspFor } from '../owasp.js'
import { classFor, DEFAULT_PRECONDITION, DEFAULT_RESTORE } from './library.js'

export interface DefaultContext {
  mission: SecurityMission
  executions: unknown[]
  candidateCount: number
  /** Absolute source folders of the mission, exposed to proofs as $FONTES. */
  sources?: string[] | undefined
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
    procure: raw['procure'],
    resultado_esperado:
      pick(raw, 'resultado_esperado', 'esperado') ??
      (last ? 'O resultado descrito acima.' : 'Resposta normal.'),
  }
}

function restoreText(poc: Raw): string {
  const value = poc['restauracao']
  const lines = typeof value === 'string' ? [value] : texts(value)
  if (lines.length) return lines.join('\n')
  const reason = poc['sem_alteracao_persistente']
  return typeof reason === 'string' && reason ? 'Nada a desfazer: ' + reason : DEFAULT_RESTORE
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
    restauracao: restoreText(poc),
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

const HEADER_ONLY_CWE = new Set(['CWE-693', 'CWE-1021'])
const HEADER_TITLE =
  /cabe[cç]alhos?|\bheaders?\b|\bcsp\b|\bhsts\b|x-frame-options|x-content-type|content-security-policy|clickjacking|nosniff|referrer-policy|permissions-policy/i
const ABSENT = /ausen|falta|faltan|sem (?:o |a |prote[cç][aã]o)|missing|\bno\b.*header/i
const OTHER_FLAW =
  /bypass|contorn|csrf|cors|origem|origin|credencia|host|inje[cç]|injection|redirect|limite|tentativa|brute|sess[aã]o|session|token|autentic|autoriz|xss|sql/i

/** A finding that is only about missing security headers never goes above low severity. */
function capHeaderOnly(value: Raw, cwe: readonly string[], title: string): Raw {
  const typed = cwe.length > 0 && cwe.every((item) => HEADER_ONLY_CWE.has(item))
  const text = `${title} ${String(value['resumo'] ?? '')}`
  const byTitle = HEADER_TITLE.test(title) && ABSENT.test(title)
  const only = (typed || (cwe.length === 0 && byTitle)) && !OTHER_FLAW.test(text)
  const severity = value['severidade']
  if (!only || !['media', 'alta', 'critica'].includes(String(severity))) return {}
  return {
    severidade: 'baixa',
    justificativa_gravidade:
      value['justificativa_gravidade'] ??
      'Cabeçalhos de segurança ausentes, sem outro problema comprovado, ficam limitados à gravidade baixa pela ferramenta.',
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
    ...capHeaderOnly({ ...value, ...fillSeverity(value) }, cwe, titulo),
    categoria: pick(value, 'categoria') ?? owaspFor(cwe),
    cwe,
    componentes: Array.isArray(value['componentes']) ? value['componentes'] : [],
    endpoints: texts(value['endpoints']),
    usos: texts(value['usos']),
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

/** Accept "NOME => comando" as a terse variable definition. */
function variableFrom(item: unknown): unknown {
  if (typeof item !== 'string') return item
  const [name = '', command = ''] = item.split(/\s=>\s/, 2)
  return { nome: name.trim(), descricao: 'Obtém ' + name.trim() + '.', bash: command.trim() }
}

function quoted(text: string): string {
  return "'" + text.replaceAll("'", "'\\''") + "'"
}

function builtIn(name: string, description: string, value: string): Raw {
  return {
    nome: name,
    descricao: description,
    bash: `export ${name}=${quoted(value)}`,
  }
}

function fillPreparation(value: unknown, context: DefaultContext): Raw {
  const raw = isRecord(value) ? value : {}
  const listed: unknown = raw['variaveis']
  const variables: unknown[] = Array.isArray(listed) ? listed.map(variableFrom) : []
  const has = (name: string) => variables.some((item) => isRecord(item) && item['nome'] === name)
  const first = (context.mission.urls[0] ?? '').replace(/\/$/, '')
  const automatic: Raw[] = []
  if (!has('BASE'))
    automatic.push(builtIn('BASE', 'Endereço do sistema que está sendo testado.', first))
  const source = context.sources?.[0]
  if (source && !has('FONTES'))
    automatic.push(
      builtIn(
        'FONTES',
        'Pasta do código-fonte analisado (use $FONTES/arquivo nos comandos).',
        source,
      ),
    )
  return {
    variaveis: [...automatic, ...variables],
    arquivos: Array.isArray(raw['arquivos']) ? raw['arquivos'] : [],
  }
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
    preparacao: fillPreparation(source['preparacao'], context),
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
