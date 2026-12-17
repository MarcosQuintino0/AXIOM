import assert from 'node:assert/strict'
import test from 'node:test'

import { importedModules, jsRoutes } from '../../src/modules/security/surface/routes-js.js'
import { pyRoutes } from '../../src/modules/security/surface/routes-py.js'
import type { Lang, SourceFile } from '../../src/modules/security/surface/types.js'

function source(path: string, text: string, lang: Lang): SourceFile {
  return { path, lang, text, lines: text.split('\n'), isTest: false }
}

test('express style routes carry handlers, auth markers and mounts', () => {
  const file = source(
    'src/api.js',
    [
      "app.use('/admin', adminRouter)",
      'app.use(requireAuth)',
      "app.use(helmet, { prefix: '/x' })",
      "router.get('/users/:id', requireAuth, getUser)",
      'router.post(',
      "  '/multi', async (req, res) => {})",
      "axios.get('/not-a-route', (req) => 1)",
      "await router.get('/awaited', handler)",
      "router.get('/plain-string')",
    ].join('\n'),
    'js',
  )
  const { routes, mounts } = jsRoutes(file)
  const get = routes.find((route) => route.path === '/users/:id')
  assert.equal(get?.method, 'GET')
  assert.equal(get?.handler, 'getUser')
  assert.ok(get?.auth.some((word) => /requireAuth/.test(word)))
  assert.ok(get?.auth.includes('use:requireAuth'))
  const multi = routes.find((route) => route.path === '/multi')
  assert.equal(multi?.method, 'POST')
  assert.equal(multi?.handler, 'inline')
  assert.ok(!routes.some((route) => route.path === '/not-a-route' || route.path === '/awaited'))
  assert.deepEqual(mounts, [
    { ident: 'adminRouter', prefix: '/admin' },
    { ident: 'helmet', prefix: '/x' },
  ])
})

test('fastify, nest and next routes are detected with their guards', () => {
  const fastify = source(
    'src/f.js',
    [
      'app.route({',
      "  method: ['POST'],",
      "  url: '/items',",
      '  preHandler: verifyToken,',
      '  handler: createItem,',
      '})',
      'app.route({ method: "GET" })',
    ].join('\n'),
    'js',
  )
  const fast = jsRoutes(fastify).routes
  assert.equal(fast.length, 1)
  assert.equal(fast[0]?.framework, 'fastify')
  assert.equal(fast[0]?.handler, 'createItem')
  assert.deepEqual(fast[0]?.auth, ['verifyToken'])

  const nest = source(
    'src/c.ts',
    [
      "@UseGuards(JwtGuard)\n@Controller('cats')",
      'export class Cats {',
      "  @Get(':id')",
      '  async findOne() {}',
      '  @Post()',
      '  create() {}',
      '}',
    ].join('\n'),
    'js',
  )
  const cats = jsRoutes(nest).routes
  assert.deepEqual(
    cats.map((route) => [route.method, route.path, route.handler]),
    [
      ['GET', '/cats/:id', 'findOne'],
      ['POST', '/cats', 'create'],
    ],
  )
  assert.ok(cats.every((route) => route.auth.some((item) => item.startsWith('@UseGuards'))))

  const next = source(
    'app/api/users/[id]/route.ts',
    'import { getServerSession } from "x"\nexport async function GET() {}\nexport const POST = () => 1\n',
    'js',
  )
  const nextRoutes = jsRoutes(next).routes
  assert.deepEqual(
    nextRoutes.map((route) => [route.method, route.path, route.auth.length]),
    [
      ['GET', '/api/users/:id', 1],
      ['POST', '/api/users/:id', 1],
    ],
  )
  const pages = jsRoutes(source('pages/api/[...slug].js', 'export default 1\n', 'js')).routes
  assert.equal(pages[0]?.method, 'ANY')
  assert.equal(pages[0]?.path, '/api/*slug')
  assert.equal(jsRoutes(source('lib/util.js', 'x\n', 'js')).routes.length, 0)
})

test('importedModules maps default, named and required identifiers', () => {
  const file = source(
    'a.js',
    [
      "import users from './users'",
      "import * as admin from './admin'",
      "import { health as h } from './health'",
      "const billing = require('./billing')",
    ].join('\n'),
    'js',
  )
  assert.deepEqual(
    [...importedModules(file)],
    [
      ['users', './users'],
      ['admin', './admin'],
      ['health', './health'],
      ['billing', './billing'],
    ],
  )
})

test('flask and fastapi decorators resolve prefixes, methods and auth', () => {
  const file = source(
    'app/main.py',
    [
      "api = APIRouter(prefix='/v1')",
      "bp = Blueprint('x', __name__, url_prefix='/bp')",
      "@bp.route('/multi', methods=['GET', 'POST'])",
      '@login_required',
      'def multi():',
      '    pass',
      "@api.get('/me')",
      'async def me(user=Depends(current_user)):',
      '    pass',
      "@api.post('/open')",
      '@csrf_exempt',
      'def open_one():',
      '    pass',
      "@app.route('/orphan')",
    ].join('\n'),
    'py',
  )
  const routes = pyRoutes(file)
  const multi = routes.filter((route) => route.handler === 'multi')
  assert.deepEqual(
    multi.map((route) => [route.method, route.path]),
    [
      ['GET', '/bp/multi'],
      ['POST', '/bp/multi'],
    ],
  )
  assert.ok(multi[0]?.auth.includes('@login_required') || multi[0]?.auth.includes('login_required'))
  const me = routes.find((route) => route.handler === 'me')
  assert.equal(me?.path, '/v1/me')
  assert.ok(me?.auth.includes('Depends(current_user)'))
  const open = routes.find((route) => route.handler === 'open_one')
  assert.ok(open?.auth.includes('público explícito'))
  assert.equal(routes.find((route) => route.path === '/orphan')?.handler, 'desconhecido')
})

test('django url patterns and viewsets become ANY routes', () => {
  const file = source(
    'shop/urls.py',
    [
      'urlpatterns = [',
      "  path('items/<int:pk>/', login_required(ItemView), name='item'),",
      "  re_path(r'^old/$', OldView.as_view()),",
      '  router.register(r"orders", OrderViewSet)',
      ']',
    ].join('\n'),
    'py',
  )
  const routes = pyRoutes(file)
  assert.deepEqual(
    routes.map((route) => [route.method, route.path]),
    [
      ['ANY', '/items/:pk/'],
      ['ANY', '/old/'],
      ['ANY', '/orders'],
    ],
  )
  assert.equal(routes[1]?.handler, 'OldView')
})
