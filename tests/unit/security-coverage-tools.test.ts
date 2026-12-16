import assert from 'node:assert/strict'
import test from 'node:test'

import {
  normaliseNmap,
  normaliseNuclei,
  normaliseZap,
} from '../../src/modules/security/normalize/dynamic.js'
import { manualBrowserSteps } from '../../src/modules/security/report/browser-steps.js'
import {
  nmapPlan,
  nucleiPlan,
  zapApiPlan,
  zapBaselinePlan,
} from '../../src/tools/security/dynamic.js'
import type { PlanInput } from '../../src/tools/security/types.js'

function input(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    outDir: '/out',
    targets: ['http://127.0.0.1:8080'],
    rate: 2.7,
    minutes: 30,
    hostGateway: true,
    intensity: 'seguro',
    ...overrides,
  }
}

test('zap plans cap the spider time, exclude paths and name outputs per target', () => {
  const baseline = zapBaselinePlan(input({ excludes: ['logout', 'admin'], suffix: '-1' }))
  assert.equal(baseline.output, 'zap-baseline-1.json')
  assert.equal(baseline.args[args(baseline, '-m') + 1], '5')
  const exclusion = baseline.args[args(baseline, '-z') + 1] ?? ''
  assert.match(exclusion, /url_list\.url\(0\)\.regex=logout/)
  assert.match(exclusion, /url_list\.url\(1\)\.enabled=true/)
  assert.equal(baseline.timeoutS, 1800)
  const short = zapBaselinePlan(input({ minutes: 1 }))
  assert.equal(short.args[args(short, '-m') + 1], '1')
  assert.ok(!short.args.includes('-z'))

  const api = zapApiPlan(input({ specFile: 'spec.json' }))
  assert.ok(api.args.includes('/zap/wrk/spec.json'))
  assert.ok(zapApiPlan(input()).args.includes('/zap/wrk/openapi.json'))
})

test('nuclei plan excludes intrusive templates unless the intensity is active', () => {
  const safe = nucleiPlan(input({ targets: ['http://a.test', 'http://b.test'] }))
  assert.match(safe.args[args(safe, '-exclude-tags') + 1] ?? '', /sqli/)
  assert.equal(safe.args[args(safe, '-tags') + 1], 'exposure,misconfig')
  assert.equal(safe.args.filter((item) => item === '-u').length, 2)
  assert.equal(safe.args[args(safe, '-rate-limit') + 1], '2')
  const active = nucleiPlan(input({ intensity: 'ativo' }))
  assert.doesNotMatch(active.args[args(active, '-exclude-tags') + 1] ?? '', /sqli/)
  assert.match(active.args[args(active, '-tags') + 1] ?? '', /cve/)
})

test('nmap plan scans only the in-scope ports', () => {
  const plan = nmapPlan(
    input({ targets: ['http://[::1]:8080/x', 'https://lab.test/y', 'http://lab.test/z'] }),
  )
  assert.equal(plan.args[args(plan, '-p') + 1], '8080,443,80')
  assert.equal(plan.args.at(-1), '::1')
  assert.equal(plan.output, 'nmap.xml')
})

function args(plan: { args: string[] }, flag: string): number {
  return plan.args.indexOf(flag)
}

test('normalisers turn zap, nuclei and nmap output into candidates', () => {
  const zap = normaliseZap(
    JSON.stringify({
      site: [
        {
          alerts: [
            {
              pluginid: '10038',
              name: 'CSP ausente',
              riskcode: '2',
              cweid: '693',
              desc: '<p>Falta <b>CSP</b></p>',
              instances: [{ uri: 'http://x/a', method: 'GET', param: 'p', evidence: 'e' }],
            },
            { alertRef: '99', alert: 'Outro', riskcode: '9', cweid: '1', count: '4' },
          ],
        },
      ],
    }),
  )
  assert.equal(zap.length, 2)
  assert.equal(zap[0]?.regra, 'zap-10038')
  assert.equal(zap[0]?.severidade, 'media')
  assert.equal(zap[0]?.descricao, 'Falta CSP')
  assert.equal(zap[0]?.evidencia, 'GET http://x/a p e')
  assert.equal(zap[1]?.regra, 'zap-99')
  assert.equal(zap[1]?.severidade, 'info')
  assert.equal(zap[1]?.ocorrencias, 4)

  const nuclei = normaliseNuclei(
    [
      JSON.stringify({
        'template-id': 'exposed-git',
        host: 'http://h',
        'matcher-name': 'm',
        'extracted-results': ['a', 'b'],
        info: { name: 'Git exposto', severity: 'high', classification: { 'cwe-id': ['CWE-200'] } },
      }),
      'not json',
      JSON.stringify({ 'template-id': 'bare', 'matched-at': 'http://m' }),
    ].join('\n'),
  )
  assert.equal(nuclei.length, 2)
  assert.equal(nuclei[0]?.titulo, 'Git exposto')
  assert.equal(nuclei[0]?.endpoint, 'http://h')
  assert.equal(nuclei[0]?.evidencia, 'm a b')
  assert.equal(nuclei[1]?.titulo, 'bare')
  assert.match(nuclei[1]?.descricao ?? '', /nuclei correspondeu/)

  const nmap = normaliseNmap(
    [
      '<port protocol="tcp" portid="22"><state state="open"/><service name="ssh" product="OpenSSH" version="9"/></port>',
      '<port protocol="tcp" portid="23"><state state="closed"/></port>',
      '<port protocol="tcp" portid="80"><state state="open"/></port>',
    ].join('\n'),
  )
  assert.equal(nmap.length, 2)
  assert.match(nmap[0]?.titulo ?? '', /Porta 22\/tcp aberta: ssh OpenSSH 9/)
  assert.match(nmap[1]?.titulo ?? '', /serviço não identificado/)
})

test('manualBrowserSteps describes a roteiro in plain words and ignores bad input', () => {
  const lines = manualBrowserSteps(
    JSON.stringify({
      inicio: 'http://x/login',
      passos: [
        { acao: 'goto', url: 'http://x/a' },
        { acao: 'fill', seletor: '#u', valor: '$USER' },
        { acao: 'click', seletor: 'button' },
        { acao: 'wait' },
        { acao: 'unknown' },
        'text',
      ],
    }),
  )
  assert.equal(lines.length, 5)
  assert.match(lines[0] ?? '', /login/)
  assert.match(lines[2] ?? '', /No campo #u, digite \$USER/)
  assert.deepEqual(manualBrowserSteps('{nope'), [])
  assert.deepEqual(manualBrowserSteps('{"passos":[]}'), [])
  assert.deepEqual(manualBrowserSteps('{"inicio":"http://x","passos":5}'), [
    'Abra o endereço http://x.',
  ])
})
