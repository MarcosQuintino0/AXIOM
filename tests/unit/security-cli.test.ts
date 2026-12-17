import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { main } from '../../src/cli.js'
import { containerTarget } from '../../src/modules/security/scope.js'
import { dockerArgs } from '../../src/tools/security/docker.js'
import { nmapPlan, nucleiPlan, zapBaselinePlan } from '../../src/tools/security/dynamic.js'
import { gitleaksPlan, semgrepPlan } from '../../src/tools/security/static.js'
import type { PlanInput } from '../../src/tools/security/types.js'
import { baseMission, expressApp, makeTree } from '../support/security-fixtures.js'

function workspace(t: test.TestContext, mission: Record<string, unknown>) {
  const root = makeTree({ 'src/routes.js': expressApp })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'missao.json')
  writeFileSync(
    file,
    JSON.stringify({
      ...baseMission({
        fontes: [join(root, 'src')],
        evidencias: join(root, 'ev'),
        periodo: { inicio: '2020-01-01T00:00:00Z', fim: '2099-01-01T00:00:00Z' },
      }),
      ...mission,
    }),
  )
  return { root, file }
}

test('validate, map and report run end to end on a synthetic mission', async (t) => {
  const { root, file } = workspace(t, {
    periodo: {
      inicio: new Date(Date.now() - 864e5).toISOString(),
      fim: new Date(Date.now() + 864e5 * 30).toISOString(),
    },
  })
  assert.match(
    String(await main(root, ['seguranca', 'validar', '--missao', file])),
    /Missão válida/,
  )
  const summary = String(await main(root, ['seguranca', 'mapa', '--missao', file]))
  assert.match(summary, /Mapa pronto/)
  const dir = join(root, 'ev')
  assert.ok(existsSync(join(dir, 'mapa.md')) && existsSync(join(dir, 'mapa.json')))
  const findings = {
    achados: [
      {
        id: 'F1',
        titulo: 'Teste',
        severidade: 'baixa',
        confianca: 'hipotese',
        cwe: [],
        resumo: 'a',
        impacto: 'b',
        evidencia: 'c',
        poc: {
          passos: [{ comando: 'curl http://127.0.0.1:8088/', esperado: 'ok' }],
          corrigido: 'nada',
        },
      },
    ],
  }
  writeFileSync(join(root, 'achados.json'), JSON.stringify(findings))
  const done = String(
    await main(root, [
      'seguranca',
      'relatorio',
      '--missao',
      file,
      '--achados',
      join(root, 'achados.json'),
    ]),
  )
  assert.match(done, /1 achados/)
  assert.match(readFileSync(join(root, 'relatorio.html'), 'utf8'), /<!DOCTYPE html>/)
  assert.ok(existsSync(join(root, 'provas.sh')))
  const bad = structuredClone(findings)
  const step = bad.achados[0]?.poc.passos[0]
  if (step) step.comando = 'curl http://evil.example/ && wget http://evil.example/y'
  writeFileSync(join(root, 'ruim.json'), JSON.stringify(bad))
  const only = String(
    await main(root, [
      'seguranca',
      'relatorio',
      '--missao',
      file,
      '--achados',
      join(root, 'ruim.json'),
      '--so-validar',
    ]),
  )
  assert.match(only, /problema\(s\)/)
  assert.match(only, /evil\.example/)
  const soft = structuredClone(findings)
  const softStep = soft.achados[0]?.poc.passos[0]
  if (softStep) softStep.comando = 'curl -s "$BASE/a/$NAOEXISTE"'
  writeFileSync(join(root, 'aviso.json'), JSON.stringify(soft))
  const warned = String(
    await main(root, [
      'seguranca',
      'relatorio',
      '--missao',
      file,
      '--achados',
      join(root, 'aviso.json'),
      '--so-validar',
    ]),
  )
  assert.doesNotMatch(warned, /problema\(s\)/)
  assert.match(warned, /Avisos \(\d+\)/)
  assert.match(warned, /NAOEXISTE/)
})

test('an expired mission is refused before anything is written', async (t) => {
  const { root, file } = workspace(t, {
    periodo: { inicio: '2020-01-01T00:00:00Z', fim: '2020-02-01T00:00:00Z' },
  })
  await assert.rejects(main(root, ['seguranca', 'varrer', '--missao', file]), /vencida/)
  assert.ok(!existsSync(join(root, 'ev')))
})

test('without arguments the command prints usage', async () => {
  assert.match(String(await main(process.cwd(), ['seguranca'])), /Uso: qa seguranca/)
})

const input: PlanInput = {
  sourceDir: '/work/src',
  outDir: '/work/out',
  targets: ['http://host.docker.internal:8088'],
  rate: 3.7,
  minutes: 6,
  hostGateway: true,
  intensity: 'seguro',
}

test('container plans mount sources read-only, drop raw sockets and stay on the declared ports', () => {
  const args = dockerArgs(semgrepPlan(input), 'qa-sec-x')
  assert.ok(args.includes('--cap-drop') && args.includes('no-new-privileges'))
  assert.ok(args.some((item) => item.includes('target=/src,readonly')))
  assert.equal(gitleaksPlan(input).network, 'none')
  const nmap = nmapPlan(input).args
  assert.equal(nmap[nmap.indexOf('-p') + 1], '8088')
  assert.ok(!nmap.includes('-p-'))
  const nuclei = nucleiPlan(input).args.join(' ')
  assert.match(nuclei, /-exclude-tags dos,intrusive/)
  assert.match(nuclei, /-rate-limit 3/)
  assert.match(
    zapBaselinePlan(input).args.join(' '),
    /zap-baseline\.py -t http:\/\/host\.docker\.internal:8088/,
  )
  assert.ok(dockerArgs(nmapPlan(input), 'n').includes('--add-host'))
  assert.throws(() => dockerArgs(semgrepPlan({ ...input, sourceDir: '/a,b' }), 'n'), /vírgula/)
})

test('loopback targets are reached through the host gateway unless container urls are given', () => {
  assert.deepEqual(containerTarget(baseMission(), 0), {
    url: 'http://host.docker.internal:8088',
    gateway: true,
  })
  assert.deepEqual(containerTarget(baseMission({ urls_container: ['http://gateway:8080'] }), 0), {
    url: 'http://gateway:8080',
    gateway: false,
  })
})
