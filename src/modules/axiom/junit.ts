import { redact } from '../../context/safety.js'

/** Result of one automated test, read from a JUnit report. */
export interface TestResult {
  /** Source archive, when read from a GitHub run. Does not identify a job. */
  artifact?: number
  name: string
  file: string
  status: 'passed' | 'failed' | 'skipped'
  seconds: number
  /** First line of the failure, as the test author wrote it. */
  message: string
  expected: string
  received: string
  /** Bounded failure text, with the code excerpt. */
  detail: string
}

const maxTests = 10_000
const maxDetail = 6000
const entities: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }

function decode(value: string) {
  return value.replaceAll(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{1,5}));/gi,
    (all, dec, hex, name) => {
      if (typeof name === 'string') return entities[name] ?? all
      const point = typeof dec === 'string' ? Number(dec) : Number.parseInt(String(hex), 16)
      return point <= 0x10ffff ? String.fromCodePoint(point) : all
    },
  )
}
const attribute = (tag: string, name: string) =>
  decode(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '')

const content = (body: string) =>
  [...body.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+)/g)]
    .map((part) => part[1] ?? decode(part[2] ?? ''))
    .join('')

const value = (detail: string, name: string) =>
  (new RegExp(`^\\s*${name}[^:\\n]{0,40}:[ \\t]*(\\S.*)$`, 'm').exec(detail)?.[1] ?? '')
    .trim()
    .slice(0, 300)

/** Terminal colours that some reporters leave in the text. */
export const colours = new RegExp(String.fromCodePoint(27) + String.raw`\[[\d;]*m`, 'g')

type Restore = (body: string) => string

function failure(body: string, restore: Restore) {
  const found =
    /<(?:failure|error)\b((?:"[^"]*"|[^>"])*?)(?:\/>|>([\s\S]*?)<\/(?:failure|error)>)/.exec(body)
  if (!found) return
  const detail = redact(content(restore(found[2] ?? '')).replaceAll(colours, ''))
    .trim()
    .slice(0, maxDetail)
  const message = redact(attribute(found[1] ?? '', 'message').replaceAll(colours, ''))
  return {
    message: message.split('\n')[0]?.slice(0, 500) ?? '',
    expected: value(detail, 'Expected'),
    received: value(detail, 'Received'),
    detail,
  }
}

/** Tags are searched while CDATA is still out of the way, so printed text never counts. */
function result(tag: string, body: string, restore: Restore): TestResult {
  const problem = failure(body, restore)
  const seconds = Number(attribute(tag, 'time'))
  return {
    name: redact(attribute(tag, 'name')).slice(0, 500),
    file: attribute(tag, 'classname').slice(0, 300),
    status: problem ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed',
    seconds: Number.isFinite(seconds) ? seconds : 0,
    ...(problem ?? { message: '', expected: '', received: '', detail: '' }),
  }
}

/** Tests of one JUnit report. Text inside CDATA never counts as a tag. */
export function readReport(xml: string): TestResult[] {
  if (!/<testsuites?\b/.test(xml)) throw new Error('Relatório de testes não reconhecido.')
  const kept: string[] = []
  const safe = xml
    .replaceAll('\uE000', '')
    .replaceAll(/<!\[CDATA\[[\s\S]*?\]\]>/g, (part) => `\uE000${kept.push(part) - 1}\uE000`)
  const restore: Restore = (body) =>
    body.replaceAll(/\uE000(\d+)\uE000/g, (_, index) => kept[Number(index)] ?? '')
  const cases = [
    ...safe.matchAll(/<testcase\b((?:"[^"]*"|[^>"])*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g),
  ]
  // Cutting the list could hide a failure at the end.
  if (cases.length > maxTests) throw new Error(`O relatório passa de ${maxTests} testes.`)
  return cases.map((found) => result(found[1] ?? '', found[2] ?? '', restore))
}
