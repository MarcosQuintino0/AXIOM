import type { AmbienteDeTela, PerformanceMission } from '../../../contracts/performance.js'
import { isLoopback } from '../shared/mission.js'

/** Limits of an environment that is not on this machine: few visits, far apart. */
export const REMOTE_MAX_VISITS = 5
export const REMOTE_GAP_MS = 2000

export interface ScreenEnvironment {
  nome: string
  /** Origin of the frontend. */
  origem: string
  local: boolean
  permitir: string[]
}

const PRODUCTION = new Set(['prod', 'producao', 'production', 'prd', 'live'])

/** True when a separate part of the name or host says production. */
export function looksLikeProduction(text: string): boolean {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((part) => PRODUCTION.has(part))
}

function remoteProblems(name: string, url: URL, declared: AmbienteDeTela): string[] {
  const problems: string[] = []
  if (url.protocol !== 'https:') problems.push('ambiente que não é local precisa usar https')
  if (!declared.autorizado_por)
    problems.push(`telas.${name}.autorizado_por é obrigatório fora desta máquina`)
  if (looksLikeProduction(name) || looksLikeProduction(url.hostname))
    problems.push('o nome ou o endereço indica produção: a tela não é aberta em produção')
  return problems
}

/** Only a local screen has a version to start. */
function versionProblems(local: boolean, versao: string | undefined): string[] {
  if (local && !versao) return ['ambiente local exige --versao (a versão que será ligada)']
  if (!local && versao) return ['--versao só vale para ambiente local: fora daqui nada é ligado']
  return []
}

/** Find the environment in the mission and apply the rules of where it is. */
export function screenEnvironment(
  mission: Pick<PerformanceMission, 'telas'>,
  name: string,
  versao: string | undefined,
): ScreenEnvironment {
  const declared = Object.hasOwn(mission.telas ?? {}, name) ? mission.telas?.[name] : undefined
  if (!declared)
    throw new Error(
      `Ambiente "${name}" não está em "telas" na missão. Declarados: ${Object.keys(mission.telas ?? {}).join(', ') || 'nenhum'}.`,
    )
  const url = new URL(declared.endereco)
  const local = isLoopback(url.hostname)
  const problems = [
    ...(local ? [] : remoteProblems(name, url, declared)),
    ...versionProblems(local, versao),
  ]
  if (problems.length) throw new Error('Tela recusada:\n- ' + problems.join('\n- '))
  return { nome: name, origem: url.origin, local, permitir: declared.permitir ?? [] }
}
