import type { Server } from 'node:http'

/** Only TCP listeners have a port. Reject a closed listener or a named pipe. */
export function port(server: Server): number {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a listening TCP server')
  return address.port
}
