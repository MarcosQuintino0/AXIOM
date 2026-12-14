import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { main } from '../../src/cli.js'
import { version } from '../../src/cli/documentation.js'
import { save } from '../../src/core/persistence/json.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import {
  browserStep,
  caseHash,
  expected,
  fixtureVersion,
  observed,
  reference,
  withLab,
} from './lab.js'

const steps = [
  {
    title: 'Inicie um comprovante',
    kind: 'button',
    at: 1,
    target: 'Nova simulação',
    instruction: 'Clique em “Nova simulação”.',
    expected: 'A tela exibe o campo Quantidade vazio.',
  },
  {
    title: 'Informe as unidades',
    kind: 'field',
    at: 2,
    target: 'Quantidade',
    instruction: 'Digite 2 no campo “Quantidade”.',
    fields: [['Quantidade', '2']],
    expected: 'O campo mostra 2.',
  },
  {
    title: 'Calcule o preço',
    kind: 'button',
    at: 3,
    target: 'Calcular',
    instruction: 'Clique em “Calcular”.',
    expected: 'O comprovante exibe o total.',
  },
  {
    title: 'Leia o valor',
    kind: 'read',
    at: 4,
    target: 'Total',
    instruction: 'Leia o campo “Total” e compare com a regra do serviço.',
    expected,
  },
]
const statement = {
  hypothesis: 'A taxa fixa incide uma vez por serviço.',
  expected,
  source: 'QA-23',
  alternative: 'A taxa pode estar incluída no preço de cada unidade.',
}
const finding = {
  ...statement,
  run: 'E1',
  title: 'Taxa fixa de serviço cobrada em duplicidade',
  observed,
  steps: 'Simule o comprovante para duas unidades e confira o total.',
  impact: 'O preço exibido excede o valor contratado.',
  guide: {
    setup:
      'Comece na tela inicial do laboratório Comprovante de serviço, sem simulação em andamento.',
    rule: 'Cada unidade custa 100 centavos. A taxa fixa de 20 centavos é cobrada uma vez por serviço.',
    steps,
  },
}

async function generate(root: string, url: string) {
  save(join(root, 'mission.json'), {
    mode: 'explore',
    prompt: 'Conferir taxa única',
    version: fixtureVersion,
    environment: 'lab',
    authorized: true,
    url,
  })
  const plan = join(root, 'plan.json')
  save(plan, {
    ...statement,
    steps: [
      ...reference.map(browserStep),
      {
        action: 'assert',
        actual: { target: { label: 'Total' } },
        operator: 'equals',
        expected,
      },
    ],
  })
  const result = await main(root, ['run', plan])
  const { error } = result
  requireThat(
    result.status === 'failed' &&
      isRecord(error) &&
      error.step === reference.length + 1 &&
      error.actual === observed &&
      error.expected === expected,
    'The laboratory did not reproduce the reference discrepancy',
  )
  const report = join(root, 'report.json')
  save(report, {
    summary: finding.title,
    limitations: ['Caso sintético de desenvolvimento.'],
    discarded: [],
    findings: [finding],
  })
  const { guides } = await main(root, ['close', report])
  requireThat(guides[0], 'The report did not produce a guide')
  return readFileSync(guides[0])
}

const instructions = `# Leitura independente

Registre o início em UTC antes de abrir guide.html e o fim após preencher a resposta.
Use somente este guia. Indique as ações que faria no produto, na ordem, com os
rótulos literais. Ignore os controles de navegação e de validação do próprio guia.
A aplicação será executada depois, em uma sessão nova. Não procure outros arquivos.

Use uma cópia de form.json. Informe reader como agent ou human e identity como
modelo e esforço ou um pseudônimo sem dados pessoais. Em actions use objetos
com action e label. Use click para botão, read para leitura e fill para
preenchimento. Só fill inclui value em texto. Use os rótulos visíveis sem seletores.
Em expected e observed informe o valor completo pela regra e o da investigação,
incluindo a unidade. Se o guia não permitir responder, deixe o campo nulo e
registre o que faltou. Deixe actions vazio se não puder indicar ações.

Registre dúvidas em questions, ambiguidades em ambiguities e lacunas em gaps,
uma frase por item. Use listas vazias quando não houver ocorrências.
Use ISO 8601 com Z em startedAt e finishedAt ou mantenha ambos nulos se o
tempo não puder ser medido. Entregue uma única resposta em JSON.
`

/** Keep the actual issued guide apart from the recorded investigation and the answer key. */
export async function prepareStudy(parent: string) {
  mkdirSync(parent, { recursive: true })
  const root = mkdtempSync(join(parent, 'case-'))
  const study = basename(root)
  const html = await withLab((url) => generate(root, url))
  const reader = join(root, 'reader')
  mkdirSync(reader)
  const guideHash = digest(html)
  const metadata = {
    schema: 1,
    study,
    toolVersion: version(),
    fixtureVersion,
    caseHash,
    guideHash,
    preparedAt: new Date().toISOString(),
  }
  save(join(root, 'study.json'), metadata)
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
  return { ...metadata, reader }
}
