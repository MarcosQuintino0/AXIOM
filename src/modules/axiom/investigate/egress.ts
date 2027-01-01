/** Refuses what the product tries to send to the internet, and says what was refused. */
import { createServer, type Server } from 'node:http'

export interface Egress {
  address: string
  /** Variables that most platforms follow to find a proxy. */
  env: Record<string, string>
  /** Addresses that the product tried to reach. */
  refused: () => string[]
  close: () => Promise<void>
}

const local = 'localhost,127.0.0.1,::1'

const variables = (port: number) => {
  const proxy = `http://127.0.0.1:${port}`
  const java = ['http', 'https'].flatMap((kind) => [
    `-D${kind}.proxyHost=127.0.0.1`,
    `-D${kind}.proxyPort=${port}`,
  ])
  return {
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
    ALL_PROXY: proxy,
    http_proxy: proxy,
    https_proxy: proxy,
    NO_PROXY: local,
    no_proxy: local,
    NODE_USE_ENV_PROXY: '1',
    JAVA_TOOL_OPTIONS: [...java, '-Dhttp.nonProxyHosts=localhost|127.*|[::1]'].join(' '),
  }
}

const listen = (server: Server) =>
  new Promise<number>((done, fail) => {
    server.on('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      done(typeof address === 'object' && address ? address.port : 0)
    })
  })

/** Open the proxy that refuses everything. */
export async function closeEgress(): Promise<Egress> {
  const seen = new Set<string>()
  const server = createServer((request, response) => {
    seen.add(request.headers.host ?? 'desconhecido')
    response.writeHead(403).end('AXIOM: internet desligada')
  })
  server.on('connect', (request, socket) => {
    seen.add(request.url ?? 'desconhecido')
    // Whoever asked may hang up before the answer, and nobody else would handle it.
    socket.on('error', () => undefined)
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  })
  const port = await listen(server)
  return {
    address: `http://127.0.0.1:${port}`,
    // On Windows two names that differ only by case are the same variable.
    env:
      process.platform === 'win32'
        ? Object.fromEntries(
            Object.entries(variables(port)).filter(([name]) => name === name.toUpperCase()),
          )
        : variables(port),
    refused: () => [...seen],
    close: () =>
      new Promise((done) => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}
