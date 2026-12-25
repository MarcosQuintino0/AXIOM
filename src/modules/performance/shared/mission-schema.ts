import type {
  AmbienteDeTela,
  BlocoDeFrontend,
  MissaoDeTela,
  PerformanceMission,
  PerformanceVersion,
} from '../../../contracts/performance.js'

type Data = Record<string, unknown>

const isData = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

const PASTA_K6 =
  'Informe a pasta onde o código k6 deve ficar (pasta_k6). Não há pasta padrão em projetos reais.'
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

const isVariable = (entry: [string, unknown]): entry is [string, string] =>
  ENV_NAME.test(entry[0]) && typeof entry[1] === 'string'

/** Collects every problem so the user fixes the mission in one pass. */
class Reader {
  readonly problems: string[] = []

  object(value: unknown, path: string, keys: readonly string[]): Data {
    if (!isData(value)) {
      this.problems.push(`${path} precisa ser um objeto`)
      return {}
    }
    for (const key of Object.keys(value))
      if (!keys.includes(key)) this.problems.push(`campo desconhecido: ${path}.${key}`)
    return value
  }

  text(value: unknown, path: string, message?: string): string {
    if (isText(value)) return value
    this.problems.push(message ?? `${path} precisa ser um texto preenchido`)
    return ''
  }

  optionalText(value: unknown, path: string): string | undefined {
    return value === undefined ? undefined : this.text(value, path)
  }

  list(value: unknown, path: string, minimum = 1): string[] {
    if (Array.isArray(value) && value.length >= minimum && value.every(isText)) return value
    this.problems.push(`${path} precisa ser uma lista de textos`)
    return []
  }

  map(value: unknown, path: string): Record<string, string> | undefined {
    if (value === undefined) return undefined
    const entries = isData(value) ? Object.entries(value) : undefined
    if (entries?.every(isVariable)) return Object.fromEntries(entries)
    this.problems.push(`${path} precisa ser um objeto de variáveis com valores de texto`)
    return undefined
  }

  positive(value: unknown, path: string): number {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
    this.problems.push(`${path} precisa ser um número maior que zero`)
    return 0
  }
}

function authorization(read: Reader, value: unknown): PerformanceMission['autorizacao'] {
  const data = read.object(value, 'autorizacao', ['responsavel', 'inicio', 'fim'])
  return {
    responsavel: read.text(data.responsavel, 'autorizacao.responsavel'),
    inicio: read.text(data.inicio, 'autorizacao.inicio'),
    fim: read.text(data.fim, 'autorizacao.fim'),
  }
}

function version(read: Reader, value: unknown, path: string): PerformanceVersion {
  const data = read.object(value, path, ['descricao', 'pasta', 'comando', 'ambiente'])
  const ambiente = read.map(data.ambiente, path + '.ambiente')
  return {
    descricao: read.text(data.descricao, path + '.descricao'),
    pasta: read.text(data.pasta, path + '.pasta'),
    comando: read.list(data.comando, path + '.comando'),
    ...(ambiente ? { ambiente } : {}),
  }
}

function versions(read: Reader, value: unknown, path = 'versoes'): PerformanceMission['versoes'] {
  if (!isData(value) || !Object.keys(value).length) {
    read.problems.push(`${path} precisa declarar ao menos uma versão`)
    return {}
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, version(read, item, `${path}.${name}`)]),
  )
}

function database(read: Reader, value: unknown): PerformanceMission['banco'] | undefined {
  if (value === undefined) return undefined
  const data = read.object(value, 'banco', ['tipo', 'conteiner', 'base', 'usuario'])
  if (data.tipo !== 'postgresql') read.problems.push('banco.tipo precisa ser "postgresql"')
  const name = (item: unknown, path: string) => {
    const text = read.text(item, path)
    if (text.startsWith('-')) read.problems.push(`${path} não pode começar com "-"`)
    return text
  }
  return {
    tipo: 'postgresql',
    conteiner: name(data.conteiner, 'banco.conteiner'),
    base: name(data.base, 'banco.base'),
    usuario: name(data.usuario, 'banco.usuario'),
  }
}

function limits(read: Reader, value: unknown): PerformanceMission['limites'] {
  const data = read.object(value, 'limites', [
    'requisicoes_por_segundo',
    'minutos',
    'erro_maximo_percentual',
  ])
  return {
    requisicoes_por_segundo: read.positive(
      data.requisicoes_por_segundo,
      'limites.requisicoes_por_segundo',
    ),
    minutos: read.positive(data.minutos, 'limites.minutos'),
    erro_maximo_percentual: read.positive(
      data.erro_maximo_percentual,
      'limites.erro_maximo_percentual',
    ),
  }
}

function apiAddress(read: Reader, value: unknown): PerformanceMission['api'] {
  const data = read.object(value, 'api', ['endereco', 'saude', 'saude_status'])
  const status = healthStatus(read, data.saude_status)
  return {
    endereco: read.text(data.endereco, 'api.endereco'),
    saude: read.text(data.saude, 'api.saude'),
    ...(status === undefined ? {} : { saude_status: status }),
  }
}

/** A server error never means healthy. */
function healthStatus(read: Reader, value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (Number.isInteger(value) && Number(value) >= 200 && Number(value) < 500) return Number(value)
  read.problems.push('api.saude_status precisa ser um status HTTP de 200 a 499')
  return undefined
}

/** An origin only: the paths come from the screen script. */
function screenOrigin(read: Reader, value: unknown, path: string): string {
  const text = read.text(value, path)
  const url = URL.canParse(text) ? new URL(text) : undefined
  const origin = url && /^https?:$/.test(url.protocol) && url.href === url.origin + '/'
  if (text && !origin)
    read.problems.push(`${path} precisa ser só a origem, como http://127.0.0.1:5173`)
  return text
}

function screenEnvironment(read: Reader, value: unknown, path: string): AmbienteDeTela {
  const data = read.object(value, path, ['endereco', 'autorizado_por', 'permitir'])
  const by = read.optionalText(data.autorizado_por, path + '.autorizado_por')
  const allowed =
    data.permitir === undefined ? undefined : read.list(data.permitir, path + '.permitir', 0)
  if (
    allowed?.some(
      (entry) =>
        !/^(POST|PUT|PATCH|DELETE) (\/(?!\/)|https?:\/\/[^\s/?#@]+\/)[^\s?#]*$/.test(entry),
    )
  )
    read.problems.push(`${path}.permitir aceita método e caminho, como "POST /api/auth/login"`)
  return {
    endereco: screenOrigin(read, data.endereco, path + '.endereco'),
    ...(by ? { autorizado_por: by } : {}),
    ...(allowed ? { permitir: allowed } : {}),
  }
}

function screens(read: Reader, value: unknown): PerformanceMission['telas'] | undefined {
  if (value === undefined) return undefined
  if (!isData(value)) {
    read.problems.push('telas precisa ser um objeto de ambientes por nome')
    return undefined
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      name,
      screenEnvironment(read, item, 'telas.' + name),
    ]),
  )
}

function optionalLists(read: Reader, data: Data): Partial<PerformanceMission> {
  const secrets =
    data.segredos_k6 === undefined ? undefined : read.list(data.segredos_k6, 'segredos_k6', 0)
  if (secrets?.some((name) => !ENV_NAME.test(name)))
    read.problems.push('segredos_k6 aceita somente nomes de variáveis de ambiente')
  const restore = data.restaurar === undefined ? undefined : read.list(data.restaurar, 'restaurar')
  return {
    ...(secrets ? { segredos_k6: secrets } : {}),
    ...(restore ? { restaurar: restore } : {}),
  }
}

function optionalFields(read: Reader, data: Data): Partial<PerformanceMission> {
  const openapi = read.optionalText(data.openapi, 'openapi')
  const automacao = read.optionalText(data.automacao, 'automacao')
  const ambiente = read.map(data.ambiente_k6, 'ambiente_k6')
  const banco = database(read, data.banco)
  const telas = screens(read, data.telas)
  const confirmed = data.pasta_k6_dentro_do_produto
  if (confirmed !== undefined && typeof confirmed !== 'boolean')
    read.problems.push('pasta_k6_dentro_do_produto precisa ser true ou false')
  return {
    ...(openapi ? { openapi } : {}),
    ...(automacao ? { automacao } : {}),
    ...(ambiente ? { ambiente_k6: ambiente } : {}),
    ...(banco ? { banco } : {}),
    ...(telas ? { telas } : {}),
    ...(confirmed === true ? { pasta_k6_dentro_do_produto: true } : {}),
    ...(data.frontend === undefined ? {} : { frontend: frontend(read, data.frontend) }),
    ...optionalLists(read, data),
  }
}

const FIELDS = [
  'produto',
  'autorizacao',
  'pasta_k6',
  'pasta_k6_dentro_do_produto',
  'fontes',
  'openapi',
  'automacao',
  'api',
  'ambiente_k6',
  'segredos_k6',
  'banco',
  'versoes',
  'restaurar',
  'limites',
  'telas',
  'frontend',
]

function frontend(read: Reader, value: unknown): BlocoDeFrontend {
  const data = read.object(value, 'frontend', ['ambiente', 'versoes'])
  return {
    ambiente: read.text(data.ambiente, 'frontend.ambiente'),
    versoes: versions(read, data.versoes, 'frontend.versoes'),
  }
}

/** Only what the screen commands need; the API blocks are read when present. */
export function parseScreenMission(value: unknown): {
  mission?: MissaoDeTela
  problems: string[]
} {
  if (!isData(value)) return { problems: ['a missão precisa ser um objeto JSON'] }
  const read = new Reader()
  read.object(value, 'missao', FIELDS)
  const { restaurar, segredos_k6 } = optionalLists(read, value)
  const banco = database(read, value.banco)
  const telas = screens(read, value.telas)
  const mission: MissaoDeTela = {
    produto: read.text(value.produto, 'produto'),
    autorizacao: authorization(read, value.autorizacao),
    fontes: read.list(value.fontes, 'fontes'),
    frontend: frontend(read, value.frontend),
    versoes: value.versoes === undefined ? {} : versions(read, value.versoes, 'versoes'),
    ...(value.api === undefined ? {} : { api: apiAddress(read, value.api) }),
    ...(telas ? { telas } : {}),
    ...(banco ? { banco } : {}),
    ...(restaurar ? { restaurar } : {}),
    ...(segredos_k6 ? { segredos_k6 } : {}),
  }
  return read.problems.length ? { problems: read.problems } : { mission, problems: [] }
}

/** Strict parse of untrusted data. `mission` is only present when there are no problems. */
export function parsePerformanceMission(value: unknown): {
  mission?: PerformanceMission
  problems: string[]
} {
  if (!isData(value)) return { problems: ['a missão precisa ser um objeto JSON'] }
  const read = new Reader()
  read.object(value, 'missao', FIELDS)
  const mission: PerformanceMission = {
    produto: read.text(value.produto, 'produto'),
    autorizacao: authorization(read, value.autorizacao),
    pasta_k6: read.text(value.pasta_k6, 'pasta_k6', PASTA_K6),
    fontes: read.list(value.fontes, 'fontes'),
    api: apiAddress(read, value.api),
    versoes: versions(read, value.versoes),
    limites: limits(read, value.limites),
    ...optionalFields(read, value),
  }
  return read.problems.length ? { problems: read.problems } : { mission, problems: [] }
}
