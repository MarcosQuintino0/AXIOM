import assert from 'node:assert/strict'
import { test } from 'node:test'

import { maxRoutes, readCodeHints } from '../../src/modules/automation/api/hints/index.js'
import { placeOperations } from '../../src/modules/automation/api/hints/placement.js'
import { discoverInventory } from '../../src/modules/product-map/inventory/index.js'

const backend = (id: string, path: string, lines: string[]) => ({
  id,
  kind: 'backend' as const,
  path,
  content: lines.join('\n'),
})

const summary = (routes: ReturnType<typeof readCodeHints>['routes']) =>
  routes.map((route) => [route.method, route.path, route.reason])

test('Spring class and method mappings join only literal value, path, array and method attributes', () => {
  const { routes } = readCodeHints([
    backend('loans', 'Loans.java', [
      '@RestController',
      '@RequestMapping(value = "/v2")',
      'public class Loans {',
      '  // @GetMapping("/comment")',
      '  private final String note = "@GetMapping(\\"/string\\")";',
      '  @GetMapping',
      '  public List<Loan> list() { return null; }',
      '  @RequestMapping(path = {"/loans", "/renewals"}, method = RequestMethod.POST)',
      '  public void create() {}',
      '  @RequestMapping(method = {RequestMethod.PUT, RequestMethod.PATCH}, value = "/{id}")',
      '  public void change() {}',
      '  @GetMapping(API + "/computed")',
      '  public void computed() {}',
      '  @DeleteMapping("/${loan.path}")',
      '  public void placeholder() {}',
      '  @RequestMapping("/any")',
      '  public void any() {}',
      '}',
    ]),
  ])

  assert.deepEqual(summary(routes), [
    ['GET', '/v2', null],
    ['POST', '/v2/loans', null],
    ['POST', '/v2/renewals', null],
    ['PUT', '/v2/{id}', null],
    ['PATCH', '/v2/{id}', null],
    ['GET', null, 'non-literal-path'],
    ['DELETE', null, 'unsafe-path'],
    [null, null, 'method-not-declared'],
  ])
  assert.equal(routes[5]?.declaredPath, null)
})

test('Spring prefixes that cannot be proven stay partial', () => {
  const method = ['  @GetMapping("/x")', '  public void read() {}', '}']
  const { routes } = readCodeHints([
    backend('a', 'A.java', ['@RequestMapping(Paths.ROOT)', 'class A {', ...method]),
    backend('b', 'B.java', ['class B extends Base {', ...method]),
    backend('c', 'C.java', ['@FeignClient(name = "other")', 'interface C {', ...method]),
    backend('d', 'D.java', ['class D {', ...method]),
  ])

  assert.deepEqual(summary(routes), [
    ['GET', null, 'non-literal-class-prefix'],
    ['GET', null, 'inherited-mapping-possible'],
    ['GET', null, 'client-interface'],
    ['GET', '/x', null],
  ])
  assert.equal(routes[0]?.localPath, '/x')
})

test('FastAPI prefixes combine a literal router with one literal inclusion', () => {
  const { routes } = readCodeHints([
    backend('api', 'api.py', [
      '"""',
      '@router.get("/docstring")',
      '"""',
      'app = FastAPI()',
      'router = APIRouter(',
      '    prefix="/loans",',
      ')',
      'child = APIRouter(prefix="/items")',
      '# @router.get("/comment")',
      '@router.post("/")',
      'def create(): pass',
      '@child.api_route("/{item_id}", methods=["GET", "HEAD"])',
      'async def read(item_id: int): pass',
      '@app.get("/health")',
      'def health(): pass',
      '@router.get(f"/{ENTITY}")',
      'def computed(): pass',
      '@mock.patch("module.name")',
      'def patched(): pass',
      'router.include_router(child)',
      'app.include_router(router, prefix="/api")',
    ]),
  ])

  assert.deepEqual(summary(routes), [
    ['POST', '/api/loans/', null],
    ['GET', '/api/loans/items/{item_id}', null],
    ['HEAD', '/api/loans/items/{item_id}', null],
    ['GET', '/health', null],
    ['GET', null, 'non-literal-path'],
  ])
})

test('dynamic prefixes, repeated or missing inclusions never become a guessed path', () => {
  const route = (router: string) => [`@${router}.get("/x")`, `def read_${router}(): pass`]
  const { routes } = readCodeHints([
    backend('api', 'api.py', [
      'app = FastAPI()',
      'computed = APIRouter(prefix=PREFIX)',
      'twice = APIRouter()',
      'alone = APIRouter(prefix="/alone")',
      'dynamic = APIRouter()',
      'nested = APIRouter()',
      ...['computed', 'twice', 'alone', 'dynamic', 'nested', 'shared_router'].flatMap(route),
      'app.include_router(computed)',
      'app.include_router(twice, prefix="/a")',
      'app.include_router(twice, prefix="/b")',
      'app.include_router(dynamic, prefix=f"/{VERSION}")',
      'def build():',
      '    app.include_router(nested)',
    ]),
  ])

  assert.deepEqual(summary(routes), [
    ['GET', null, 'non-literal-router-prefix'],
    ['GET', null, 'multiple-includes'],
    ['GET', null, 'include-not-found'],
    ['GET', null, 'non-literal-include-prefix'],
    ['GET', null, 'nested-include'],
    ['GET', null, 'router-declared-elsewhere'],
  ])
  assert.equal(routes[2]?.localPath, '/x')
})

test('cross-file and unattributable inclusions are reported as ambiguity', () => {
  const items = backend('items', 'app/items.py', [
    'router = APIRouter(prefix="/items")',
    '@router.get("/x")',
    'def read(): pass',
  ])
  const main = (include: string[]) =>
    backend('main', 'main.py', ['from app import items', 'app = FastAPI()', ...include])

  const external = readCodeHints([items, main(['app.include_router(items.router)'])])
  assert.deepEqual(summary(external.routes), [['GET', null, 'cross-file-include']])
  const loop = ['for entry in found:', '    app.include_router(entry)']
  const looped = readCodeHints([items, main(loop)])
  assert.deepEqual(summary(looped.routes), [['GET', null, 'dynamic-include-present']])
})

test('route output is bounded and sources in other languages are listed', () => {
  const length = maxRoutes + 1
  const many = Array.from({ length }, (_, index) => `@GetMapping("/r${index}") void m(){}`)
  const found = readCodeHints([
    backend('big', 'Big.java', ['class Big {', ...many, '}']),
    backend('script', 'routes.ts', ['router.get("/x", read)']),
    backend('huge', 'Huge.java', ['x'.repeat(1024 * 1024 + 1)]),
  ])

  assert.equal(found.routes.length, maxRoutes)
  assert.equal(found.routesTruncated, true)
  assert.deepEqual(found.unsupportedSources, ['huge', 'script'])
})

test('proven prefixes name operations additively and keep reviewed catalog names', () => {
  const source = backend('loans', 'Loans.java', [
    '@RequestMapping("/v2")',
    'class Loans {',
    '  @GetMapping("/loans")',
    '  void list() {}',
    '  @PostMapping',
    '  void create() {}',
    '}',
  ])
  const { items } = discoverInventory([source])
  const { routes } = readCodeHints([source])
  const view = (reviewed: string[]) =>
    placeOperations(items, routes, new Set(reviewed)).map(({ key, source: placed }) => [
      key,
      ('declaredOperation' in placed ? placed.declaredOperation : undefined) ??
        ('resolvedOperation' in placed ? placed.resolvedOperation : null),
    ])

  assert.equal(items.length, 1)
  assert.deepEqual(view([]), [
    ['GET /v2/loans', 'GET /loans'],
    ['POST /v2', null],
  ])
  assert.deepEqual(view(['GET /loans'])[0], ['GET /loans', 'GET /v2/loans'])
})
