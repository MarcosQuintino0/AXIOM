import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readCodeHints, type ValidatorHint } from '../../src/modules/automation/api/hints/index.js'
import { placeOperations } from '../../src/modules/automation/api/hints/placement.js'
import type { RouteHint } from '../../src/modules/automation/api/hints/types.js'

const backend = (id: string, file: string, lines: string[]) => ({
  id,
  kind: 'backend' as const,
  path: file,
  content: lines.join('\n'),
})

function hintOf(hints: ValidatorHint[], field: string, constraint: string) {
  const found = hints.find((hint) => hint.field === field && hint.constraint === constraint)
  assert.ok(found, field + '.' + constraint)
  return found
}

const reasons = (routes: RouteHint[]) =>
  Object.fromEntries(routes.map((route) => [route.handler, route.reason]))

const java = [
  'import jakarta.validation.constraints.*;',
  '@interface Marker { int level() default 1; }',
  'class Items {',
  '  static { start(); }',
  '  private final int cached = compute(1, 2);',
  '  @PostMapping("/items/{id}")',
  '  void create(@Valid @RequestBody List<Item> items, @PathVariable("id") @Negative long key,',
  '    @RequestParam(name = "page") @NegativeOrZero int number, @Max(3) int loose,',
  '    @ModelAttribute Filter filter) {}',
  '  class Filter { @Email CharSequence mail; }',
  '}',
  'class Item extends Base {',
  '  @Size(min = 1) int[] codes;',
  '  @NotNull int count;',
  '  @Size(max = 4) Custom thing;',
  '  @Pattern(regexp = EXPRESSION) String shape;',
  '  @DecimalMax("9.5") BigDecimal top;',
  '  @DecimalMax(value = LIMIT, inclusive = false) BigDecimal open;',
  '  @JsonProperty("other") @NotNull String renamed;',
  '  @Min(value = 1, groups = Create.class) Integer grouped;',
  '  @jakarta.validation.constraints.Min(2) Integer qualified;',
  '}',
]

test('Java hints keep every doubt about type, value, group and alias', () => {
  const { validators } = readCodeHints([backend('items', 'Items.java', java)])
  const doubt = (field: string, constraint: string) =>
    hintOf(validators, field, constraint).ambiguity

  assert.equal(hintOf(validators, 'codes', 'minItems').value, 1)
  assert.ok(doubt('count', 'required').includes('primitive-type'))
  assert.ok(doubt('count', 'required').includes('collection-element'))
  assert.ok(doubt('count', 'required').includes('inherited-fields-not-read'))
  assert.ok(doubt('thing', 'maxSize').includes('size-kind-unknown'))
  assert.equal(hintOf(validators, 'shape', 'pattern').omitted, 'non-literal')
  assert.equal(hintOf(validators, 'top', 'maximum').value, 9.5)
  assert.equal(hintOf(validators, 'open', 'exclusiveMaximum').omitted, 'non-literal')
  assert.ok(doubt('renamed', 'required').includes('alias-declared'))
  assert.ok(doubt('grouped', 'minimum').includes('validation-groups'))
  assert.equal(hintOf(validators, 'qualified', 'minimum').value, 2)
})

test('Java parameters take the declared name and the location of their binding', () => {
  const { validators } = readCodeHints([backend('items', 'Items.java', java)])

  assert.partialDeepStrictEqual(hintOf(validators, 'id', 'exclusiveMaximum'), {
    location: 'path',
    value: 0,
  })
  assert.partialDeepStrictEqual(hintOf(validators, 'page', 'maximum'), {
    location: 'query',
    value: 0,
  })
  assert.equal(hintOf(validators, 'loose', 'maximum').location, 'unknown')
  const mail = hintOf(validators, 'mail', 'format')
  assert.equal(mail.location, 'query')
  assert.ok(mail.ambiguity.includes('validation-not-activated'))
})

const handler = (router: string) => ['@' + router + '.get("/x")', 'def ' + router + '_x(): pass']

test('FastAPI prefixes that literals cannot prove keep the reason', () => {
  const { routes } = readCodeHints([
    backend('main', 'main.py', [
      'app = FastAPI()',
      'computed = APIRouter(prefix=BASE)',
      'spread = APIRouter(**options)',
      'twice = APIRouter()',
      'twice = APIRouter()',
      'many = APIRouter()',
      'nested = APIRouter()',
      'moved = APIRouter()',
      'lonely = APIRouter()',
      'left = APIRouter()',
      'right = APIRouter()',
      'plain = APIRouter()',
      'app.include_router(many, prefix="/a")',
      'app.include_router(many, prefix="/b")',
      'def setup():',
      '    app.include_router(nested)',
      'app.include_router(moved, prefix=BASE)',
      'left.include_router(right)',
      'right.include_router(left)',
      'app.include_router(router=plain)',
      ...['computed', 'spread', 'twice', 'many', 'nested', 'moved'].flatMap(handler),
      ...['lonely', 'left', 'plain', 'shared_router', 'cache'].flatMap(handler),
    ]),
  ])

  assert.deepEqual(reasons(routes), {
    computed_x: 'non-literal-router-prefix',
    spread_x: 'non-literal-router-prefix',
    twice_x: 'router-redefined',
    many_x: 'multiple-includes',
    nested_x: 'nested-include',
    moved_x: 'non-literal-include-prefix',
    lonely_x: 'include-not-found',
    left_x: 'include-cycle',
    plain_x: null,
    shared_router_x: 'router-declared-elsewhere',
  })
  assert.equal(routes.find((route) => route.handler === 'plain_x')?.path, '/x')
})

test('FastAPI inclusions from another file or from a call never prove a prefix', () => {
  const items = backend('items', 'api/items.py', ['router = APIRouter()', ...handler('router')])
  const reasonWith = (lines: string[]) =>
    reasons(
      readCodeHints([items, backend('main', 'main.py', ['app = FastAPI()', ...lines])]).routes,
    ).router_x

  const crossFile = 'cross-file-include'
  assert.equal(
    reasonWith(['from .items import router as found', 'app.include_router(found)']),
    crossFile,
  )
  assert.equal(reasonWith(['from api import items', 'app.include_router(items.router)']), crossFile)
  assert.equal(reasonWith(['import api.items', 'app.include_router(api.items.router)']), crossFile)
  assert.equal(reasonWith(['app.include_router(build())']), 'dynamic-include-present')
  assert.equal(reasonWith(['app.include_router(missing)']), 'dynamic-include-present')
})

test('FastAPI verbs and paths that are not literal stay unresolved', () => {
  const { routes } = readCodeHints([
    backend('main', 'main.py', [
      'app = FastAPI()',
      '@app.api_route("/mixed", methods=["post", VERB])',
      'def mixed(): pass',
      '@app.api_route("/default")',
      'def default(): pass',
      '@app.api_route("/computed", methods=ALL)',
      'def computed(): pass',
      '@app.get(PATH)',
      'def unknown(): pass',
      '@app.get(path="/named")',
      'def named(): pass',
      '@app.middleware("http")',
      'def ignored(): pass',
    ]),
  ])
  const methods = (name: string) =>
    routes.filter((route) => route.handler === name).map((route) => route.method)

  assert.deepEqual(methods('mixed'), ['POST', null])
  assert.deepEqual(methods('default'), ['GET'])
  assert.deepEqual(methods('computed'), [null])
  assert.deepEqual(methods('ignored'), [])
  assert.partialDeepStrictEqual(
    routes.find((route) => route.handler === 'unknown'),
    { path: null, status: 'partial', reason: 'non-literal-path' },
  )
  assert.equal(routes.find((route) => route.handler === 'named')?.path, '/named')
})

test('operations take the proven path, keep a reviewed name and never invent a prefix', () => {
  const route = (line: number, extra: Partial<RouteHint>): RouteHint => ({
    sourceId: 'code',
    line,
    framework: 'spring',
    method: 'GET',
    declaredPath: '/a',
    path: '/v1/a',
    localPath: '/a',
    status: 'resolved',
    reason: null,
    handler: null,
    ...extra,
  })
  const item = (line: number) => ({
    kind: 'api-operation' as const,
    sourceId: 'code',
    line,
    method: 'GET',
    path: '/a',
    syntax: 'spring-mapping' as const,
  })
  const partial = route(2, { path: null, status: 'partial', reason: 'include-not-found' })
  const routes = [
    route(1, {}),
    partial,
    route(4, { path: '/only', framework: 'fastapi' }),
    route(5, { path: null }),
  ]
  const placed = placeOperations([item(1), item(2), item(3)], routes, new Set())
  const reviewed = placeOperations([item(1)], [route(1, {})], new Set(['GET /a']))
  const same = placeOperations([item(1)], [route(1, { path: '/a' })], new Set())

  assert.deepEqual(
    placed.map((entry) => entry.key),
    ['GET /v1/a', 'GET /a', 'GET /a', 'GET /only'],
  )
  assert.equal(placed[0]?.source.declaredOperation, 'GET /a')
  assert.equal(placed[1]?.source.unresolvedPrefix, 'include-not-found')
  assert.equal(placed[2]?.source.unresolvedPrefix, undefined)
  assert.partialDeepStrictEqual(reviewed, [
    { key: 'GET /a', source: { resolvedOperation: 'GET /v1/a' } },
  ])
  assert.deepEqual(same, [{ key: 'GET /a', source: item(1) }])
})
