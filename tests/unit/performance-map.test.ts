import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { buildMap, renderMap } from '../../src/modules/performance/api/map.js'
import { openApiOperations } from '../../src/modules/performance/api/openapi.js'

const controller = `package loja;
@RestController
@RequestMapping("/api/v1/orders")
public class OrderController {
    private final OrderService service;

    @GetMapping
    public List<Order> list() {
        return service.list();
    }

    @PostMapping("/{id}/submit")
    public void submit(@PathVariable UUID id) {
        service.submit(id);
    }
}
`

const service = `package loja;
public class OrderService {
    private final OrderRepository orders;
    private final ProductRepository products;
    private final PasswordEncoder encoder;

    public List<Order> list() {
        List<Order> result = orders.findAll();
        result.forEach(order -> order.getItems().size());
        return result;
    }

    public void submit(UUID id) {
        // orders.findAll() in a comment does not count as a call
        lines(id).stream().map(line -> products.findById(line)).toList();
        encoder.matches("a", "b");
    }
}
`

const repository = `package loja;
public interface InventoryRepository {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Inventory locked(UUID id);
    @Query("select c from Customer c where c.name like concat('%', :q, '%')")
    List<Customer> search(String q);
}
`

test('finds Spring routes, ranks them by clues and keeps deliberate protections', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-map-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/OrderController.java'), controller)
  writeFileSync(join(root, 'src/OrderService.java'), service)
  writeFileSync(join(root, 'src/InventoryRepository.java'), repository)
  writeFileSync(join(root, 'api.yaml'), 'paths:\n  /orders:\n    get:\n  /extra:\n    put:\n')
  const map = buildMap(['src'], 'api.yaml', root)
  const list = map.endpoints.find((item) => item.metodo === 'GET')!
  assert.equal(list.caminho, '/api/v1/orders')
  assert.deepEqual(list.origem, ['codigo', 'openapi'])
  assert.ok(list.sinais.some((item) => item.tipo === 'colecao-carregada-por-item'))
  assert.ok(map.endpoints.some((item) => item.caminho === '/extra' && !item.arquivo))
  const submit = map.endpoints.find((item) => item.caminho.endsWith('/submit'))!
  assert.ok(submit.sinais.some((item) => item.tipo === 'consulta-em-loop'))
  const kept = map.sinais.filter((item) => item.proposital).map((item) => item.tipo)
  assert.deepEqual(kept.sort(), ['bcrypt', 'lock-pessimista'])
  assert.ok(map.sinais.some((item) => item.tipo === 'like-inicio' && item.linha === 5))
  assert.match(renderMap(map), /pistas para escolher o que medir/)
})

test('reads OpenAPI in JSON and ignores non-operations', () => {
  const json = JSON.stringify({ paths: { '/a': { get: {}, parameters: [] } } })
  assert.deepEqual(openApiOperations(json), [{ metodo: 'GET', caminho: '/a' }])
  assert.deepEqual(openApiOperations('info:\n  title: x\n'), [])
})

test('points at a query inside a for loop and at an eager relationship', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-clues-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const code = [
    'public class CartService {',
    '    private final ItemRepository items;',
    '    @OneToMany(fetch = FetchType.EAGER)',
    '    private List<Item> lines;',
    '    @OneToMany(fetch = FetchType.LAZY)',
    '    private List<Item> history;',
    '    public void load(List<UUID> ids) {',
    '        for (UUID id : ids) {',
    '            items.findById(id);',
    '        }',
    '        for (UUID id : ids) {',
    '            total += 1;',
    '        }',
    '    }',
    '}',
  ]
  writeFileSync(join(root, 'CartService.java'), code.join('\n'))
  const clues = buildMap(['.'], undefined, root).sinais.map((item) => [item.tipo, item.linha])
  assert.deepEqual(clues, [
    ['eager', 3],
    ['consulta-em-loop', 9],
  ])
})
