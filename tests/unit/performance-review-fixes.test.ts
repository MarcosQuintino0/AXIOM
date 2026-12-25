import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'

import type { Page } from 'playwright'

import { performanceCommand } from '../../src/cli/performance.js'
import type { Comparacao } from '../../src/contracts/performance.js'
import type { ParDeTela, RodadaDeTela } from '../../src/contracts/screen-compare.js'
import type { VisitaMedida } from '../../src/contracts/screen-measure.js'
import { renderReports } from '../../src/modules/performance/report/index.js'
import { coverageOf } from '../../src/modules/performance/report/load-tests.js'
import { behaviourText } from '../../src/modules/performance/report/screen-words.js'
import { compareCalls } from '../../src/modules/performance/screen/behavior/calls.js'
import { takeSnapshot } from '../../src/modules/performance/screen/behavior/snapshot.js'
import { learnVolatile, stabilize } from '../../src/modules/performance/screen/behavior/unstable.js'
import { failedRoutes, newFailures } from '../../src/modules/performance/screen/compare/failures.js'
import { apiCalls } from '../../src/modules/performance/screen/measure/calls.js'
import { readNetwork } from '../../src/modules/performance/screen/measure/netlog.js'
import { maskText } from '../../src/modules/performance/screen/privacy.js'
import { diffVersions, withoutGenerated } from '../../src/modules/performance/shared/diff.js'
import { pairs } from '../support/performance-fixtures.js'
import { recordComparison, screenMission } from '../support/performance-screen-report.js'

function temporary(t: TestContext): string {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function write(root: string, files: Record<string, string>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), content)
  }
}

test('a clock after one button does not hide what follows the other buttons', () => {
  const screen = (clock: string, name: string) => ['Excluir', clock, 'Excluir', name, 'Excluir']
  const volatile = learnVolatile(screen('12:00:01', 'Maria'), screen('12:00:07', 'Maria'))
  const read = (clock: string, name: string) => stabilize(screen(clock, name), volatile)
  assert.deepEqual(read('12:09:59', 'Maria'), read('12:00:01', 'Maria'))
  assert.notDeepEqual(read('12:09:59', 'OUTRA PESSOA'), read('12:00:01', 'Maria'))
})

test('a text shown sometimes once more hides neither a missing one nor a new one', () => {
  const screen = (count: number) => ['Itens', ...Array<string>(count).fill('Excluir'), 'Fim']
  const volatile = learnVolatile(screen(3), screen(4))
  const read = (count: number) => stabilize(screen(count), volatile)
  assert.deepEqual(read(4), read(3))
  assert.notDeepEqual(read(2), read(3))
  assert.notDeepEqual(read(5), read(3))
  const notice = learnVolatile(['A', 'B'], ['A', 'Salvo', 'B'])
  assert.deepEqual(stabilize(['A', 'Salvo', 'B'], notice), ['A', 'B'])
})

test('a repeated value is masked where it varied, also when a notice comes and goes', () => {
  const first = ['A', '100', 'B', '100', 'Z']
  const volatile = learnVolatile(first, ['A', '100', 'B', '101', 'Z', 'aviso'])
  const original = stabilize(first, volatile)
  assert.deepEqual(stabilize(['A', '100', 'B', '102', 'Z', 'aviso'], volatile), original)
  assert.notDeepEqual(stabilize(['A', '999', 'B', '100', 'Z'], volatile), original)
})

const failing = (falhas?: Record<string, number>) => ({ falhas }) as unknown as RodadaDeTela
const failurePair = (original?: Record<string, number>, alterada?: Record<string, number>) =>
  ({ original: failing(original), alterada: failing(alterada) }) as ParDeTela

test('a line that moves does not hide the ones around it', () => {
  const first = ['Aviso', 'Ana', 'Bia', 'Caio', 'Fim']
  const differs = (second: string[], altered: string[]) => {
    const volatile = learnVolatile(first, second)
    return !isDeepStrictEqual(stabilize(altered, volatile), stabilize(first, volatile))
  }
  const live = ['Ana', 'Bia', 'Caio', 'Rodape', 'Fim']
  assert.ok(differs(live, ['ERRO', 'XXX', 'YYY', 'ZZZ', 'Fim']))
  assert.ok(!differs(live, live))
  assert.ok(differs(['Ana', 'Aviso', 'Bia', 'Caio', 'Fim'], ['X', 'Y', 'Bia', 'Caio', 'Fim']))
  const clock = (names: string[], time: string) => [...names, `12:00:${time}`, 'Fim']
  const people = clock(['Ana', 'Bia'], '01')
  const moved = learnVolatile(people, clock(['Bia', 'Ana'], '07'))
  const hidden = (lines: string[]) =>
    isDeepStrictEqual(stabilize(lines, moved), stabilize(people, moved))
  assert.ok(!hidden(clock(['ERRO', 'XXX'], '09')))
  const notice = learnVolatile(['Aviso', 'Ana', 'Fim'], ['Ana', 'Rodape', 'Fim'])
  assert.notDeepEqual(
    stabilize(['Aviso', 'ERRO', 'Fim'], notice),
    stabilize(['Aviso', 'Ana', 'Fim'], notice),
  )
  const cells = learnVolatile(['- cell "100"', '- cell "101"'], ['- cell "101"', '- cell "102"'])
  assert.deepEqual(
    stabilize(['- cell "7"', '- cell "8"'], cells),
    stabilize(['- cell "100"', '- cell "101"'], cells),
  )
  const counters = learnVolatile(['A', '100', '101'], ['A', '101', '102'])
  const read = (lines: string[]) => stabilize(lines, counters)
  assert.deepEqual(read(['A', '102', '103']), read(['A', '100', '101']))
})

test('a broken connection counts as a failure, a cancelled call does not', () => {
  const log = (end: object) => [
    {
      method: 'Network.requestWillBeSent',
      params: {
        requestId: '1',
        timestamp: 1,
        type: 'Fetch',
        request: { url: 'http://127.0.0.1/api/a/7', method: 'GET' },
      },
    },
    { method: 'Network.loadingFailed', params: { requestId: '1', timestamp: 2, ...end } },
  ]
  const failures = (end: object) =>
    failedRoutes([{ chamadas: apiCalls(readNetwork(log(end))) } as unknown as VisitaMedida])
  assert.deepEqual(failures({ canceled: false, errorText: 'net::ERR_CONNECTION_RESET' }), {
    'GET /api/a/{id}': 1,
  })
  assert.deepEqual(failures({ canceled: true, errorText: 'net::ERR_ABORTED' }), {})
  assert.deepEqual(failures({ canceled: false, blockedReason: 'inspector' }), {})
})

test('a route that already failed must not fail in more visits', () => {
  assert.deepEqual(newFailures([failurePair({ a: 1 }, { a: 1 })]), [])
  assert.deepEqual(newFailures([failurePair({ a: 1 }, { a: 3 }), failurePair()]), ['a'])
})

test('only credentials are masked in an address', () => {
  const masked = maskText('/a?authorId=7&sessionType=b&accessToken=x1&session_id=9&key=k', [])
  assert.equal(masked, '/a?authorId=7&sessionType=b&accessToken=***&session_id=***&key=***')
  const names =
    'x-api-key accesstoken refreshtoken clientsecret authorization PHPSESSID JSESSIONID X-Amz-Signature apiKey tokenAcesso token_hash secretKey secret_value apikey_v2 accessKey sessiontoken newPassword'
  for (const name of names.split(' ')) assert.equal(maskText(`/a?${name}=x1`, []), `/a?${name}=***`)
})

test('the controls are read after the areas of "esconder" are hidden', async () => {
  let hidden = false
  const paint = (_: unknown, display: string) => {
    hidden = display === 'none'
    return Promise.resolve()
  }
  const body = { ariaSnapshot: () => '', innerText: () => '' }
  const page = {
    url: () => 'http://127.0.0.1/a',
    frames: () => [],
    title: () => '',
    viewportSize: () => ({ width: 100, height: 100 }),
    setViewportSize: () => Promise.resolve(),
    screenshot: () => Promise.resolve(Buffer.from('')),
    evaluate: (code: string) =>
      Promise.resolve(
        code.includes('controls') ? { controls: hidden ? [] : ['campo'], focus: 'nada' } : 100,
      ),
    locator: (selector: string) =>
      selector === 'body'
        ? body
        : {
            elementHandles: () => Promise.resolve([{ evaluate: paint }]),
            count: () => Promise.resolve(0),
          },
  }
  // type rationale: only the members takeSnapshot calls are needed.
  const snapshot = await takeSnapshot(page as unknown as Page, ['#relogio'], [])
  assert.ok(!snapshot.estrutura.includes('campo'))
  assert.equal(hidden, false)
})

const shape = (chamadas: string[]) => ({ chamadas, simultaneas: 1 })

test('only the parameter that varies by itself is left out of a call', () => {
  const at = (stamp: number, size = 20) => shape([`GET /api/a?size=${size}&_=${stamp}`])
  const same = compareCalls(at(1), at(2), at(3), [])
  assert.equal(same.changed, false)
  assert.deepEqual(same.unstable, ['GET /api/a (parâmetro _)'])
  assert.match(compareCalls(at(1), at(2), at(3, 9999), []).refused!.alterada, /size=9999/)
})

test('"as previsto" is only said when calls were declared', () => {
  const told = (declared: number) =>
    behaviourText({
      comportamento: {
        situacoes: ['abertura'],
        roteiro_completo: true,
        leitura_confiavel: true,
        problemas: [],
        reprovam: [],
        declaradas: Array.from({ length: declared }, () => ({
          situacao: 'abertura',
          janela: 'computador' as const,
          tipo: 'chamadas' as const,
          original: '',
          alterada: '',
        })),
        imagens: [],
        instaveis: [],
        chamadas_mudaram: true,
        chamadas_por_situacao: [],
      },
    })
  assert.match(told(1), /mudaram como previsto/)
  assert.match(told(0), /mais chamadas ao servidor ao mesmo tempo/)
  assert.doesNotMatch(told(0), /previsto/)
})

test('build folders are ignored at the root of a project, not as page routes', (t) => {
  const root = temporary(t)
  const files = (text: string) => ({
    'app/build/page.tsx': text,
    'coverage/report.js': text,
    'public/build/app.js': text,
    'static/js/dist/app.js': text,
    'web/package.json': '{}',
    'web/out/page.js': text,
  })
  write(path.join(root, 'before'), files('a\n'))
  write(path.join(root, 'after'), files('b\n'))
  const version = (pasta: string) => ({ descricao: pasta, pasta, comando: ['node'] })
  const { text } = diffVersions(
    {
      cwd: root,
      dir: path.join(root, 'evidence'),
      mission: { versoes: { original: version('before'), changed: version('after') } },
    },
    'original',
    'changed',
  )
  assert.deepEqual(
    [...text.matchAll(/^diff --git a\/(\S+)/gm)].map((match) => match[1]),
    ['app/build/page.tsx'],
  )
  assert.match(withoutGenerated(text), /app\/build\/page\.tsx/)
})

const comparison = (change: Partial<Comparacao> = {}, rounds = 5): Comparacao =>
  ({
    id: 'k1',
    api: 'GET /api/a',
    pares: pairs(Array.from({ length: rounds }, () => [100, 90] as [number, number])),
    veredito: { situacao: 'inconclusivo', motivos: [] },
    ...change,
  }) as Comparacao

function load(found: Comparacao) {
  const problems: string[] = []
  const covered = coverageOf(
    { achado: 'P-1', rotas: ['GET /api/a'], cited: ['k1'], erroMaximoPercentual: 1 },
    new Map([['k1', found]]),
    { add: (_: string, message: string) => problems.push(message) } as never,
  )
  return { ...covered, problems: problems.join('\n') }
}

test('a load test only holds when complete, delivered and within the error limit', () => {
  assert.deepEqual(load(comparison()).untested, [])
  assert.match(load(comparison({}, 0)).problems, /incompleta: 0 par/)
  assert.match(load(comparison({}, 2)).problems, /incompleta/)
  const spoiled = (change: object) => {
    const found = comparison()
    Object.assign(found.pares[0]!.alterada, change)
    return load(found).problems
  }
  assert.match(spoiled({ descartadas: 3 }), /carga planejada/)
  assert.match(spoiled({ erros_percentual: 5 }), /erros/)
  assert.match(spoiled({ conferencias_percentual: null }), /não tem conferências/)
})

test('without load tests in the mission, more calls are left for the developer', async (t) => {
  const { loaded, findings } = screenMission(temporary(t))
  const one = { total: 1, together: false }
  recordComparison(loaded.dir, { calls: { original: one, alterada: { ...one, total: 3 } } })
  const files = await renderReports(loaded, findings)
  const ticket = readFileSync(files.chamados[0]!, 'utf8')
  assert.match(ticket, /Dev precisa avaliar[^]*não tem teste de carga/)
  assert.match(readFileSync(files.painel, 'utf8'), /não tem teste de carga/)
})

test('the k6 skeleton goes to pasta_k6 and respects the product folder rule', async (t) => {
  const root = temporary(t)
  write(root, { 'produto/a.txt': 'x', 'copia/a.txt': 'x' })
  const version = (pasta: string) => ({ descricao: pasta, pasta, comando: ['java'] })
  const mission = (change: object = {}) =>
    write(root, {
      'missao.json': JSON.stringify({
        produto: 'Loja',
        autorizacao: { responsavel: 'qa', inicio: '2020-01-01', fim: '2099-01-01' },
        pasta_k6: 'k6',
        fontes: ['produto'],
        api: { endereco: 'http://127.0.0.1:18080', saude: '/saude' },
        versoes: { original: version('produto'), alterada: version('copia') },
        limites: { requisicoes_por_segundo: 20, minutos: 5, erro_maximo_percentual: 1 },
        ...change,
      }),
    })
  const run = (...extra: string[]) =>
    performanceCommand(['esqueleto-k6', '--missao', 'missao.json', ...extra], root)
  mission()
  await assert.rejects(performanceCommand(['esqueleto-k6', '--pasta', 'x'], root), /--missao/)
  assert.match(await run(), /Esqueleto k6 em .*k6/)
  await assert.rejects(run('--pasta', 'produto/perf'), /pasta_k6_dentro_do_produto/)
  assert.ok(!existsSync(path.join(root, 'produto', 'perf')))
  mission({ pasta_k6_dentro_do_produto: true })
  assert.match(await run('--pasta', 'produto/perf'), /criado/)
})
