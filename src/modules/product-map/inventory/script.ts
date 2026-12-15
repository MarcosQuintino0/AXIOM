import {
  countNewlines,
  discoverPartial,
  httpMethods,
  inventoryLabel,
  navigationPath,
} from './text.js'
import type { ApiOperation, Discovery, InventorySignal } from './types.js'

type Token = { value: string; line: number }

const scriptToken =
  /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|#![^\r\n]*|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|`(?:\\[\s\S]|[^`\\])*`|[\p{ID_Start}$_][\p{ID_Continue}$]*|\s+|./gu

function tokenize(content: string) {
  const tokens: Token[] = []
  let line = 1
  for (const match of content.matchAll(scriptToken)) {
    const value = match[0]
    if (!/^(?:\s|\/[/*]|#!)/.test(value)) tokens.push({ value, line })
    line += countNewlines(value)
  }
  return tokens
}

function literal(value: string | undefined) {
  if (!value || !/^["'`][\s\S]*["'`]$/.test(value)) return undefined
  const interior = value.slice(1, -1)
  if (value.startsWith('`') && interior.includes('$' + '{')) return undefined
  return interior.replace(/\\(['"`\\])/g, '$1')
}

function valueAt(tokens: readonly Token[], index: number) {
  return tokens[index]?.value ?? ''
}

function jsxAttributeValue(tokens: readonly Token[], index: number) {
  const delimiter = valueAt(tokens, index)
  const value =
    delimiter === '{' && valueAt(tokens, index + 2) === '}' ? valueAt(tokens, index + 1) : delimiter
  return literal(value) ?? ''
}

function jsxRoute(tokens: readonly Token[], braces: ReadonlyMap<number, number>, start: number) {
  if (!/^(?:Route|route)$/.test(valueAt(tokens, start + 1))) return undefined
  const end = Math.min(start + 120, tokens.length)
  for (let cursor = start + 2; cursor < end; cursor += 1) {
    const attribute = tokens[cursor]
    if (!attribute || ['<', '>'].includes(attribute.value)) return undefined
    if (attribute.value === '{') cursor = braces.get(cursor) ?? end
    if (attribute.value !== 'path' || valueAt(tokens, cursor + 1) !== '=') continue
    const path = navigationPath(jsxAttributeValue(tokens, cursor + 2), true)
    return path
      ? ({
          kind: 'route',
          path,
          line: attribute.line,
          syntax: 'jsx-route',
        } satisfies InventorySignal)
      : undefined
  }
  return undefined
}

function pathProperty(tokens: readonly Token[], index: number, token: Token) {
  if (token.value !== 'path' && literal(token.value) !== 'path') return undefined
  if (valueAt(tokens, index + 1) !== ':' || !['{', ','].includes(valueAt(tokens, index - 1)))
    return undefined
  const path = navigationPath(literal(valueAt(tokens, index + 2)) ?? '')
  if (!path || ![',', '}'].includes(valueAt(tokens, index + 3))) return undefined
  return {
    kind: 'route',
    path,
    line: token.line,
    syntax: 'path-property',
  } satisfies InventorySignal
}

/** Find explicit route candidates in JS, TS and JSX source without loading it. */
export function discoverFrontend(content: string): Discovery {
  const tokens = tokenize(content)
  const braces = closingIndices(tokens, '{', '}')
  const items = tokens.flatMap((token, index) => {
    const route =
      token.value === '<' ? jsxRoute(tokens, braces, index) : pathProperty(tokens, index, token)
    return route ? [route] : []
  })
  return discoverPartial(items, 'frontend-literal-patterns-only')
}

const routerNames = new Set(['app', 'router', 'server', 'fastify'])
const springMethods = new Map([
  ['GetMapping', 'GET'],
  ['PutMapping', 'PUT'],
  ['PostMapping', 'POST'],
  ['DeleteMapping', 'DELETE'],
  ['PatchMapping', 'PATCH'],
])
const pythonStrings =
  /"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|#[^\r\n]*|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'/g
const pythonRoute = /^\s*@(app|router|blueprint)\.([a-z]+)\s*\(\s*(["'])([^"']*)\3\s*[,)]/

function pythonLines(content: string) {
  return content
    .replaceAll(pythonStrings, (value) =>
      value.startsWith('"""') || value.startsWith("'''") ? value.replace(/[^\r\n]/g, ' ') : value,
    )
    .split(/\r\n|[\n\r]/)
}

function pythonOperations(content: string): ApiOperation[] {
  return pythonLines(content).flatMap<ApiOperation>((line, index) => {
    const match = line.match(pythonRoute)
    const method = match?.[2]
    const path = navigationPath(match?.[4] ?? '')
    if (!method || !path || !httpMethods.includes(method)) return []
    return [
      {
        kind: 'api-operation',
        method: method.toUpperCase(),
        path,
        line: index + 1,
        syntax: 'python-route',
      },
    ]
  })
}

function springOperation(tokens: readonly Token[], index: number, line: number): ApiOperation[] {
  const method = springMethods.get(valueAt(tokens, index + 1))
  if (!method || valueAt(tokens, index + 2) !== '(') return []
  const named = ['path', 'value'].includes(valueAt(tokens, index + 3))
  if (named && valueAt(tokens, index + 4) !== '=') return []
  const pathIndex = index + (named ? 5 : 3)
  const path = navigationPath(literal(valueAt(tokens, pathIndex)) ?? '')
  if (!path || ![',', ')'].includes(valueAt(tokens, pathIndex + 1))) return []
  return [{ kind: 'api-operation', method, path, line, syntax: 'spring-mapping' }]
}

function chainedOperations(
  tokens: readonly Token[],
  closings: ReadonlyMap<number, number>,
  routeClose: number | undefined,
  path: string,
) {
  const items: ApiOperation[] = []
  let next = routeClose === undefined ? tokens.length : routeClose + 1
  while (valueAt(tokens, next) === '.') {
    const member = tokens[next + 1]
    const close = closings.get(next + 2)
    if (!member || close === undefined || !httpMethods.includes(member.value)) break
    items.push({
      kind: 'api-operation',
      method: member.value.toUpperCase(),
      path,
      line: member.line,
      syntax: 'javascript-route',
    })
    next = close + 1
  }
  return items
}

function routerOperations(
  tokens: readonly Token[],
  closings: ReadonlyMap<number, number>,
  index: number,
  token: Token,
): ApiOperation[] {
  if (!routerNames.has(token.value) || valueAt(tokens, index - 1) === '.') return []
  if (valueAt(tokens, index + 1) !== '.' || valueAt(tokens, index + 3) !== '(') return []
  const method = valueAt(tokens, index + 2)
  const path = navigationPath(literal(valueAt(tokens, index + 4)) ?? '')
  const afterPath = valueAt(tokens, index + 5)
  if (!path) return []
  if (method === 'route' && afterPath === ')')
    return chainedOperations(tokens, closings, index + 5, path)
  if (!httpMethods.includes(method) || afterPath !== ',') return []
  return [
    {
      kind: 'api-operation',
      method: method.toUpperCase(),
      path,
      line: token.line,
      syntax: 'javascript-route',
    },
  ]
}

/** Record explicit server route registrations and annotations without resolving runtime mounting. */
export function discoverBackend(content: string, python: boolean): Discovery {
  if (python) return discoverPartial(pythonOperations(content), 'python-decorator-patterns-only')
  const tokens = tokenize(content)
  const closings = closingIndices(tokens, '(', ')')
  const items = tokens.flatMap((token, index) =>
    token.value === '@'
      ? springOperation(tokens, index, token.line)
      : routerOperations(tokens, closings, index, token),
  )
  return discoverPartial(items, 'javascript-router-and-spring-annotation-patterns-only')
}

type TestSignal = Extract<InventorySignal, { kind: 'test-signal' }>
type TestDeclaration = Extract<InventorySignal, { kind: 'test' }>

const testNames = new Set(['test', 'it', 'specify'])
const testModifiers = new Map<string, TestDeclaration['mode']>([
  ['skip', 'disabled'],
  ['fixme', 'disabled'],
  ['todo', 'disabled'],
  ['only', 'focused'],
  ['failing', 'declared'],
])
const matcherModifiers = new Set(['not', 'resolves', 'rejects'])
const assertMethods = new Set([
  'equal',
  'notEqual',
  'deepEqual',
  'strictEqual',
  'deepStrictEqual',
  'notDeepStrictEqual',
  'notStrictEqual',
  'ok',
  'match',
  'doesNotMatch',
  'throws',
  'rejects',
  'doesNotThrow',
  'doesNotReject',
])
const uiCalls = new Set([
  'page.goto',
  'page.click',
  'page.fill',
  'page.press',
  'page.locator',
  'page.getByRole',
  'page.getByText',
  'page.getByTestId',
  'cy.visit',
  'cy.get',
  'cy.contains',
  'screen.getByRole',
  'screen.getByText',
  'screen.findByRole',
])
const apiCalls = new Set([
  'request.get',
  'request.post',
  'request.put',
  'request.patch',
  'request.delete',
  'request.fetch',
  'request.head',
  'cy.request',
  'fetch',
])

function testDeclaration(
  tokens: readonly Token[],
  index: number,
  token: Token,
): TestDeclaration | undefined {
  if (!testNames.has(token.value)) return undefined
  const previous = valueAt(tokens, index - 1)
  const deno = previous === '.' && valueAt(tokens, index - 2) === 'Deno'
  if (previous === '.' && !deno) return undefined
  const method = valueAt(tokens, index + 1) === '.' ? valueAt(tokens, index + 2) : ''
  const mode = method ? testModifiers.get(method) : 'declared'
  const open = index + (method ? 3 : 1)
  if (!mode) return undefined
  const title = testTitle(tokens, open, mode)
  if (!title) return undefined
  const syntax = (deno ? 'Deno.' : '') + token.value + (method ? '.' + method : '')
  return { kind: 'test', title, mode, line: token.line, syntax }
}

function testTitle(tokens: readonly Token[], open: number, mode: TestDeclaration['mode']) {
  if (valueAt(tokens, open) !== '(') return undefined
  const afterTitle = valueAt(tokens, open + 2)
  if (afterTitle !== ',' && !(afterTitle === ')' && mode === 'disabled')) return undefined
  return inventoryLabel(literal(valueAt(tokens, open + 1)) ?? '')
}

function closingIndices(tokens: readonly Token[], open: string, close: string) {
  const openings: number[] = []
  const closings = new Map<number, number>()
  tokens.forEach((token, index) => {
    if (token.value === open) openings.push(index)
    if (token.value !== close) return
    const opening = openings.pop()
    if (opening !== undefined) closings.set(opening, index)
  })
  return closings
}

function expectMatcher(tokens: readonly Token[], close: number | undefined) {
  if (close === undefined) return undefined
  let next = close + 1
  const modifiers: string[] = []
  while (tokens[next]?.value === '.') {
    const member = tokens[next + 1]?.value
    if (!member) return undefined
    if (!matcherModifiers.has(member)) {
      if (tokens[next + 2]?.value !== '(' || !/^to[A-Z]\w*$/.test(member)) return undefined
      return ['expect', ...modifiers, member].join('.')
    }
    modifiers.push(member)
    next += 2
  }
  return undefined
}

function recognizedCall(
  tokens: readonly Token[],
  index: number,
  token: Token,
  close: number | undefined,
) {
  if (tokens[index - 1]?.value === '.') return undefined
  const next = tokens[index + 1]?.value
  if (next === '(') return token.value === 'expect' ? expectMatcher(tokens, close) : token.value
  if (next !== '.' || tokens[index + 3]?.value !== '(') return undefined
  return token.value + '.' + tokens[index + 2]?.value
}

function testSignalType(syntax: string): TestSignal['signal'] | undefined {
  if (
    syntax.startsWith('expect.') ||
    syntax === 'assert' ||
    (syntax.startsWith('assert.') && assertMethods.has(syntax.slice(7)))
  ) {
    return 'assertion'
  }
  if (uiCalls.has(syntax)) return 'ui-interaction'
  if (apiCalls.has(syntax)) return 'api-request'
  return undefined
}

function scriptTestItems(content: string): InventorySignal[] {
  const tokens = tokenize(content)
  const closings = closingIndices(tokens, '(', ')')
  return tokens.flatMap<InventorySignal>((token, index) => {
    const declaration = testDeclaration(tokens, index, token)
    if (declaration) return [declaration]
    const syntax = recognizedCall(tokens, index, token, closings.get(index + 1))
    const signal = syntax && testSignalType(syntax)
    return syntax && signal ? [{ kind: 'test-signal', line: token.line, signal, syntax }] : []
  })
}

function pythonTestItems(content: string): InventorySignal[] {
  return pythonLines(content).flatMap<InventorySignal>((line, index) => {
    const name = line.match(/^\s*(?:async\s+)?def\s+(test_\w+)\(/)?.[1]
    if (name)
      return [
        { kind: 'test', title: name, line: index + 1, syntax: 'python-def', mode: 'declared' },
      ]
    if (/^\s*assert\s+\S/.test(line)) {
      return [
        { kind: 'test-signal', line: index + 1, syntax: 'python-assert', signal: 'assertion' },
      ]
    }
    return []
  })
}

/** Find test and assertion declarations plus separately located UI and API call signals. */
export function discoverTests(content: string, python: boolean): Discovery {
  const items = python ? pythonTestItems(content) : scriptTestItems(content)
  return discoverPartial(
    items,
    python ? 'python-test-line-patterns-only' : 'test-literal-patterns-only',
  )
}
