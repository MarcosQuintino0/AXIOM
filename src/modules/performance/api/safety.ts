import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { dockerIsLocal, inspectContainer } from '../../../tools/performance/postgres.js'
import { dockerAvailable, imagePresent } from '../../../tools/security/docker.js'
import {
  isLoopback,
  type LoadedPerformanceMission,
  PerformanceMissionError,
} from '../shared/mission.js'
import { versionEnv } from '../shared/versions.js'

export const K6_IMAGE = process.env.QA_PERF_K6_IMAGE ?? 'grafana/k6:latest'
const READ_ONLY = 'Sem banco local identificável, só a leitura de código é possível.'

// Commas stay inside the address: PostgreSQL accepts several hosts separated by them.
// Java writes `jdbc:postgresql://`; Node, Python, Ruby and Go write `postgres://user:password@host`.
const ADDRESS = /(?:jdbc:|postgres(?:ql)?(?:\+\w+)?:\/\/)[^\s"';]+/gi

/** Parameters that change where the address leads; an encoded name could hide one of them. */
const REDIRECT =
  /[?&](?:(?:host|hostaddr|port|dbname|database|service|PGHOST|PGPORT|PGDBNAME|socketFactory)=|[^=&]*%)/i

/** Database addresses that a version would use, from its variables and arguments. */
export function databaseAddresses(env: NodeJS.ProcessEnv, command: readonly string[]): string[] {
  const texts = [...Object.values(env), ...command]
  const found = texts.flatMap((text) => {
    const addresses = text?.match(ADDRESS) ?? []
    // The address ends at a space or quote, but the driver may read on: check the whole text then.
    return addresses.length && REDIRECT.test(text!) ? [...addresses, text!] : addresses
  })
  return [...new Set(found)]
}

/** Each address must be local PostgreSQL, on a port the database container publishes. */
export function addressProblem(
  address: string,
  ports: readonly number[],
  base: string,
): string | undefined {
  if (/^[^/]*:\/\/[^/?#]*,/.test(address))
    return 'URL do banco com vários hosts não é aceita: declare só o banco local'
  if (REDIRECT.test(address))
    return 'URL do banco com parâmetro que troca o destino do banco não é aceita'
  const match =
    /^(?:jdbc:postgresql:\/\/|postgres(?:ql)?(?:\+\w+)?:\/\/(?:[^/?#]*@)?)(\[[^\]]*\]|[^:/?#@]+)(?::(\d+))?\/([^?#]*)/i.exec(
      address,
    )
  // The address may carry credentials, so only the host is ever shown.
  const [, host = '', port = '5432', database = ''] = match ?? []
  // A leftover "@" means a password with "/": the pieces are not what they seem, so show none.
  if (!match || database.includes('@'))
    return 'endereço do banco não reconhecido como PostgreSQL local'
  if (!isLoopback(host)) return 'o banco não é local: ' + host
  if (!ports.includes(Number(port)))
    return `a porta ${port} não é publicada pelo contêiner do banco`
  if (database !== base) return `a base da URL (${database}) difere de banco.base (${base})`
  return undefined
}

/** A version must declare its database, and every address it could use must be the local one. */
export function versionDatabaseProblems(
  loaded: LoadedPerformanceMission,
  name: string,
  ports: readonly number[],
  base: string,
): string[] {
  const version = loaded.mission.versoes[name]
  const command = version?.comando ?? []
  // Variables inherited from the process are checked, but do not count as a declaration.
  if (!databaseAddresses(version?.ambiente ?? {}, command).length)
    return [
      `versoes.${name}: nenhuma URL do banco declarada. Declare em versoes.${name}.ambiente a variável que o sistema usa, com o endereço completo (jdbc:postgresql://127.0.0.1:PORTA/BASE ou postgres://127.0.0.1:PORTA/BASE). ${READ_ONLY}`,
    ]
  return databaseAddresses(versionEnv(loaded, name), command).flatMap((address) => {
    const problem = addressProblem(address, ports, base)
    return problem ? [`versoes.${name}: ${problem}`] : []
  })
}

function databaseProblems(loaded: LoadedPerformanceMission, versions: readonly string[]) {
  const { banco } = loaded.mission
  if (!banco) return ['a missão não declara o banco. ' + READ_ONLY]
  if (!dockerIsLocal()) return ['o Docker em uso não é local. ' + READ_ONLY]
  const state = inspectContainer(banco.conteiner)
  if (!state?.running)
    return [`contêiner do banco não encontrado ou parado: ${banco.conteiner}. ${READ_ONLY}`]
  return versions.flatMap((name) => versionDatabaseProblems(loaded, name, state.ports, banco.base))
}

function toolProblems(loaded: LoadedPerformanceMission): string[] {
  const problems: string[] = []
  const folder = resolve(loaded.cwd, loaded.mission.pasta_k6)
  if (!existsSync(folder)) problems.push('pasta_k6 não existe: ' + folder)
  if (!dockerAvailable()) problems.push('o Docker não está respondendo')
  else if (!imagePresent(K6_IMAGE)) problems.push('imagem do k6 ausente: ' + K6_IMAGE)
  return problems
}

/** Everything that must hold before any load. A quick proof does not need `k6`. */
export function loadProblems(
  loaded: LoadedPerformanceMission,
  versions: readonly string[] = Object.keys(loaded.mission.versoes),
  k6 = true,
): string[] {
  const missing = (loaded.mission.segredos_k6 ?? []).filter((name) => !process.env[name])
  return [
    ...(k6 ? toolProblems(loaded) : []),
    ...databaseProblems(loaded, versions),
    ...missing.map((name) => 'variável secreta não definida: ' + name),
  ]
}

/** Stop before any load when a check fails. */
export function assertSafeToLoad(
  loaded: LoadedPerformanceMission,
  versions: readonly string[],
  k6 = true,
): void {
  const problems = loadProblems(loaded, versions, k6)
  if (problems.length) throw new PerformanceMissionError(problems)
}
