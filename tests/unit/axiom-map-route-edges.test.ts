import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { readRoutes } from '../../src/modules/axiom/coverage/area-routes.js'
import { comparablePath, findAreas, screenPath } from '../../src/modules/axiom/coverage/areas.js'
import { deriveDraft } from '../../src/modules/axiom/coverage/derive.js'
import { type SourceGroup, sourceGroups } from '../../src/modules/axiom/coverage/model.js'
import {
  declaredVersion,
  type FileKind,
  kindOf,
  readFiles,
  SourceFailure,
  type SourceFile,
} from '../../src/modules/axiom/coverage/sources.js'

const file = (path: string, kind: FileKind, content: string, repo = 'demo/web'): SourceFile => ({
  ...{ key: `${repo}:${path}`, path, kind, content, digest: content, changed: 0 },
})
const script = (path: string, content: string, repo?: string) => file(path, 'script', content, repo)
const page = (path: string, content: string, repo?: string) => file(path, 'frontend', content, repo)
const find = (files: SourceFile[], picked: readonly SourceGroup[] = sourceGroups) =>
  findAreas(files, picked)
const paths = (files: SourceFile[]) => find(files).areas.map((area) => area.path)
const names = (files: SourceFile[]) =>
  Object.fromEntries(find(files).areas.map((area) => [area.detail, area.name]))
const contract = (
  operations: Record<string, object>,
  extra: object = {},
  path = 'openapi.json',
  repo = 'demo/web',
) => file(path, 'contract', JSON.stringify({ openapi: '3.0.3', ...extra, paths: operations }), repo)
const answers = { responses: { 200: {} } }

test('nested object routes have the address of every parent', () => {
  const content = `const routes = [
    { path: '/clientes', component: List, children: [
      { path: '', component: Home },
      { path: 'novo', component: New, meta: { title: 'Novo cliente' } },
      { component: Layout, children: [{ path: ':id(\\\\d+)', component: One }] },
      { path: '/avulsa', component: Free },
      { path: '*', component: Lost },
    ] },
    { path: '/pedidos/', component: Orders, children: [{ path: './novo', component: NewOrder }] },
  ]`
  const { areas, gaps } = find([script('src/routes.ts', content)])
  assert.deepEqual(
    areas.map(({ path, name, module }) => [path, name, module]),
    [
      ['/clientes', 'Clientes', 'Clientes'],
      ['/clientes/novo', 'Novo cliente', 'Clientes'],
      ['/clientes/:id', 'Clientes · detalhe', 'Clientes'],
      ['/avulsa', 'Avulsa', 'Avulsa'],
      ['/pedidos', 'Pedidos', 'Pedidos'],
      ['/pedidos/novo', 'Novo', 'Pedidos'],
    ],
  )
  assert.deepEqual(gaps, [])
})

test('a relative route without a known parent is a gap with its line, not an address', () => {
  const content = `export const orders = [
    { path: 'novo', component: New },
    { path: base + '/x', component: Sum },
    { path: '/pedidos/:id?', component: Optional },
    { path: 'arquivo.txt' },
  ]`
  const { areas, gaps } = find([script('src/orders.ts', content)])
  assert.deepEqual(areas, [])
  assert.equal(gaps.length, 2)
  assert.match(
    gaps[0] ?? '',
    /demo\/web:src\/orders\.ts .*sem o endereço completo.*novo \(linha 2\)/,
  )
  assert.match(gaps[1] ?? '', /calculado \(linha 3\).*\/pedidos\/:id\? \(linha 4\)/)
})

test('the list of the main router starts at the root', () => {
  const list = "[{ path: 'clientes', component: A, children: [{ path: 'novo', component: B }] }]"
  const wanted = ['/clientes', '/clientes/novo']
  assert.deepEqual(paths([script('src/a.ts', `createBrowserRouter(${list})`)]), wanted)
  const named = `const all: Routes = ${list}\nprovideRouter(all)`
  assert.deepEqual(paths([script('src/b.ts', named)]), wanted)
  const angular = `export const routes: Routes = ${list}`
  assert.deepEqual(paths([script('src/app/app.routes.ts', angular)]), wanted)
  assert.deepEqual(paths([script('src/orders/orders.routes.ts', angular)]), [])
})

test('children of a calculated address and unbalanced brackets are doubts', () => {
  const nested = "[{ path: BASE, component: A, children: [{ path: 'novo', component: B }] }]"
  const found = readRoutes(`createBrowserRouter(${nested})`, 'a.ts')
  assert.deepEqual(found.routes, [])
  assert.deepEqual(
    found.doubts.map(({ kind }) => kind),
    ['pattern', 'parent'],
  )
  const open = "x = [{ path: '/a', component: A, children: [{ path: 'b', component: B }] }] )"
  const broken = readRoutes(open, 'a.ts')
  assert.deepEqual(
    [broken.routes.map(({ path }) => path), broken.doubts.map(({ shown }) => shown)],
    [['/a'], ['b']],
  )
  const deep = '{ component: X, children: ['.repeat(60) + "{ path: 'z', component: Z }"
  const far = readRoutes(`useRoutes([${deep}${']}'.repeat(60)}])`, 'a.ts')
  assert.deepEqual([far.routes.length, far.doubts.length], [0, 1])
})

test('nested tags have the address of every parent and comments are ignored', () => {
  const content = `export const App = () => <Routes>
    <Route path="/clientes" element={<Clientes ok={1 > 0} />}>
      <Route path="novo" element={<New />} />
      <Route element={<Layout />}><Route path={':id'} element={<One />} /></Route>
      <Route path="*" element={<Lost />} />
    </Route>
    {/* <Route path="/antiga" element={<Old />} /> */}
    <PrivateRoute path={\`/conta\`} component={Account} />
    <Route path="ajuda" element={<Help />} />
    <Route path={paths.home} element={<Home />}><Route path="dentro" element={<In />} /></Route>
  </Routes>
  const list: Array<Route> = []`
  const { areas, gaps } = find([page('src/App.tsx', content)])
  assert.deepEqual(areas.map(({ path }) => path).toSorted(), [
    '/ajuda',
    '/clientes',
    '/clientes/:id',
    '/clientes/novo',
    '/conta',
  ])
  assert.match(gaps.join('\n'), /dentro \(linha 10\)/)
  assert.match(gaps.join('\n'), /endereço calculado \(linha 10\)/)
})

test('tags that never close do not give a parent to a relative address', () => {
  const open = '<Route path="/a" element={<A />}><Route path="b" element={<B />} />'
  const extra = '<Route path="b" element={<B />} /></Route>'
  const cut = '<Route path="b" element={<B />} /><Route path="/c" <'
  for (const content of [open, extra, cut]) {
    const { routes, doubts } = readRoutes(content, 'a.tsx')
    assert.ok(!routes.some(({ path }) => path.endsWith('b')), content)
    assert.equal(doubts.filter(({ kind }) => kind === 'parent').length, 1, content)
  }
  assert.deepEqual(readRoutes('<Route path="/a" x={ >', 'a.tsx').routes, [])
})

test('a relative tag is a doubt when another component continues an address', () => {
  const main = page('src/App.tsx', '<Routes><Route path="/admin/*" element={<Admin />} /></Routes>')
  const inner = page('src/Admin.tsx', '<Routes><Route path="usuarios" element={<U />} /></Routes>')
  assert.deepEqual(paths([main, inner]), ['/admin'])
  assert.match(find([main, inner]).gaps.join(), /src\/Admin\.tsx .*usuarios/)
  assert.deepEqual(paths([inner]), ['/usuarios'])
})

test('cookies, requests and server routes are not screens', () => {
  const content = `res.cookie('a', 1, { path: '/', httpOnly: true })
    request({ method: 'GET', path: '/interno' })
    const type = { path: string, component: Any }
    const routes = [{ path: '/api/itens', label: 'Itens' }, { path: '/:rest(.*)*', component: Lost }]`
  assert.deepEqual(find([script('src/x.ts', content)]), {
    ...{ areas: [], documented: new Set(), gaps: [] },
  })
})

test('a declared screen in a reserved address enters and a link to it is a gap', () => {
  const routes = "[{ path: '/docs', label: 'Documentos' }, { path: '/api', component: Keys }]"
  assert.deepEqual(paths([script('src/routes.ts', routes)]), ['/docs', '/api'])
  const nav = page(
    'index.html',
    '<title>Loja</title><a href="/docs/v1">API</a><a href="#x">Topo</a>',
  )
  const { areas, gaps } = find([nav])
  assert.deepEqual(
    areas.map(({ path, name }) => [path, name]),
    [['/', 'Loja']],
  )
  assert.match(gaps.join(), /\/docs\/v1 \(demo\/web:index\.html\)/)
  assert.equal(screenPath('/docs'), undefined)
})

test('a relative link of a published page starts at its folder', () => {
  const list = page(
    'public/admin/index.html',
    '<title>Admin</title><a href="usuarios.html">Usuários</a><a href="../ajuda.html">Ajuda</a>',
  )
  const users = page('public/admin/usuarios.html', '<title>Tela de usuários</title>')
  assert.deepEqual(names([list, users]), {
    ...{ '/admin': 'Admin', '/admin/usuarios.html': 'Usuários', '/ajuda.html': 'Ajuda' },
  })
  const [, own] = find([list, users]).areas
  assert.equal(own?.file, users.key, 'the page itself is a better source than a link to it')
})

test('two applications with the same address are two screens with their own names', () => {
  const shop = script('src/r.ts', "[{ path: '/pedidos', label: 'Meus pedidos' }]", 'demo/loja')
  const admin = script('src/r.ts', "[{ path: '/pedidos', label: 'Gestão' }]", 'demo/admin')
  const both = find([shop, admin]).areas
  assert.deepEqual(
    both.map(({ name, module, detail, path }) => [name, module, detail, path]),
    [
      ['Gestão', 'Gestão', '/pedidos · demo/admin', '/pedidos'],
      ['Meus pedidos', 'Meus pedidos', '/pedidos · demo/loja', '/pedidos'],
    ],
  )
  // A second application never takes the identity, and so the tests, of the first one.
  const [alone] = find([shop]).areas
  assert.equal(alone?.id, both[1]?.id)
  assert.equal(alone?.detail, '/pedidos')

  const parts = ['loja', 'admin'].map((app) =>
    script(`apps/${app}/routes.ts`, "[{ path: '/pedidos', component: P }]"),
  )
  const shared = script(
    'packages/menu/items.ts',
    "[{ to: '/x' }, { label: 'Compras', to: '/pedidos' }]",
  )
  assert.deepEqual(
    find([...parts, shared]).areas.map(({ name, detail }) => [name, detail]),
    [
      ['Compras', '/pedidos · demo/web/apps/admin'],
      ['Compras', '/pedidos · demo/web/apps/loja'],
    ],
  )
})

test('an action or a commented link never names a screen', () => {
  const files = [
    page(
      'src/A.tsx',
      '<><Link to="/pedidos">← Voltar</Link><Link to="/pedidos">Ver pedidos</Link></>',
    ),
    page('src/B.tsx', '{/* <Link to="/pedidos">Antigo</Link> */}<Link to="/pedidos">Vendas</Link>'),
    page(
      'src/App.tsx',
      '<Route path="/x/*" element={<X />} /><Route path="/pedidos" element={<P />} />{/* fim */}',
    ),
  ]
  const [first, , app] = files
  assert.ok(first && app)
  const own = page('src/C.tsx', app.content.replace('{/*', '<Link to="/x">Extra</Link>{/*'))
  assert.equal(names([own])['/x'], 'Extra', 'an open address is not the start of a comment')
  assert.equal(names(files)['/pedidos'], 'Vendas')
  assert.equal(names([first, app])['/pedidos'], 'Pedidos')
})

test('markup joined by a script never names a screen or its module', () => {
  const nav = page(
    'public/index.html',
    `<title>Acervo</title><a class="logo" href="/"><b>Acervo</b> Central</a>
    <nav><a href="/">Resumo</a><a href="/livros"><i aria-hidden="true">x</i>Livros</a>
    <a href="/leitores">Leitores</a></nav><a href="/livros">Coleção completa</a>
    <script>x = '<a href="/leitores">' + label + '</a>'</script>`,
  )
  const pieces = [
    `'<a href="/' + kind + '/' + code + '">' + escape(code) + '</a>'`,
    `'<a href="/' + kind + '">Emprestados</a>'`,
    `"<a href='/" + kind + "'>Reservados</a>"`,
    `'<a href="/livros?autor=' + escape(author) + '">' + label + ' ↗</a>'`,
    `'<a href="/livros">' + label + '</a>'`,
    `'<a href="/livros">Mais ' + count + ' itens</a>'`,
    `['<a href="/livros">', label, '</a>'].join('')`,
    `'<a href="/livros">'.concat(label, '</a>')`,
    '`<a href="/livros">${label}</a>`',
  ]
  const wanted = { '/': 'Resumo', '/livros': 'Livros', '/leitores': 'Leitores' }
  // One at a time, so that no piece hides behind another, and in both orders of file names.
  for (const piece of [...pieces, pieces.join('\n')])
    for (const path of ['app.js', 'public/z.js']) {
      const files = [nav, script(path, `const link = ${piece}`)]
      const { areas, gaps } = find(files)
      assert.deepEqual(names(files), wanted, piece)
      assert.deepEqual(
        areas.map(({ module }) => module),
        ['Início', 'Livros', 'Leitores'],
        piece,
      )
      assert.deepEqual(gaps, [], piece)
    }
})

test('without a menu, a piece of code leaves the name to the address', () => {
  const routes = script('src/routes.ts', "[{ path: '/livros', component: Books }]")
  const pieces = [
    `'<a href="/livros">' + label + ' ↗</a>'`,
    `[{ path: '/livros', label: 'Livro ' + code }]`,
    `[{ label: 'Livro '.concat(code), to: '/livros' }]`,
    `[{ path: '/livros' + code, label: 'Um livro' }]`,
  ]
  for (const piece of pieces)
    assert.deepEqual(names([routes, script('src/a.ts', piece)]), { '/livros': 'Livros' }, piece)
  assert.deepEqual(names([page('index.html', '<title>%APP_TITLE%</title>')]), { '/': 'Início' })
})

test('complete names keep their quotes and signs, and a menu wins over other links', () => {
  const name = (content: string, path = 'src/a.tsx') => {
    const routes = script('src/routes.ts', "[{ path: '/x', component: X }]")
    return names([routes, page(path, content)])['/x']
  }
  assert.equal(name(`[{ path: '/x', label: "Caixa d'água" }]`), "Caixa d'água")
  assert.equal(name(`[{ label: 'Caixa d\\'água', to: '/x' }]`), "Caixa d'água")
  assert.equal(name(`'<a href="/x"><b class="' + tone + '">Compras</b></a>'`), 'Compras')
  assert.equal(name('<a href="/x">Plano "A" + "B"</a>', 'index.html'), 'Plano "A" + "B"')
  assert.equal(name('<Link to="/x">Outro</Link><nav><Link to="/x">Compras</Link></nav>'), 'Compras')
  const similar = '<nav><a class="catalogo" href="/x">Compras</a></nav><a href="/x">Outro</a>'
  assert.equal(name(similar), 'Compras', 'only the whole word marks the brand')
  assert.equal(name('<nav><a class="brand" href="/x">Loja</a><a href="/x">Compras</a>'), 'Compras')
})

test('the order of the files changes nothing and a tie of names is a gap', () => {
  const files = [
    script('src/routes.ts', "[{ path: '/clientes', name: 'x-1', label: 'Clientes' }]"),
    script('src/menu.ts', "[{ path: '/clientes', label: 'Cadastro' }]"),
    page('src/A.tsx', '<Link to="/clientes">Pessoas</Link>'),
    contract({ '/clientes': { get: answers } }),
    script('server/a.js', "app.get('/clientes', a)\napp.get('/outra', b)"),
  ]
  const wanted = find(files)
  for (const other of [files.toReversed(), [...files.slice(2), ...files.slice(0, 2)]])
    assert.deepEqual(find(other), wanted)
  assert.equal(wanted.areas[0]?.name, 'Cadastro')
  assert.match(wanted.gaps.join(), /\/clientes \(Cadastro ou Clientes\)/)
  const third = page('src/B.tsx', '<NavLink to="/clientes">Clientes</NavLink>')
  const settled = find([...files, third])
  assert.equal(settled.areas[0]?.name, 'Clientes', 'more files agree on this name')
  assert.ok(!settled.gaps.some((gap) => gap.includes('nomes diferentes')))
})

test('actions after a variable are different operations', () => {
  assert.equal(comparablePath('/pedidos/{id}:cancelar'), '/pedidos/{}:cancelar')
  assert.equal(comparablePath('/v/:from-:to/[...rest]/'), '/v/{}-{}/{}')
  const item = { post: answers }
  assert.deepEqual(
    names([contract({ '/pedidos/{id}:cancelar': item, '/pedidos/{id}:aprovar': item })]),
    {
      'POST /pedidos/{id}:aprovar': 'Enviar pedidos · aprovar',
      'POST /pedidos/{id}:cancelar': 'Enviar pedidos · cancelar',
    },
  )
})

test('the servers of the contract complete the address of its operations', () => {
  const code = script('server/app.js', "app.get('/api/itens/:id', one)\napp.get('/fora', two)")
  const operations = { '/itens/{id}': { get: answers } }
  for (const extra of [
    { servers: [{ url: '/api' }] },
    { servers: [{ url: 'https://x.invalid/api/' }, { url: '{host}/v9' }, 'x'] },
    { basePath: '/api', openapi: undefined, swagger: '2.0' },
  ]) {
    const { areas, documented } = find([contract(operations, extra), code])
    assert.deepEqual(
      areas.map(({ detail, id }) => [detail, documented.has(id)]),
      [
        ['GET /itens/{id}', true],
        ['GET /fora', false],
      ],
    )
  }
  const own = { '/itens/{id}': { get: { ...answers, servers: [{ url: '/v2' }] } } }
  assert.equal(find([contract(own, { servers: [{ url: '/api' }] }), code]).areas.length, 3)
})

test('the same operation in two services is two areas, and an equal copy is one', () => {
  const status = { '/status': { get: { ...answers, summary: 'Status', tags: ['Saúde'] } } }
  const two = find([
    contract(status, {}, 'a.json', 'demo/b'),
    contract(status, {}, 'a.json', 'demo/a'),
  ])
  assert.deepEqual(
    two.areas.map(({ detail, module }) => [detail, module]),
    [
      ['GET /status · demo/a', 'Saúde'],
      ['GET /status · demo/b', 'Saúde'],
    ],
  )
  assert.equal(
    find([contract(status, {}, 'a.json'), contract(status, {}, 'b.json')]).areas.length,
    1,
  )

  const pointing = { '/status': { get: { parameters: [{ $ref: '#/components/x' }], ...answers } } }
  const versions = [10, 50].map((maximum, index) =>
    contract(pointing, { components: { x: { maximum } } }, `v${index}/openapi.json`),
  )
  const split = find(versions)
  assert.equal(new Set(split.areas.map(({ id }) => id)).size, 2)
  assert.equal(split.documented.size, 2)
  assert.match(
    split.gaps.join(),
    /descrições diferentes em .*v0\/openapi\.json, .*v1\/openapi\.json/,
  )
})

test('routes of two files without the complete address are not joined', () => {
  const files = ['pedidos', 'clientes'].map((name) =>
    script(`server/${name}.js`, "router.get('/', list)\nrouter.get('/', again)"),
  )
  const { areas, gaps, documented } = find(files)
  assert.deepEqual(
    areas.map(({ detail }) => detail),
    ['GET / · demo/web:server/clientes.js', 'GET / · demo/web:server/pedidos.js'],
  )
  assert.equal(documented.size, 0)
  assert.match(gaps.join(), /GET \/ aparece em/)
})

test('code joins a contract of another repository only without doubt', () => {
  const code = (repo: string) => script('app.js', "app.get('/status', s)", repo)
  const shared = contract({ '/status': { get: answers } }, {}, 'openapi.json', 'demo/contratos')
  const one = find([shared, code('demo/a')])
  assert.equal(one.areas.length, 1)
  assert.match(one.gaps.join(), /demo\/contratos:openapi\.json foi usado .*demo\/a em 1 operação/)
  // Nobody says which one of the two services the contract describes.
  assert.equal(find([shared, code('demo/a'), code('demo/b')]).areas.length, 3)
  const busy = script('app.js', "app.get('/outra', s)", 'demo/contratos')
  assert.equal(find([shared, busy, code('demo/a')]).documented.size, 1)
  assert.equal(find([shared, busy, code('demo/a')]).areas.length, 3)
})

test('an operation takes the module of its own repository when applications disagree', () => {
  const screens = ['loja', 'admin'].map((name) =>
    script('r.ts', `[{ path: '/pedidos', label: '${name}' }]`, `demo/${name}`),
  )
  const moduleIn = (repo: string) =>
    find([
      ...screens,
      contract({ '/api/pedidos': { get: answers } }, {}, 'openapi.json', repo),
    ]).areas.at(-1)?.module
  assert.equal(moduleIn('demo/loja'), 'loja')
  assert.equal(moduleIn('demo/api'), 'Pedidos')
})

test('what does not fit in the map is counted', () => {
  const list = Array.from({ length: 399 }, (_, index) => `{ path: '/t${index}', component: T }`)
  const code = script('server.js', "app.get('/a', a)\napp.get('/b', b)\napp.get('/c', c)")
  const files = [script('r.ts', `[${list.join()}]`), code]
  const { areas, gaps } = find(files)
  const material = { files, gaps: [], unread: [], knowledge: [], tickets: [] }
  assert.deepEqual(deriveDraft(material, sourceGroups).gaps, gaps)
  assert.equal(areas.length, 400)
  assert.match(gaps[0] ?? '', /400 de 402 .*fora 0 telas e 2 operações: GET \/b, GET \/c\./)
})

test('a contract that is only partly read is a gap', () => {
  const partial = contract({ '/a': { $ref: 'x.json' }, 'sem barra': {} }, { webhooks: {} })
  const { gaps } = find([partial, file('contrato-aluguel.json', 'contract', '{}')])
  assert.match(gaps.join('\n'), /contrato-aluguel\.json não é um contrato OpenAPI/)
  assert.match(gaps.join('\n'), /openapi\.json tem caminhos descritos por referência/)
  assert.match(gaps.join('\n'), /webhooks/)
  assert.deepEqual(find([partial], ['frontend']), { areas: [], documented: new Set(), gaps: [] })
})

test('only documents about the repository itself are left out by name', () => {
  for (const name of ['README.pt-BR.md', 'LICENSE.md', 'licença.md', 'license-mit.md', 'AGENTS.md'])
    assert.equal(kindOf(`docs/${name}`, 'product'), undefined, name)
  assert.equal(kindOf('docs/licença.md'.normalize('NFD'), 'product'), undefined)
  for (const name of ['licenca-maternidade.md', 'security-deposit.md', 'agents-commission.md'])
    assert.equal(kindOf(`docs/${name}`, 'product'), 'document', name)
  assert.equal(kindOf('results/junit.xml', 'tests'), 'junit')
  assert.equal(kindOf('specs/pedidos.tsx', 'tests'), 'test')
  assert.equal(kindOf('docs/regras.md', 'tests'), undefined)
})

test('the version is the one at the root of the package', () => {
  const pack = (content: string, repo?: string) => file('package.json', 'package', content, repo)
  const nested = '{"config":{"version":"9.9.9"},"version":"1.2.3"}'
  assert.equal(declaredVersion([pack(nested)]), '1.2.3')
  assert.equal(declaredVersion([pack('{"config":{"version":"9.9.9"}}')]), '')
  for (const bad of ['{', '[]', '{"version":3}', JSON.stringify({ version: 'x'.repeat(61) })])
    assert.equal(declaredVersion([pack(bad), script('a.ts', '"version":"7"')]), '', bad)
  assert.equal(
    declaredVersion([pack('{}'), pack('\uFEFF{"version":"2.0.0"}', 'demo/api')]),
    '2.0.0',
  )
})

function folder(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'axiom-map-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}
const productOf = (...folders: string[]) => ({
  ...{ id: 'demo', name: 'Demo', base: '' },
  repositories: folders.map((path, index) => ({
    ...({ name: `demo/r${index}`, host: 'github', role: 'product', folder: path } as const),
  })),
})

test('screens in folders with names of tools are read and dependencies are not', async (t) => {
  const root = folder(t, {
    'src/pages/vendor/index.html': '<title>Fornecedores</title>',
    'src/pages/target/metas.html': '<title>Metas</title>',
    'src/pages/dist/a.html': '<title>Gerada</title>',
    'src/vendor/lib.js': 'x',
    'vendor/lib.js': 'x',
    'node_modules/a/index.js': 'x',
    'src/pages/node_modules/a.js': 'x',
  })
  const { files, gaps } = await readFiles(productOf(root))
  assert.deepEqual(files.map(({ path }) => path).toSorted(), [
    'src/pages/target/metas.html',
    'src/pages/vendor/index.html',
  ])
  assert.equal(gaps.length, 2)
  assert.match(gaps[0] ?? '', /src\/pages\/dist não foi lida/)
  assert.match(gaps[1] ?? '', /src\/vendor não foi lida/)
})

test('private names stay closed and are announced once without their content', async (t) => {
  const secret = 'ghp_abcdefghijklmnopqrstuvwxyz'
  const root = folder(t, {
    'src/password-reset.html': '<title>conteudo-reservado</title>',
    'src/tokens/a.ts': 'conteudo-reservado',
    'src/tokens/b.ts': 'conteudo-reservado',
    [`src/${secret}.ts`]: 'x',
    'src/credentials.bin': 'x',
  })
  const { files, gaps } = await readFiles(productOf(root))
  assert.deepEqual(files, [])
  const text = gaps.join('\n')
  assert.match(text, /src\/password-reset\.html não foi aberto/)
  assert.equal(gaps.filter((gap) => gap.includes('src/tokens')).length, 1)
  assert.match(text, /um item de src não foi aberto/)
  assert.ok(!text.includes(secret) && !text.includes('conteudo-reservado'))
  assert.equal(gaps.length, 3, 'a file that is never read needs no notice')
})

test('a link to another folder is not followed and is announced', async (t) => {
  const outside = folder(t, { 'segredo.md': 'x' })
  const root = folder(t, { 'docs/a.md': 'x' })
  symlinkSync(outside, join(root, 'docs', 'fora'), 'junction')
  const { files, gaps } = await readFiles(productOf(root))
  assert.deepEqual(
    files.map(({ path }) => path),
    ['docs/a.md'],
  )
  assert.deepEqual(gaps, ['demo/r0: docs/fora é um atalho e não foi lido.'])
})

test('a long list of notices says how many it left out', async (t) => {
  const files = Array.from({ length: 60 }, (_, index) => [`api/openapi-${index}.yaml`, 'x'])
  const { gaps } = await readFiles(productOf(folder(t, Object.fromEntries(files))))
  assert.equal(gaps.length, 50)
  assert.equal(gaps.at(-1), 'Há mais 11 avisos de leitura.')
})

test('different versions, missing folders and unreadable files are announced', async (t) => {
  const roots = ['1.0.0', '2.0.0'].map((version) =>
    folder(t, { 'package.json': JSON.stringify({ version }), 'a.md': 'x\0' }),
  )
  const reading = await readFiles(productOf(...roots, ''))
  assert.equal(declaredVersion(reading.files), '1.0.0')
  assert.deepEqual(reading.unread, ['demo/r0:a.md', 'demo/r1:a.md'])
  const text = reading.gaps.join('\n')
  assert.match(text, /versões diferentes: demo\/r0:package\.json \(1\.0\.0\), demo\/r1/)
  assert.match(text, /demo\/r2 não tem pasta local/)
  await assert.rejects(readFiles(productOf(join(roots[0] ?? '', 'nada'))), SourceFailure)
})
