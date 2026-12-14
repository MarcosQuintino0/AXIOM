import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { checkOutput } from '../../src/core/persistence/artifacts.js'
import { save } from '../../src/core/persistence/json.js'
import { arrayOf, isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { bytes, object, parseObject, source, text } from './files.js'

const instructions = `# Leitura independente

Registre o início em UTC e consulte apenas o guia fornecido. Em form.json
mantenha study e guideHash. Preencha reader com human ou agent e identity
com seu pseudônimo. Use apenas dados sintéticos. Indique em actions as
instruções literais, na ordem em que atuaria no produto. Ignore a navegação
do guia e o passo final de comparação. Registre a expectativa da regra em
expected e a observação relatada em observed, incluindo unidades. Se não
souber, deixe o valor nulo e explique em gaps.

Use questions, ambiguities e gaps para dúvidas, ambiguidades e informações
ausentes. Escreva uma frase por ocorrência ou mantenha a lista vazia.
Registre o fim em UTC. Use ISO 8601 com Z em startedAt e finishedAt.
Entregue o JSON antes de qualquer execução. Não procure outras fontes.
`

/** Parse the ordered operator reference or the recorded manual trace. */
export function steps(value: unknown, minimum: number) {
  check(
    arrayOf(value, isRecord) && value.length >= minimum && value.length <= 100,
    'Invalid step list',
  )
  return value.map((row) => ({ action: text(row.action), observation: text(row.observation) }))
}

function studies(root: string) {
  checkOutput(root, true)
  checkOutput(join(root, '.qa'), true)
  const dir = join(root, '.qa', 'guide-readings')
  checkOutput(dir, true)
  return dir
}

/** Freeze a private answer key before issuing a separate clean reader bundle. */
export function prepare(root: string, finding: string, file: string) {
  const input = object(root, file)
  check(input.synthetic === true, 'Declare synthetic laboratory data')
  const guideHash = text(input.guideHash)
  const { html, metadata } = source(root, finding, guideHash)
  const sequence = steps(input.steps, 1)
  check(sequence.at(-1)?.observation === metadata.observed, 'Final observation differs from report')
  const reference = {
    schema: 1,
    nonce: randomUUID(),
    issuedAt: new Date().toISOString(),
    ...metadata,
    author: text(input.author),
    steps: sequence,
  }
  const frozen = JSON.stringify(reference) + '\n'
  const study = digest(frozen)
  const parent = studies(root)
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  const dir = join(parent, study)
  mkdirSync(dir, { mode: 0o700 })
  writeFileSync(join(dir, 'reference.json'), frozen)
  const reader = join(dir, 'reader')
  mkdirSync(reader, { mode: 0o700 })
  writeFileSync(join(reader, 'guide.html'), html)
  writeFileSync(join(reader, 'instructions.md'), instructions)
  save(join(reader, 'form.json'), {
    study,
    guideHash,
    reader: '',
    identity: '',
    startedAt: null,
    finishedAt: null,
    actions: [],
    expected: null,
    observed: null,
    questions: [],
    ambiguities: [],
    gaps: [],
  })
  return { study, guideHash, reader }
}

/** Recheck the frozen key, original report and bytes issued to the reader before comparison. */
export function loadStudy(root: string, study: string) {
  check(/^[a-f0-9]{64}$/.test(study), 'Invalid study identifier')
  const dir = join(studies(root), study)
  const frozen = bytes(dir, 'reference.json')
  check(digest(frozen) === study, 'Changed reference')
  const input = parseObject(frozen)
  const guideHash = text(input.guideHash)
  const { metadata } = source(root, text(input.finding), guideHash)
  check(
    input.reportHash === metadata.reportHash &&
      digest(bytes(join(dir, 'reader'), 'guide.html')) === guideHash,
    'Changed issue or report',
  )
  return {
    dir,
    study,
    ...metadata,
    issuedAt: text(input.issuedAt),
    author: text(input.author),
    steps: steps(input.steps, 1),
  }
}

export type Study = ReturnType<typeof loadStudy>
