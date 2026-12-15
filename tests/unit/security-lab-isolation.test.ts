import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

/**
 * Guards the isolation promised by docs/seguranca/laboratorio.md. The lab is intentionally
 * vulnerable, so it must stay reachable only from the operator's machine and only the gateway
 * may join a network with egress.
 */
const composeFile = new URL('../../labs/seguranca/aurora/docker-compose.yml', import.meta.url)
const GATEWAY = 'gateway'

interface Service {
  name: string
  lines: string[]
}

function indentation(line: string) {
  return line.length - line.trimStart().length
}

function topLevelBlock(lines: string[], key: string) {
  const start = lines.indexOf(key + ':')
  assert.ok(start >= 0, 'Missing top-level key ' + key)
  const end = lines.findIndex((line, index) => index > start && /^\S/.test(line))
  return lines.slice(start + 1, end < 0 ? undefined : end)
}

function services(lines: string[]) {
  const found: Service[] = []
  for (const line of topLevelBlock(lines, 'services')) {
    const header = /^ {2}([a-z][\w-]*):\s*$/.exec(line)
    if (header?.[1]) found.push({ name: header[1], lines: [] })
    else found.at(-1)?.lines.push(line)
  }
  return found
}

/** Reads a list written inline (`key: [a, b]`), as `- item` lines or as nested mapping keys. */
function listValue(service: Service, key: string) {
  const start = service.lines.findIndex((line) => line.trim().startsWith(key + ':'))
  if (start < 0) return []
  const first = service.lines[start] ?? ''
  const inline = /\[(.*)\]/.exec(first)
  if (inline?.[1] !== undefined)
    return inline[1].split(',').map((item) => item.trim().replace(/^["']|["']$/g, ''))
  const values: string[] = []
  for (const line of service.lines.slice(start + 1)) {
    if (!line.trim()) continue
    if (indentation(line) <= indentation(first)) break
    if (indentation(line) !== indentation(first) + 2) continue
    const item = /^\s*-\s*["']?([^"']+)["']?\s*$/.exec(line) ?? /^\s*([\w-]+):/.exec(line)
    if (item?.[1]) values.push(item[1])
  }
  return values
}

function readCompose() {
  const lines = readFileSync(composeFile, 'utf8').split(/\r?\n/)
  return { lines, services: services(lines) }
}

test('security lab publishes ports only on the loopback interface', () => {
  const { services: all } = readCompose()
  const published = all.flatMap((service) => listValue(service, 'ports'))
  assert.deepEqual(published, ['127.0.0.1:8088:8080', '127.0.0.1:8025:8081', '127.0.0.1:8089:8082'])
  for (const service of all.filter((item) => item.name !== GATEWAY))
    assert.deepEqual(listValue(service, 'ports'), [], service.name + ' must not publish ports')
})

test('security lab keeps every service except the gateway off the egress network', () => {
  const { services: all } = readCompose()
  assert.ok(all.length >= 9, 'Expected the full lab service list')
  for (const service of all) {
    const networks = listValue(service, 'networks')
    const isolated = service.lines.some((line) => line.trim() === 'network_mode: none')
    if (service.name === GATEWAY) assert.deepEqual(networks, ['edge', 'internal'])
    else if (!isolated) assert.deepEqual(networks, ['internal'], service.name)
  }
})

test('security lab marks the backend network as internal and avoids host privileges', () => {
  const { lines } = readCompose()
  const networks = topLevelBlock(lines, 'networks')
  const internal = networks.findIndex((line) => line === '  internal:')
  assert.ok(internal >= 0, 'Missing internal network')
  assert.equal(networks[internal + 1]?.trim(), 'internal: true')
  const text = lines.join('\n')
  assert.doesNotMatch(text, /network_mode:\s*["']?host/)
  assert.doesNotMatch(text, /privileged:\s*true/)
  assert.doesNotMatch(text, /0\.0\.0\.0:/)
})
