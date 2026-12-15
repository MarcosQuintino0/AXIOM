import assert from 'node:assert/strict'
import test from 'node:test'

import {
  normaliseNmap,
  normaliseNuclei,
  normaliseZap,
} from '../../src/modules/security/normalize/dynamic.js'
import {
  normaliseGitleaks,
  normaliseSemgrep,
  normaliseTrivy,
} from '../../src/modules/security/normalize/static.js'
import { summarise, triage } from '../../src/modules/security/triage.js'

const semgrep = JSON.stringify({
  results: [
    {
      check_id: 'rules.javascript.sqli.string-concat',
      path: '/src/api/items.js',
      start: { line: 12 },
      extra: {
        severity: 'ERROR',
        message: 'SQL built from input',
        lines: 'db.query(`SELECT ${id}`)',
        metadata: { cwe: ['CWE-89: SQL Injection'], owasp: ['A03:2021 - Injection'] },
      },
    },
    {
      check_id: 'rules.javascript.detect-object-injection',
      path: '/src/api/items.js',
      start: { line: 30 },
      extra: { severity: 'WARNING', message: 'x', lines: 'a[b]' },
    },
    {
      check_id: 'rules.x.y',
      path: '/src/tests/items.test.js',
      start: { line: 3 },
      extra: { severity: 'ERROR', message: 'x', lines: '' },
    },
  ],
})
const trivy = JSON.stringify({
  Results: [
    {
      Target: 'package-lock.json',
      Vulnerabilities: [
        {
          VulnerabilityID: 'CVE-2024-0001',
          PkgName: 'lodash',
          InstalledVersion: '4.0.0',
          FixedVersion: '4.17.21',
          Severity: 'HIGH',
          Title: 'Prototype pollution',
          CweIDs: ['CWE-1321'],
        },
        {
          VulnerabilityID: 'CVE-2024-0002',
          PkgName: 'lodash',
          InstalledVersion: '4.0.0',
          FixedVersion: '4.17.21',
          Severity: 'CRITICAL',
          Title: 'Command injection',
          CweIDs: ['CWE-77'],
        },
        {
          VulnerabilityID: 'CVE-2024-0003',
          PkgName: 'mocha',
          InstalledVersion: '1.0.0',
          Severity: 'HIGH',
          Title: 'dev only',
        },
      ],
    },
    {
      Target: 'config/app.env',
      Secrets: [
        {
          RuleID: 'aws-key',
          Title: 'AWS key',
          Severity: 'CRITICAL',
          StartLine: 2,
          Match: 'AKIAABCDEFGHIJKLMNOP',
        },
      ],
    },
  ],
})
const zap = JSON.stringify({
  site: [
    {
      alerts: [
        {
          pluginid: '10021',
          name: 'X-Content-Type-Options Header Missing',
          riskcode: '1',
          cweid: '693',
          instances: [{ uri: 'http://t/a.js' }, { uri: 'http://t/' }],
        },
        {
          pluginid: '10038',
          name: 'Content Security Policy (CSP) Header Not Set',
          riskcode: '2',
          cweid: '693',
          instances: [{ uri: 'http://t/' }],
        },
        {
          pluginid: '40012',
          name: 'Cross Site Scripting (Reflected)',
          riskcode: '3',
          cweid: '79',
          desc: '<p>reflected</p>',
          instances: [{ uri: 'http://t/search?q=x', method: 'GET', param: 'q', evidence: '<x>' }],
        },
        { pluginid: '1', name: 'Informational thing', riskcode: '0', cweid: '-1', instances: [] },
      ],
    },
  ],
})
const nmap =
  '<port protocol="tcp" portid="8088"><state state="open"/><service name="http" product="nginx" version="1.27"/></port><port protocol="tcp" portid="22"><state state="closed"/></port>'

test('each normaliser turns tool output into candidates with CWE and OWASP', () => {
  const sql = normaliseSemgrep(semgrep)[0]
  assert.equal(sql?.severidade, 'alta')
  assert.deepEqual(sql?.cwe, ['CWE-89'])
  assert.match(sql?.categoria ?? '', /A03/)
  assert.equal(sql?.arquivo, 'api/items.js')
  assert.equal(normaliseTrivy(trivy).length, 4)
  assert.equal(normaliseZap(zap)[2]?.endpoint, 'http://t/search?q=x')
  assert.equal(normaliseNmap(nmap).length, 1)
  const gitleaks = normaliseGitleaks(
    JSON.stringify([{ RuleID: 'k', File: '/src/a.js', StartLine: 3, Match: 'key = "REDACTED"' }]),
  )
  assert.equal(gitleaks[0]?.arquivo, 'a.js')
  const nuclei = normaliseNuclei(
    '{"template-id":"exposed-panel","info":{"name":"Panel","severity":"medium"},"matched-at":"http://t/admin"}\nlixo',
  )
  assert.equal(nuclei.length, 1)
  assert.equal(nuclei[0]?.severidade, 'media')
})

test('malformed tool output yields no candidates instead of failing', () => {
  for (const normalise of [normaliseSemgrep, normaliseTrivy, normaliseZap, normaliseGitleaks])
    assert.deepEqual(normalise('not json'), [])
  assert.deepEqual(normaliseNmap(''), [])
})

test('triage groups dependencies, merges headers and drops noise with reasons', () => {
  const raw = [
    ...normaliseSemgrep(semgrep),
    ...normaliseTrivy(trivy),
    ...normaliseZap(zap),
    ...normaliseNmap(nmap),
  ]
  const result = triage(raw, { devOnlyPackages: new Set(['mocha']), now: new Date('2020-01-01') })
  const titles = result.candidatos.map((item) => item.titulo)
  assert.ok(
    titles.some((title) => /lodash.*2 vulnerabilidades/.test(title)),
    'dependency group',
  )
  const csp = result.candidatos.find((item) => /Content Security Policy/.test(item.titulo))
  assert.equal(csp?.severidade, 'media', 'a medium header finding is never demoted')
  assert.ok(titles.some((title) => /Serviços de rede expostos/.test(title)))
  const reasons = result.ruido.map((item) => item.ruido).join('|')
  assert.match(reasons, /desenvolvimento/)
  assert.match(reasons, /teste/)
  assert.match(reasons, /ruído/)
  assert.match(reasons, /informativo/)
  assert.equal(result.candidatos[0]?.severidade, 'critica')
  assert.deepEqual(
    result.candidatos.map((item) => item.id),
    result.candidatos.map((_item, index) => 'C' + (index + 1)),
  )
})

test('triage merges the same finding reported by two tools and caps the list', () => {
  const first = normaliseSemgrep(semgrep)[0]!
  const second = { ...first, ferramentas: ['codeql'], linha: 13 }
  const merged = triage([first, second])
  assert.equal(merged.candidatos.length, 1)
  assert.deepEqual(merged.candidatos[0]?.ferramentas.sort(), ['codeql', 'semgrep'])
  const many = Array.from({ length: 10 }, (_item, index) => ({
    ...first,
    arquivo: `f${index}.js`,
    linha: index * 50,
  }))
  const capped = triage(many, { limit: 3 })
  assert.equal(capped.candidatos.length, 3)
  assert.equal(capped.omitidos, 7)
  assert.match(summarise(capped), /omitidos por limite: 7/)
})

test('masked secrets never appear in candidates', () => {
  const result = triage(normaliseTrivy(trivy))
  assert.ok(!JSON.stringify(result).includes('ABCDEFGHIJKLMNOP'))
})
