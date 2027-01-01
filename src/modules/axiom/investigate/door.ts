/** The only way from the room to AXIOM: a local address with a secret that lasts one investigation. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { join } from 'node:path'

const client = (port: number, secret: string) => `import { request } from 'node:http'
const call = request(
  { host: '127.0.0.1', port: ${port}, method: 'POST', headers: { authorization: '${secret}' } },
  (answer) => answer.pipe(process.stdout),
)
call.on('error', (error) => {
  console.log('A AXIOM não respondeu: ' + error.message)
  process.exitCode = 1
})
call.end(JSON.stringify(process.argv.slice(2)))
`

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = []
  // type rationale: a request without encoding only gives buffers.
  for await (const chunk of request) chunks.push(Buffer.from(chunk as Buffer))
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  return Array.isArray(value) ? value.map(String) : []
}

function same(one: string, two: string) {
  const [left, right] = [Buffer.from(one), Buffer.from(two)]
  return left.length === right.length && timingSafeEqual(left, right)
}

/** Open the address and write `axiom.mjs`, the command that the investigator uses. */
export async function openDoor(
  folder: string,
  command: (name: string, args: readonly string[]) => Promise<string>,
) {
  const secret = randomBytes(24).toString('hex')
  const server = createServer((request, response) => {
    const answer = async () => {
      if (!same(request.headers.authorization ?? '', secret)) return response.writeHead(403).end()
      const [name = '', ...args] = await body(request)
      return response.end((await command(name, args)) + '\n')
    }
    answer().catch(() => response.writeHead(400).end())
  })
  // A build may take long, and the answer only comes at its end.
  server.requestTimeout = 0
  server.timeout = 0
  await new Promise<void>((done, fail) => {
    server.on('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  writeFileSync(join(folder, 'axiom.mjs'), client(port, secret))
  return {
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}
