/**
 * qa-calc.mjs: the one helper a proof may run with node. It is written by the tool, fixed and
 * reviewed here; findings never carry executable code. It has no network, no file writes and no
 * processes: it reads only its arguments, stdin and, for a key, one data file in the current folder.
 */
import type { FindingsFile } from '../../../contracts/security.js'

export const CALC_NAME = 'qa-calc.mjs'

/** True when any preparation or step command runs the helper. */
export function usesCalc(file: FindingsFile): boolean {
  const commands = [
    ...file.preparacao.variaveis.map((item) => item.bash),
    ...file.achados.flatMap((item) => item.poc.passos.map((step) => step.comando ?? '')),
  ]
  return commands.some((command) => command.includes(CALC_NAME))
}

export const CALC_SCRIPT = String.raw`import { createHash, createHmac, createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const op = args.shift() ?? ''
const options = {}
const positional = []
while (args.length) {
  const word = args.shift()
  if (word === '--com-quebra-final') options['com-quebra-final'] = '1'
  else if (word.startsWith('--')) options[word.slice(2)] = args.shift() ?? ''
  else positional.push(word)
}

function fail(message) {
  process.stderr.write('qa-calc: ' + message + '\n')
  process.exit(2)
}

function stdin() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function message() {
  return options.msg ?? stdin().replace(/\r?\n$/, '')
}

function dataFile(name) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name)) fail('arquivo de dados deve ser um nome simples')
  try {
    return readFileSync(name, 'utf8').replace(/\r?\n$/, '')
  } catch {
    return fail('arquivo não encontrado: ' + name + ' (declare-o em arquivos)')
  }
}

function rawKey() {
  if (options.chave !== undefined) return options.chave
  if (options['chave-arquivo'] !== undefined) return dataFile(options['chave-arquivo'])
  return fail('informe --chave ou --chave-arquivo')
}

// $(...) removes the final newline of a PEM; --com-quebra-final puts it back, byte for byte.
function key() {
  return rawKey() + (options['com-quebra-final'] ? '\n' : '')
}

const b64u = (buffer) => Buffer.from(buffer).toString('base64url')
const hmac = (secret, text) => createHmac('sha256', secret).update(text).digest()

function walk(value, path) {
  let current = value
  for (const step of path.split('.').filter(Boolean)) {
    if (current === null || typeof current !== 'object') return undefined
    current = current[step]
  }
  return current
}

function jsonGet() {
  let data
  try {
    data = JSON.parse(stdin())
  } catch {
    return fail('a entrada não é JSON')
  }
  const found = walk(data, positional[0] ?? '')
  if (found === undefined) return fail('caminho não encontrado: ' + (positional[0] ?? ''))
  return typeof found === 'string' ? found : JSON.stringify(found)
}

function jwt() {
  const head = b64u(options.cabecalho ?? '{"alg":"HS256","typ":"JWT"}')
  const body = b64u(options.payload ?? fail('informe --payload'))
  const signed = head + '.' + body
  return signed + '.' + b64u(hmac(key(), signed))
}

function httpDate() {
  const time = Date.parse(message())
  return Number.isNaN(time) ? fail('data HTTP inválida') : String(Math.floor(time / 1000))
}

function jwkToPem() {
  let jwk
  try {
    jwk = JSON.parse(message())
  } catch {
    return fail('a entrada não é uma chave JWK em JSON')
  }
  if (jwk === null || typeof jwk !== 'object' || jwk.kty !== 'RSA' || jwk.d !== undefined)
    fail('use a chave PÚBLICA RSA (kty RSA, sem d)')
  try {
    return createPublicKey({ key: jwk, format: 'jwk' }).export({ type: 'spki', format: 'pem' })
  } catch {
    return fail('JWK RSA inválida (faltam n e e, ou os valores não são base64url)')
  }
}

const operations = {
  sha256: () => createHash('sha256').update(message()).digest('hex'),
  sha1: () => createHash('sha1').update(message()).digest('hex'),
  md5: () => createHash('md5').update(message()).digest('hex'),
  'hmac-sha256': () =>
    options.saida === 'base64url'
      ? b64u(hmac(key(), message()))
      : hmac(key(), message()).toString('hex'),
  'base64-encode': () => Buffer.from(message()).toString('base64'),
  'base64-decode': () => Buffer.from(message(), 'base64').toString('utf8'),
  'base64url-encode': () => b64u(message()),
  'base64url-decode': () => Buffer.from(message(), 'base64url').toString('utf8'),
  'jwt-hs256': jwt,
  'jwk-to-pem': jwkToPem,
  'epoch-from-http-date': httpDate,
  'now-epoch': () => String(Math.floor(Date.now() / 1000)),
  'json-get': jsonGet,
  'url-encode': () => encodeURIComponent(message()),
}

const run = operations[op]
if (!run) fail('operação desconhecida: ' + op + ' (use ' + Object.keys(operations).join(', ') + ')')
const result = String(run())
process.stdout.write(result.endsWith('\n') ? result : result + '\n')
`

/** The operations a step may use, for the skill and error messages. */
export const CALC_OPERATIONS = [
  'sha256',
  'sha1',
  'md5',
  'hmac-sha256',
  'base64-encode',
  'base64-decode',
  'base64url-encode',
  'base64url-decode',
  'jwt-hs256',
  'jwk-to-pem',
  'epoch-from-http-date',
  'now-epoch',
  'json-get',
  'url-encode',
] as const
