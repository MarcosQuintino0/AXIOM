import type { PerformanceVersion } from '../../../../contracts/performance.js'
import { isLoopback } from '../../shared/mission.js'

/**
 * Addresses inside a text: `scheme://authority`, including compound schemes such as
 * `jdbc:postgresql://`, and the Oracle form `jdbc:oracle:thin:@host`.
 */
const ADDRESS = /(?:[a-z][a-z0-9+.-]*:)+(?:\/\/|thin:@(?:\/\/)?)([^/\s"'?#;]*)/gi

/** Host of one `user:password@host:port` piece; empty when the address names no host. */
function hostOf(piece: string): string {
  const address = piece.slice(piece.lastIndexOf('@') + 1)
  if (address.startsWith('[')) return address.slice(0, address.indexOf(']') + 1)
  return address.split(':')[0]!
}

/** Hosts of every address in the text that are not this machine. */
export function remoteHosts(text: string): string[] {
  return [...text.matchAll(ADDRESS)].flatMap(([, authority = '']) =>
    authority
      .split(',')
      .map(hostOf)
      .filter((host) => host !== '' && !isLoopback(host) && host !== '0.0.0.0'),
  )
}

/**
 * A version started for a screen may not be configured to reach a database or service elsewhere.
 * Only declared values are read, and only the host is shown: the address may carry a password.
 */
export function assertLocalVersion(label: string, version: PerformanceVersion): void {
  const texts = [...Object.values(version.ambiente ?? {}), ...version.comando]
  const hosts = [...new Set(texts.flatMap(remoteHosts))]
  if (hosts.length)
    throw new Error(
      `${label}: aponta para endereço fora desta máquina (${hosts.join(', ')}). Use só banco e serviços locais.`,
    )
}
