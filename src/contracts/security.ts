import { failOnErrors, Reader } from './security-reader.js'

export const intensities = ['passivo', 'seguro', 'ativo'] as const
export type Intensity = (typeof intensities)[number]

export const severities = ['critica', 'alta', 'media', 'baixa', 'info'] as const
export type Severity = (typeof severities)[number]

const confidences = ['confirmada', 'provavel', 'hipotese'] as const
export type Confidence = (typeof confidences)[number]

const origins = ['ferramenta', 'codigo', 'teste'] as const
type Origin = (typeof origins)[number]

/** Authorization record that every security command checks before touching a target. */
export interface SecurityMission {
  alvo: { nome: string; versao: string }
  autorizado_por: string
  executor: string
  periodo: { inicio: string; fim: string }
  intensidade: Intensity
  urls: string[]
  rede_docker?: string | undefined
  /** Address of each URL as the scanner containers see it, in the same order as `urls`. */
  urls_container?: string[] | undefined
  fontes: string[]
  exclusoes: string[]
  limite_req_s: number
  max_minutos_por_ferramenta: number
  contato_parada: string
  /** Reference to the written authorization. Mandatory for any host that is not loopback. */
  autorizacao_escrita?: string | undefined
  /** Must be true to run active techniques on a host that is not loopback. */
  permite_ativo?: boolean | undefined
  /** Largest synchronized burst the mission allows (default 20, at most 50). */
  rajada_max?: number | undefined
  /** Command that resets the lab, when the mission declares one. */
  comando_reset?: string | undefined
  evidencias?: string | undefined
}

export interface ScriptFile {
  nome: string
  conteudo: string
}

interface Preparation {
  variaveis: { nome: string; descricao: string; bash: string; powershell?: string | undefined }[]
  arquivos: ScriptFile[]
}

interface FindingComponent {
  arquivo: string
  linha: number
  /** Optional code text expected within a few lines of linha; checked against the sources. */
  trecho?: string | undefined
}

interface FindingPoc {
  pre_condicoes: string[]
  passos: {
    descricao: string
    comando?: string | undefined
    resultado_esperado: string
    /** Short distinctive text the reader looks for in a long or truncated output. */
    procure?: string | undefined
  }[]
  resultado_vulneravel: string
  resultado_corrigido: string
  restauracao: string
  arquivos: ScriptFile[]
}

export interface Finding {
  id: string
  titulo: string
  severidade: Severity
  confianca: Confidence
  categoria: string
  cwe: string[]
  componentes: FindingComponent[]
  /** Where the vulnerable code path is used, as "file:line - note". */
  usos: string[]
  endpoints: string[]
  origem: Origin
  ferramentas: string[]
  resumo_simples: string
  por_que_importa: string
  impacto: string
  evidencia: string
  poc: FindingPoc
  /** Short reason for the severity. Optional: the report explains each level generically. */
  justificativa_gravidade?: string | undefined
  /** CVSS 3.1 vector written by the agent; the module computes the score. */
  cvss_vetor?: string | undefined
  cvss_pontuacao?: string | undefined
  correcao: string
  cadeia_com: string[]
  referencias: string[]
}

export interface ToolExecution {
  ferramenta: string
  comando: string
  imagem: string
  duracao_s: number
  codigo_saida: number | null
  status: 'ok' | 'falhou' | 'indisponivel' | 'pulada'
  nota?: string | undefined
}

/** A scanner result after normalisation. The agent confirms or discards it. */
export interface Candidate {
  id: string
  ferramentas: string[]
  regra: string
  titulo: string
  severidade: Severity
  categoria: string
  cwe: string[]
  arquivo?: string | undefined
  linha?: number | undefined
  endpoint?: string | undefined
  descricao: string
  evidencia: string
  ocorrencias: number
  /** Reason the candidate was treated as noise. Absent for candidates worth reading. */
  ruido?: string | undefined
}

export interface CandidatesFile {
  gerado_em: string
  candidatos: Candidate[]
  ruido: Candidate[]
  omitidos: number
}

export interface FindingsFile {
  missao: { nome: string; versao: string; executor: string }
  gerado_em: string
  preparacao: Preparation
  achados: Finding[]
  hipoteses_descartadas: { hipotese: string; motivo: string }[]
  cobertura: { categorias: string[]; lacunas: string[]; notas: string[] }
  metricas: {
    candidatos: number
    confirmados: number
    descartados: number
    minutos: number
  }
  execucoes: ToolExecution[]
}

const readMission = (reader: Reader): SecurityMission => ({
  alvo: { nome: reader.child('alvo').text('nome'), versao: reader.child('alvo').text('versao') },
  autorizado_por: reader.text('autorizado_por'),
  executor: reader.text('executor'),
  periodo: {
    inicio: reader.child('periodo').text('inicio'),
    fim: reader.child('periodo').text('fim'),
  },
  intensidade: reader.oneOf('intensidade', intensities),
  urls: reader.texts('urls', { min: 1 }),
  rede_docker: reader.maybeText('rede_docker'),
  urls_container: reader.texts('urls_container', { optional: true }),
  fontes: reader.texts('fontes', { optional: true }),
  exclusoes: reader.texts('exclusoes', { optional: true }),
  limite_req_s: reader.number('limite_req_s', 0.1, 100),
  max_minutos_por_ferramenta: reader.number('max_minutos_por_ferramenta', 1, 180),
  contato_parada: reader.text('contato_parada'),
  autorizacao_escrita: reader.maybeText('autorizacao_escrita'),
  permite_ativo: reader.maybeBoolean('permite_ativo'),
  rajada_max: reader.maybeNumber('rajada_max', 1, 50),
  comando_reset: reader.maybeText('comando_reset'),
  evidencias: reader.maybeText('evidencias'),
})

/** Parse a mission file, listing every structural problem found. Policy checks live in scope. */
export function parseMission(value: unknown): SecurityMission {
  const errors: string[] = []
  const mission = readMission(Reader.root(value, 'missão', errors))
  failOnErrors('Missão de segurança', errors)
  return mission
}

const readScript = (item: Reader): ScriptFile => ({
  nome: item.text('nome'),
  conteudo: item.text('conteudo'),
})

function readPreparation(reader: Reader): Preparation {
  return {
    variaveis: reader.each(
      'variaveis',
      (item) => ({
        nome: item.text('nome'),
        descricao: item.text('descricao'),
        bash: item.text('bash'),
        powershell: item.maybeText('powershell'),
      }),
      true,
    ),
    arquivos: reader.each('arquivos', readScript, true),
  }
}

function parseFinding(reader: Reader): Finding {
  const poc = reader.child('poc')
  return {
    id: reader.text('id'),
    titulo: reader.text('titulo'),
    severidade: reader.oneOf('severidade', severities),
    confianca: reader.oneOf('confianca', confidences),
    categoria: reader.text('categoria'),
    cwe: reader.texts('cwe', { optional: true }),
    componentes: reader.each(
      'componentes',
      (item) => ({
        arquivo: item.text('arquivo'),
        linha: item.number('linha', 0, 10_000_000),
        trecho: item.maybeText('trecho'),
      }),
      true,
    ),
    endpoints: reader.texts('endpoints', { optional: true }),
    usos: reader.texts('usos', { optional: true }),
    origem: reader.oneOf('origem', origins),
    ferramentas: reader.texts('ferramentas', { optional: true }),
    resumo_simples: reader.text('resumo_simples'),
    por_que_importa: reader.text('por_que_importa'),
    impacto: reader.text('impacto'),
    evidencia: reader.text('evidencia'),
    poc: {
      pre_condicoes: poc.texts('pre_condicoes', { optional: true }),
      passos: poc.each('passos', (step) => ({
        descricao: step.text('descricao'),
        comando: step.maybeText('comando'),
        resultado_esperado: step.text('resultado_esperado'),
        procure: step.maybeText('procure'),
      })),
      resultado_vulneravel: poc.text('resultado_vulneravel'),
      resultado_corrigido: poc.text('resultado_corrigido'),
      restauracao: poc.text('restauracao'),
      arquivos: poc.each('arquivos', readScript, true),
    },
    justificativa_gravidade: reader.maybeText('justificativa_gravidade'),
    cvss_vetor: reader.maybeText('cvss_vetor'),
    cvss_pontuacao: reader.maybeText('cvss_pontuacao'),
    correcao: reader.text('correcao'),
    cadeia_com: reader.texts('cadeia_com', { optional: true }),
    referencias: reader.texts('referencias', { optional: true }),
  }
}

function parseExecution(reader: Reader): ToolExecution {
  return {
    ferramenta: reader.text('ferramenta'),
    comando: reader.text('comando'),
    imagem: reader.text('imagem'),
    duracao_s: reader.number('duracao_s', 0, 1_000_000),
    codigo_saida: reader.nullableInteger('codigo_saida'),
    status: reader.oneOf('status', ['ok', 'falhou', 'indisponivel', 'pulada']),
    nota: reader.maybeText('nota'),
  }
}

/** Parse achados.json. Ids must be unique and chain references must point to existing findings. */
export function parseFindings(value: unknown): FindingsFile {
  const errors: string[] = []
  const root = Reader.root(value, 'achados', errors)
  const mission = root.child('missao')
  const coverage = root.child('cobertura')
  const metrics = root.child('metricas')
  const file: FindingsFile = {
    missao: {
      nome: mission.text('nome'),
      versao: mission.text('versao'),
      executor: mission.text('executor'),
    },
    gerado_em: root.text('gerado_em'),
    preparacao: readPreparation(root.child('preparacao')),
    achados: root.each('achados', parseFinding),
    hipoteses_descartadas: root.each(
      'hipoteses_descartadas',
      (item) => ({
        hipotese: item.maybeText('hipotese') ?? item.maybeText('titulo') ?? item.text('hipotese'),
        motivo: item.text('motivo'),
      }),
      true,
    ),
    cobertura: {
      categorias: coverage.texts('categorias', { optional: true }),
      lacunas: coverage.texts('lacunas', { optional: true }),
      notas: coverage.texts('notas', { optional: true }),
    },
    metricas: {
      candidatos: metrics.number('candidatos', 0, 1e6),
      confirmados: metrics.number('confirmados', 0, 1e6),
      descartados: metrics.number('descartados', 0, 1e6),
      minutos: metrics.number('minutos', 0, 1e5),
    },
    execucoes: root.each('execucoes', parseExecution, true),
  }
  const ids = file.achados.map((finding) => finding.id)
  if (new Set(ids).size !== ids.length) errors.push('achados: ids duplicados')
  for (const finding of file.achados)
    for (const other of finding.cadeia_com)
      if (!ids.includes(other)) errors.push(finding.id + '.cadeia_com: ' + other + ' não existe')
  failOnErrors('Achados', errors)
  return file
}
