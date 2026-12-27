import type { SprintsRoute } from './sprints-routes.js'

export interface Secrets {
  clientId: string
  clientSecret: string
  refreshToken: string
}
export interface Vault {
  read(): Promise<Secrets | undefined>
  save(data: Secrets): Promise<void>
  clear(): Promise<void>
}
export interface Credentials {
  clientId: string
  clientSecret: string
  /** Grant code of the Self Client. It works once and is never stored. */
  code: string
}
/**
 * Safe to show and to serialize. `unverified` keeps a stored link that could not be checked now,
 * and `error` is a stored link that Zoho or the vault refused.
 */
export interface ConnectionStatus {
  state: 'off' | 'connected' | 'unverified' | 'error'
  /** When the last check ended, whatever its result. */
  checkedAt?: string
  message?: string
}
export interface ZohoLink {
  status(): ConnectionStatus
  /** Replaces the link only after Zoho accepts the new one. A failure keeps the previous link. */
  connect(values: Credentials): Promise<void>
  /** Renews the access and checks it. Rejects with a message that can be shown. */
  test(): Promise<void>
  /** Reads the vault and checks the link when there is one. Never rejects. */
  sync(): Promise<void>
  /**
   * Reads one of the known addresses, renewing the access when needed. Rejects with a message that
   * can be shown. The answer is external data: it must be validated and never shown as it came.
   */
  read(route: SprintsRoute): Promise<unknown>
  /** Interrupts what is running and forgets the link here. Nothing is revoked at Zoho. */
  disconnect(): Promise<void>
}
