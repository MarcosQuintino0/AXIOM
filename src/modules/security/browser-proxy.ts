import { createServer, request as httpRequest, type Server } from 'node:http'
import { connect } from 'node:net'

import type { SecurityMission } from '../../contracts/security.js'
import { assertInScope } from './scope.js'

export interface FilterProxy {
  port: number
  /** Addresses the browser tried to reach outside the mission, in order. */
  blocked: string[]
  /** Host names of the mission, for the resolver rules of the browser. */
  hosts: string[]
  close: () => Promise<void>
}

function defaultPort(url: URL): string {
  return url.port || (url.protocol === 'https:' ? '443' : '80')
}

function bare(host: string): string {
  return host.replace(/^\[|\]$/g, '').toLowerCase()
}

/** host:port pairs of the mission, the only places a tunnel may reach. */
function allowedPairs(mission: SecurityMission): Set<string> {
  return new Set(
    mission.urls.map((entry) => {
      const url = new URL(entry)
      return bare(url.hostname) + ':' + defaultPort(url)
    }),
  )
}

function isAllowedUrl(target: string, mission: SecurityMission): boolean {
  try {
    assertInScope(target, mission)
    return true
  } catch {
    return false
  }
}

function forward(server: Server, mission: SecurityMission, blocked: string[]): void {
  server.on('request', (incoming, outgoing) => {
    const target = incoming.url ?? ''
    let url: URL
    try {
      url = new URL(target)
    } catch {
      blocked.push(
        `tentou acessar ${target || '(vazio)'}: bloqueado (pedido sem endereço absoluto)`,
      )
      outgoing.writeHead(400).end()
      return
    }
    if (url.protocol !== 'http:' || !isAllowedUrl(target, mission)) {
      blocked.push(`tentou acessar ${target}: bloqueado (fora do escopo da missão)`)
      outgoing.writeHead(403).end('bloqueado pela guarda de escopo')
      return
    }
    const upstream = httpRequest(
      {
        hostname: bare(url.hostname),
        port: defaultPort(url),
        path: url.pathname + url.search,
        method: incoming.method,
        headers: incoming.headers,
      },
      (reply) => {
        outgoing.writeHead(reply.statusCode ?? 502, reply.headers)
        reply.pipe(outgoing)
      },
    )
    upstream.on('error', () => outgoing.writeHead(502).end())
    incoming.pipe(upstream)
  })
}

function tunnel(server: Server, mission: SecurityMission, blocked: string[]): void {
  const pairs = allowedPairs(mission)
  server.on('connect', (incoming, socket, head) => {
    const authority = incoming.url ?? ''
    const index = authority.lastIndexOf(':')
    const host = bare(authority.slice(0, index))
    const port = authority.slice(index + 1)
    if (index < 0 || !pairs.has(host + ':' + port)) {
      blocked.push(`tentou acessar ${authority}: bloqueado (túnel fora do escopo da missão)`)
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    const upstream = connect(Number(port), host, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })
}

/**
 * A small HTTP proxy on 127.0.0.1 that every byte of the browser must go through. Plain HTTP
 * is checked against the mission scope and its exclusions; CONNECT tunnels (https, wss) may only
 * reach host:port pairs of the mission. Everything else is refused and recorded.
 */
export async function startFilterProxy(mission: SecurityMission): Promise<FilterProxy> {
  const blocked: string[] = []
  const server = createServer()
  forward(server, mission, blocked)
  tunnel(server, mission, blocked)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const hosts = [...new Set(mission.urls.map((entry) => bare(new URL(entry).hostname)))]
  return {
    port: portOf(server),
    blocked,
    hosts,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function portOf(server: Server): number {
  const address = server.address()
  return typeof address === 'object' && address ? address.port : 0
}
