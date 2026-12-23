import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { dockerIsLocal, inspectContainer } from '../../tools/performance/postgres.js'
import { dockerAvailable, imagePresent } from '../../tools/security/docker.js'
import { isLoopback, type LoadedPerformanceMission, PerformanceMissionError } from './mission.js'

export const K6_IMAGE = process.env.QA_PERF_K6_IMAGE ?? 'grafana/k6:latest'
export const READ_ONLY = 'Sem banco local identificável, só a leitura de código é possível.'

/** Environment a version starts with. */
export function versionEnv(loaded: LoadedPerformanceMission, name: string): NodeJS.ProcessEnv {
  const version = loaded.mission.versoes[name]
  if (!version) throw new Error(`Versão não declarada na missão: ${name}`)
  return { ...process.env, ...version.ambiente }
}

// Commas stay inside the address: PostgreSQL accepts several hosts separated by them.
const JDBC = /jdbc:[^\s"';]+/g

/** JDBC addresses that a version would use, from its variables and arguments. */
export function jdbcAddresses(env: NodeJS.ProcessEnv, command: readonly string[]): string[] {
  const texts = [...Object.values(env), ...command]
  return [...new Set(texts.flatMap((text) => text?.match(JDBC) ?? []))]
}

/** Each address must be local PostgreSQL, on a port the database container publishes. */
export function jdbcProblem(
  address: string,
  ports: readonly number[],
  base: string,
): string | undefined {
  if (/^jdbc:postgresql:\/\/[^/?]*,/.test(address))
    return 'URL JDBC com vários hosts não é aceita: declare só o banco local'
  if (/[?&](host|port|service|PGHOST|PGPORT|PGDBNAME|socketFactory)=/i.test(address))
    return 'URL JDBC com parâmetro que troca o destino do banco não é aceita'
  const match = /^jdbc:postgresql:\/\/(\[[^\]]*\]|[^:/?]+)(?::(\d+))?\/([^?]*)/.exec(address)
  // The address may carry credentials, so only the host is ever shown.
  if (!match) return 'endereço JDBC não reconhecido como PostgreSQL local'
  const [, host = '', port = '5432', database] = match
  if (!isLoopback(host)) return 'o banco não é local: ' + host
  if (!ports.includes(Number(port)))
    return `a porta ${port} não é publicada pelo contêiner do banco`
  if (database !== base) return `a base do JDBC (${database}) difere de banco.base (${base})`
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
  if (!jdbcAddresses(version?.ambiente ?? {}, command).length)
    return [
      `versoes.${name}: nenhuma URL do banco declarada. Declare a URL do banco (ex.: SPRING_DATASOURCE_URL ou a variável que o sistema usa) em versoes.${name}.ambiente. ${READ_ONLY}`,
    ]
  return jdbcAddresses(versionEnv(loaded, name), command).flatMap((address) => {
    const problem = jdbcProblem(address, ports, base)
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

/** Everything that must hold before any load. */
export function loadProblems(
  loaded: LoadedPerformanceMission,
  versions: readonly string[] = Object.keys(loaded.mission.versoes),
): string[] {
  const missing = (loaded.mission.segredos_k6 ?? []).filter((name) => !process.env[name])
  return [
    ...toolProblems(loaded),
    ...databaseProblems(loaded, versions),
    ...missing.map((name) => 'variável secreta não definida: ' + name),
  ]
}

/** Stop before any load when a check fails. */
export function assertSafeToLoad(
  loaded: LoadedPerformanceMission,
  versions: readonly string[],
): void {
  const problems = loadProblems(loaded, versions)
  if (problems.length) throw new PerformanceMissionError(problems)
}
