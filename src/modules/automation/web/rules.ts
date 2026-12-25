import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { INVARIANTS } from './invariants.js'
import type { Plan } from './plan.js'

const RULES_FILE = 'docs/regras.md'

type Tests = ReadonlyMap<string, { title: string }>

function testLines(plan: Plan, tests: Tests, rule: string) {
  const known = new Map(plan.defeitos.flatMap(({ id, casos }) => casos.map((item) => [item, id])))
  return plan.casos
    .filter(({ regra }) => regra === rule)
    .map(({ id, risco }) => {
      const notes = [
        ...(risco === 'critico' ? ['crítico'] : []),
        ...(known.has(id) ? [`falha pelo defeito ${known.get(id)}`] : []),
      ]
      const note = notes.length ? ` (${notes.join('; ')})` : ''
      return `- \`${id}\` ${tests.get(id)?.title ?? ''}${note}`
    })
}

function ruleSection(
  plan: Plan,
  tests: Tests,
  { id, texto, fonte, trecho }: Plan['regras'][number],
) {
  const file = plan.fontes.find((source) => source.id === fonte)?.arquivo ?? fonte
  const skipped = plan.semTeste.filter(({ regra }) => regra === id)
  const covered = testLines(plan, tests, id)
  const open = plan.perguntas.filter(({ regra }) => regra === id).map((item) => item.id)
  const lines = [
    ...covered,
    ...skipped.map(({ motivo }) => `- Sem teste: ${motivo}`),
    ...(covered.length || skipped.length
      ? []
      : [`- Sem teste: há pergunta em aberto${open.length ? ` (${open.join(', ')})` : ''}`]),
  ]
  return [`## ${texto}`, `> ${trecho}`, `Regra \`${id}\`, em \`${file}\`.`, lines.join('\n')]
}

function generalSection(plan: Plan, tests: Tests) {
  const used = Object.keys(INVARIANTS).filter((id) => plan.casos.some(({ regra }) => regra === id))
  if (!used.length) return []
  const lines = used.flatMap((id) => testLines(plan, tests, id))
  return ['## Garantias gerais', 'Descritas em [garantias.md](garantias.md).', lines.join('\n')]
}

function defectSection({ defeitos }: Plan) {
  if (!defeitos.length) return []
  const lines = defeitos.map(
    ({ id, esperado, observado }) => `- \`${id}\` Esperado: ${esperado}. Observado: ${observado}.`,
  )
  return ['## Defeitos conhecidos', lines.join('\n')]
}

/** The rules that the suite protects and the tests of each one, for whoever maintains it. */
export function writeRules(suite: string, plan: Plan, tests: Tests) {
  const blocks = [
    '# Regras protegidas',
    'Gerado pela prova a partir de `tools/plano.json`. Não edite aqui.',
    ...plan.regras.flatMap((rule) => ruleSection(plan, tests, rule)),
    ...generalSection(plan, tests),
    ...defectSection(plan),
  ]
  writeFileSync(join(suite, RULES_FILE), blocks.filter(Boolean).join('\n\n') + '\n')
}
