// Run as npm run example. No credentials or external services.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { main } from '../src/cli.js'
import { port } from '../src/core/server.js'
import { save } from '../src/core/store.js'

export async function demo(parent = tmpdir()) {
  const root = mkdtempSync(join(parent, 'qa-cycle-'))
  const servers: Server[] = []
  async function start(amount: number) {
    const server = createServer((req, res) => {
      if (req.url === '/api/summary') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        return void res.end(JSON.stringify({ amount }))
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        '<main><h1>Comprovante de serviço</h1><output id="amount">' + amount + '</output></main>',
      )
    })
    servers.push(server)
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    return 'http://127.0.0.1:' + port(server) + '/'
  }
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' }).trim()
  const commit = (title: string) => {
    git('add', '--', 'summary.js')
    git('-c', 'user.name=QA Demo', '-c', 'user.email=qa@example.invalid', 'commit', '-qm', title)
    return git('rev-parse', 'HEAD')
  }
  const cmd = <Response = unknown>(...args: string[]) => main<Response>(root, args)
  function json(key: string, data: unknown) {
    const file = join(root, key + '.json')
    save(file, data)
    return file
  }
  try {
    git('init', '-q')
    writeFileSync(
      join(root, 'summary.js'),
      'export function amount(price, units) { return price * units }\n',
    )
    const base = commit('Cálculo do serviço')
    writeFileSync(
      join(root, 'summary.js'),
      'export function amount(price, units, fee) { return price * units + fee * units }\n',
    )
    const head = commit('Acrescentar taxa fixa ao comprovante')
    const { amount } = await import(pathToFileURL(join(root, 'summary.js')).href)
    const broken = await start(amount(100, 2, 20)),
      fixed = await start(100 * 2 + 20)
    json('mission', {
      project: 'demo',
      prompt: 'Verificar a cobrança de uma taxa por serviço',
      mode: 'ticket',
      version: 'amostra-1',
      authorized: true,
      ticket: {
        id: 'QA-23',
        title: 'Taxa única por serviço',
        acceptanceCriteria: ['A taxa fixa é aplicada uma vez ao valor total'],
      },
      comparison: { targets: [{ version: 'amostra-2', url: fixed }] },
      environment: 'lab',
      url: broken,
      sources: ['summary.js'],
      repositories: [{ name: 'serviços', path: '.', base, head }],
    })
    const impact = await cmd<{ changes: { id: string }[] }>('impact')
    assert.equal(impact.changes.length, 1)
    const graph = await cmd<{ nodes: unknown[] }>('graph')
    assert.ok(graph.nodes.length)
    assert.ok((await cmd<{ risks: unknown[] }>('predict')).risks.length)
    await cmd('plan', json('risk', { risks: [] }))
    const plan = {
      risks: ['R1'],
      hypothesis: 'A taxa é cobrada uma vez no comprovante',
      expected: '220 centavos',
      source: 'QA-23',
      alternative: 'O valor da taxa pode estar somado ao preço unitário',
      steps: [
        { action: 'assert', actual: { target: '#amount' }, operator: 'equals', expected: '220' },
      ],
    }
    const task = await cmd<{ id: string }>(
      'team',
      json('claim', { action: 'claim', agent: 'demo', risk: 'R1' }),
    )
    assert.equal(
      (
        await cmd<{ status: string }>(
          'team',
          json('check', {
            action: 'execute',
            id: task.id,
            agent: 'demo',
            note: 'Usar duas unidades para separar cobrança única e unitária',
            plan,
          }),
        )
      ).status,
      'failed',
    )
    assert.equal((await cmd<{ status: string }>('replay', 'E1')).status, 'failed')
    await cmd(
      'diagnose',
      json('diagnosis', {
        symptom: 'Cobrança duplicada na função amount',
        files: ['summary.js'],
        runIds: ['E1', 'E2'],
      }),
    )
    const comparison = await cmd<{ status: string }>(
      'compare',
      json('comparison', {
        candidate: { version: 'amostra-2', url: fixed },
        fixture: {
          id: 'two-units',
          setup: 'Duas unidades com taxa fixa na abertura',
          synthetic: true,
          isolated: true,
        },
        steps: [{ action: 'text', target: '#amount' }],
        checks: [
          {
            id: 'total',
            at: 1,
            rule: { expectation: 'change', source: 'QA-23', baseline: '240', candidate: '220' },
          },
        ],
      }),
    )
    assert.equal(comparison.status, 'expected-change')
    await cmd(
      'close',
      json('result', {
        summary: 'Cobrança de taxa em duplicidade',
        findings: [
          {
            ...plan,
            run: 'E1',
            replay: 'E2',
            title: 'Taxa fixa de serviço é cobrada duas vezes',
            steps: 'Abrir o comprovante de duas unidades a 100 centavos e taxa de 20 centavos.',
            observed: '240 centavos',
            impact: 'O preço exibido excede o valor contratado.',
          },
        ],
        discarded: [],
        limitations: ['Exemplo didático com dados fictícios'],
      }),
    )
    const original = await (await fetch(broken + 'api/summary')).json()
    assert.equal(original.amount, 240)
    await cmd(
      'review',
      json('review', {
        finding: 'F1',
        verdict: 'confirmed',
        reviewer: 'Validador do exemplo',
        reason: 'Duas unidades com taxa única custam 220 centavos',
        reproduction: 'O endpoint de resumo informou 240 centavos no controle independente.',
      }),
    )
    const bug = await cmd<{ markdown: string }>('bug', 'F1')
    const result = await cmd<{ status: string }>(
      'retest',
      'F1',
      json('fix', {
        url: fixed,
        version: 'amostra-2',
        setup: 'Abrir o comprovante sintético inicial',
      }),
    )
    assert.equal(result.status, 'fixed', JSON.stringify(result))
    const generated = await cmd<{ status: string; test: string }>(
      'automate',
      'F1',
      json('automation', {
        title: 'Comprovante preserva a taxa única',
        reviewer: 'Validador do exemplo',
        synthetic: true,
        rationale: 'Comparar o total de duas unidades com a regra funcional',
        fixture: 'Comprovante sintético carregado',
        steps: [
          { action: 'wait', target: 'output#amount', state: 'visible' },
          { action: 'assert', actual: { target: '#amount' }, operator: 'equals', expected: '220' },
        ],
      }),
    )
    assert.equal(generated.status, 'validated')
    assert.equal((await cmd<{ selection: unknown[] }>('suite')).selection.length, 1)
    const suite = await cmd<{ passed: boolean; file: string }>(
      'suite',
      json('suite', {
        url: fixed,
        version: 'amostra-2',
        findings: ['F1'],
        execute: true,
        synthetic: true,
      }),
    )
    assert.equal(suite.passed, true)
    await cmd(
      'release',
      json('notes', {
        version: 'amostra-2',
        entries: [
          {
            type: 'fixed',
            finding: 'F1',
            text: 'O comprovante inclui a taxa uma única vez.',
            changes: [impact.changes[0]?.id],
          },
        ],
      }),
    )
    const dashboard = await cmd<{ path: string }>('dashboard')
    return {
      root,
      dashboard: dashboard.path,
      bug: bug.markdown,
      test: generated.test,
      suite: suite.file,
    }
  } finally {
    for (const server of servers) server.close()
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(await demo(process.argv[2])))
