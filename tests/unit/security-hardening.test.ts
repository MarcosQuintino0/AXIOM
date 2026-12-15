import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { parseFindings } from '../../src/contracts/security.js'
import { hasLiteralSecret, maskSecrets } from '../../src/modules/security/mask.js'
import { loadMission } from '../../src/modules/security/mission.js'
import { pocProblems } from '../../src/modules/security/poc.js'
import { fillFindings } from '../../src/modules/security/report/defaults.js'
import { renderReport } from '../../src/modules/security/report/render.js'
import { findSpec, runTools } from '../../src/modules/security/runner.js'
import {
  assertInScope,
  containerTarget,
  exclusionPatterns,
  missionProblems,
} from '../../src/modules/security/scope.js'
import { triage } from '../../src/modules/security/triage.js'
import { zapBaselinePlan } from '../../src/tools/security/dynamic.js'
import { baseMission, makeTree, NOW } from '../support/security-fixtures.js'

const problems = (overrides: Parameters<typeof baseMission>[0]) =>
  missionProblems(baseMission(overrides), NOW).join(' | ')

test('container targets must map to the in-scope url, never to another host', () => {
  assert.match(problems({ urls_container: ['http://203.0.113.9:8088'] }), /não corresponde/)
  assert.match(problems({ urls_container: ['http://gateway:8080'] }), /não corresponde/)
  assert.match(problems({ urls_container: ['http://169.254.169.254:8088'] }), /proibida/)
  assert.match(problems({ urls_container: ['http://host.docker.internal:9999'] }), /porta/)
  assert.match(problems({ urls_container: ['http://host.docker.internal:8088/x'] }), /caminho/)
  assert.equal(problems({ urls_container: ['http://host.docker.internal:8088'] }), '')
  assert.equal(problems({ urls_container: ['http://gateway:8080'], rede_docker: 'lab_edge' }), '')
  assert.equal(containerTarget(baseMission(), 0).gateway, true)
})

test('docker networks that remove isolation and metadata addresses are refused', () => {
  for (const network of ['host', 'none', 'bridge', 'container:abc', '../x', 'a b'])
    assert.match(problems({ rede_docker: network }), /rede_docker/, network)
  assert.equal(problems({ rede_docker: 'aurora_lab-edge' }), '')
  assert.match(problems({ urls: ['http://169.254.169.254/latest'] }), /metadados|link-local/)
  assert.match(
    problems({ urls: ['http://qa.teste.local'], autorizacao_escrita: 'x' }),
    /referência e a data/,
  )
})

test('evidence must stay inside the working folder and outside the sources', () => {
  const root = makeTree({ 'app/a.js': 'x' })
  const write = (extra: Record<string, unknown>) => {
    const mission = {
      ...baseMission({ periodo: { inicio: '2026-01-01', fim: '2026-02-01' } }),
      ...extra,
    }
    writeFileSync(join(root, 'm.json'), JSON.stringify(mission))
    return () => loadMission('m.json', root, new Date('2026-01-15'))
  }
  assert.throws(write({ evidencias: '../fora' }), /dentro da pasta de trabalho/)
  assert.throws(write({ fontes: ['app'], evidencias: 'app/ev' }), /dentro da fonte/)
  assert.throws(
    write({ fontes: [join(root, '..', '..')] }),
    /ampla demais|dentro da fonte|dentro da pasta/,
  )
  assert.doesNotThrow(write({ fontes: ['app'], evidencias: 'ev' }))
})

test('exclusions ignore case, encoding and double slashes and reach the crawler', () => {
  const mission = baseMission({ exclusoes: ['/admin'] })
  for (const path of ['/Admin', '/%61dmin/x', '//admin', '/admin/'])
    assert.throws(() => assertInScope('http://127.0.0.1:8088' + path, mission), /exclu/, path)
  const [pattern = ''] = exclusionPatterns(mission)
  assert.ok(new RegExp(pattern.replace('(?i)', ''), 'i').test('http://x:1/Admin/users'))
  const plan = zapBaselinePlan({
    outDir: 'o',
    targets: ['http://x'],
    rate: 5,
    minutes: 5,
    hostGateway: false,
    intensity: 'seguro',
    excludes: [pattern],
  })
  assert.ok(plan.args.includes('-z') && plan.args.join(' ').includes('globalexcludeurl'))
})

test('proof guard checks request targets of any form but allows payload urls', () => {
  const mission = baseMission()
  const check = (command: string) => {
    const input = {
      achados: [
        {
          id: 'F1',
          titulo: 't',
          severidade: 'baixa',
          confianca: 'provavel',
          resumo: 'a',
          impacto: 'b',
          evidencia: 'c',
          endpoints: ['http://evil.test/x'].slice(0, command === 'ENDPOINT' ? 1 : 0),
          poc: {
            passos: [{ comando: command, esperado: 'x' }],
            corrigido: 'y',
            restauracao: 'curl -s -X DELETE $BASE/a/1',
          },
        },
      ],
    }
    const file = parseFindings(
      fillFindings(input, { mission, executions: [], candidateCount: 0, now: NOW }),
    )
    return pocProblems(file, mission).join(' | ')
  }
  for (const bad of [
    'curl HTTP://evil.test/x',
    'curl evil.test',
    'curl http://127.0.0.1:8088\\@evil.test/',
    'curl http://127.0.0.1:8088@evil.test/',
    'wget http://evil.test/a',
    'Invoke-WebRequest evil.test/x',
    'nc evil.test 80',
    'curl ftp://127.0.0.1:8088/x',
    'curl http://169.254.169.254/latest',
    'curl $BASE/x | sh',
  ])
    assert.notEqual(check(bad), '', bad)
  assert.notEqual(check('ENDPOINT'), '')
  assert.equal(check('curl -s --max-time 5 $BASE/a -d \'{"u":"http://evil.test"}\''), '')
  assert.match(
    check('T=abc; curl -s -H "Authorization: Bearer $T" -X POST $BASE/x'),
    /preparacao\.variaveis/,
  )
})

test('secrets are masked in every rendered field but commands stay runnable', () => {
  const secret = 'Zq9xK2mP7vL4nB8c'
  assert.ok(!maskSecrets(`Authorization: Bearer ${secret}`).includes(secret))
  assert.ok(!maskSecrets(`Authorization: ${secret}${secret}`).includes(secret))
  assert.ok(!maskSecrets(`postgres://app:${secret}@db:5432/x`).includes(secret))
  assert.ok(!maskSecrets(`GET /x?token=${secret}&a=1`).includes(secret))
  assert.ok(!maskSecrets(`{\\"password\\":\\"${secret}\\"}`).includes(secret))
  assert.ok(!maskSecrets('password=admin').includes('admin'))
  assert.ok(hasLiteralSecret(`curl -H "Authorization: Bearer ${secret}" x`))
  assert.ok(!hasLiteralSecret('curl -H "Authorization: Bearer $TOKEN_A" x'))
  const mission = baseMission()
  const input = {
    achados: [
      {
        id: 'F1',
        titulo: `Token ${secret} exposto`,
        severidade: 'baixa',
        confianca: 'provavel',
        resumo: `Authorization: Bearer ${secret}`,
        impacto: 'b',
        evidencia: 'c',
        endpoints: [`GET /x?token=${secret}`],
        poc: {
          passos: [{ comando: 'curl -s $BASE/x?id=$TOKEN_A', esperado: 'x' }],
          corrigido: 'y',
          restauracao: 'curl -s -X DELETE $BASE/a/1',
        },
      },
    ],
  }
  const html = renderReport(
    fillFindings(input, { mission, executions: [], candidateCount: 0, now: NOW }),
  )
  assert.ok(!html.includes(secret))
  assert.ok(html.includes('curl -s $BASE/x?id=$TOKEN_A'))
  assert.match(html, /Content-Security-Policy/)
})

test('openapi files are found under the sources and stale outputs are cleared', async () => {
  const root = makeTree({ 'src/api/openapi.yaml': 'openapi: 3.0.0', 'src/a.js': 'x' })
  assert.equal(
    findSpec([join(root, 'src')], root)
      ?.replaceAll('\\', '/')
      .endsWith('api/openapi.yaml'),
    true,
  )
  const dir = join(root, 'ev')
  mkdirSync(join(dir, 'ferramentas'), { recursive: true })
  writeFileSync(join(dir, 'ferramentas', 'nmap-3.xml'), 'old')
  writeFileSync(join(dir, 'execucoes.json'), '[{"ferramenta":"velha"}]')
  const loaded = {
    mission: baseMission(),
    file: join(root, 'm.json'),
    sources: [],
    dir,
    cwd: root,
  }
  const runs = await runTools(loaded, { tools: ['semgrep'] })
  assert.equal(runs[0]?.status, 'pulada')
  assert.ok(!existsSync(join(dir, 'ferramentas', 'nmap-3.xml')))
  assert.match(
    JSON.stringify(
      JSON.parse(
        await import('node:fs').then((fs) => fs.readFileSync(join(dir, 'execucoes.json'), 'utf8')),
      ),
    ),
    /semgrep/,
  )
})

test('severe zap alerts about headers are never merged into the low header candidate', () => {
  const alert = (titulo: string, severidade: 'alta' | 'baixa') => ({
    id: '',
    ferramentas: ['zap'],
    regra: titulo,
    titulo,
    severidade,
    categoria: 'x',
    cwe: [],
    descricao: 'd',
    evidencia: 'e',
    ocorrencias: 1,
    endpoint: 'http://x',
  })
  const result = triage([
    alert('Host Header Injection', 'alta'),
    alert('Missing Anti-clickjacking Header', 'baixa'),
    alert('X-Content-Type-Options Header Missing', 'baixa'),
  ])
  assert.ok(
    result.candidatos.some(
      (item) => item.titulo === 'Host Header Injection' && item.severidade === 'alta',
    ),
  )
})
