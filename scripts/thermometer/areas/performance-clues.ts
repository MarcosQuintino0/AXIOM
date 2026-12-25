import { load } from '../load.js'
import type { Area } from '../types.js'

type Java = typeof import('../../../src/modules/performance/api/java.js')
type Signals = typeof import('../../../src/modules/performance/api/signals.js')
/** id, expected clue (empty for correct code) and the body of a service class. */
type Sample = readonly [string, string, string]

const inClass = (body: string) =>
  `class OrderService {\n  private OrderRepository orders;\n  private ItemRepository items;\n\n${body}\n}\n`

const DEFECTS: readonly Sample[] = [
  [
    'query-in-for',
    'consulta-em-loop',
    '  public void list(List<Long> ids) {\n    for (Long id : ids) {\n      items.findByOrder(id);\n    }\n  }',
  ],
  [
    'query-in-lambda',
    'consulta-em-loop',
    '  public List<Item> list(List<Order> all) {\n    return all.stream().map(o -> items.findByOrder(o.getId())).toList();\n  }',
  ],
  [
    'query-in-helper',
    'consulta-em-loop',
    '  private Item first(Order order) {\n    return items.findFirst(order.getId());\n  }\n\n  public List<Item> list(List<Order> all) {\n    return all.stream().map(this::first).toList();\n  }',
  ],
  [
    'walk-after-find-all',
    'colecao-apos-findall',
    '  public List<String> names() {\n    List<Order> all = orders.findAll();\n    return all.stream().map(o -> o.getCustomer().getName()).toList();\n  }',
  ],
  [
    'no-pages',
    'findall-sem-paginacao',
    '  public List<Order> all() {\n    return orders.findAll();\n  }',
  ],
  [
    'leading-wildcard',
    'like-inicio',
    '  @Query("select o from Order o where o.name like \'%" + ":term\'")\n  List<Order> search(String term);',
  ],
  [
    'call-inside-transaction',
    'chamada-externa-em-transacao',
    '  @Transactional\n  public void pay(Order order) {\n    restTemplate.postForObject(url, order, String.class);\n  }',
  ],
  ['eager', 'eager', '  @OneToMany(fetch = FetchType.EAGER)\n  private List<Item> lines;'],
]

const CORRECT: readonly Sample[] = [
  [
    'one-query-then-loop',
    'consulta-em-loop',
    '  public List<String> list(List<Long> ids) {\n    return items.findByOrderIn(ids).stream().map(Item::getName).toList();\n  }',
  ],
  [
    'loop-without-query',
    'consulta-em-loop',
    '  public int total(List<Item> list) {\n    int sum = 0;\n    for (Item item : list) {\n      sum += item.getValue();\n    }\n    return sum;\n  }',
  ],
  [
    'paged',
    'findall-sem-paginacao',
    '  public Page<Order> all(Pageable page) {\n    return orders.findAll(page);\n  }',
  ],
  [
    'trailing-wildcard',
    'like-inicio',
    '  @Query("select o from Order o where o.name like concat(:term, \'%\')")\n  List<Order> search(String term);',
  ],
  [
    'call-outside-transaction',
    'chamada-externa-em-transacao',
    '  public void notify(Order order) {\n    restTemplate.postForObject(url, order, String.class);\n  }',
  ],
  [
    'commented-query',
    'consulta-em-loop',
    '  public void list(List<Long> ids) {\n    for (Long id : ids) {\n      // items.findByOrder(id);\n    }\n  }',
  ],
]

/** Clues read from backend code before any measurement. */
export const performanceClues: Area = {
  name: 'Pistas de lentidão',
  async cases(root) {
    const { readJava } = await load<Java>(root, 'src/modules/performance/api/java.ts')
    const { signalsOf } = await load<Signals>(root, 'src/modules/performance/api/signals.ts')
    const clues = (body: string) =>
      signalsOf(readJava('OrderService.java', inClass(body))).map((signal) => signal.tipo)
    return [
      ...DEFECTS.map(([id, kind, body]) => ({
        id,
        defect: true,
        check: () => Number(clues(body).includes(kind)),
      })),
      ...CORRECT.map(([id, kind, body]) => ({
        id,
        defect: false,
        check: () => Number(!clues(body).includes(kind)),
      })),
    ]
  },
}
