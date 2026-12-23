const captureHeader = `import { projectIdentity } from './tools/infra/project-identity.ts'
`

const captureReporter = `    [
      './tools/core/api-capture-reporter.ts',
      { project: projectIdentity.project, product: projectIdentity.product },
    ],
`

function playwrightConfig(withData: boolean) {
  return `import { defineConfig } from '@playwright/test'

import { labBaseUrl } from './src/suporte/base-url.ts'
${withData ? captureHeader : ''}
const resultados =
  process.env.QA_REHEARSAL === '1' ? 'tools/.qa-toolkit/test-results' : 'test-results'

export default defineConfig({
  outputDir: resultados + '/artifacts',
  testDir: 'tests',
  forbidOnly: true,
  retries: 0,
  reporter: [
    ['list'],
${withData ? captureReporter : ''}    ['json', { outputFile: resultados + '/results.json' }],
    ['./tools/infra/comparison-reporter.ts'],
  ],
  use: { baseURL: labBaseUrl() },
})
`
}

const directSpecs = `
## Escrever specs à mão

Importe \`test\` de \`src/suporte/teste.ts\`. A fixture \`conferir\` compara vários
campos de uma resposta. Use \`src/suporte/efeitos.ts\` para reler o registro antes
e depois de uma operação e \`src/suporte/exposicao.ts\` para procurar detalhes
internos em respostas de erro.

A captura só grava com \`QA_API_CAPTURE_REPORT\` (arquivo JSON novo dentro da
suíte), \`QA_ORGANIZATION\`, \`QA_ENVIRONMENT\`, \`QA_TEST_REVISION\`,
\`QA_DELIVERY\` e \`QA_RUN\` definidos. Não substitua os reporters na linha de
comando.

Para criar massa, use \`tools/core/api-data-index.ts\` com configuração em
\`tools/config/\` e adaptador revisado em \`tools/custom/\`.
`

function readme(name: string, product: string, withData: boolean) {
  return `# ${name}

Testes de API do produto \`${product}\`.

## O que cobre

Descreva aqui os domínios cobertos e o que fica de fora.

## Como rodar

1. Use Node.js 24 e execute \`npm install\` na raiz da suíte.
2. Defina \`QA_BASE_URL\` com a origem local do laboratório, por exemplo
   \`http://127.0.0.1:3000\`.
3. Execute \`npm run check\` (lint, tipos e testes).

Cada teste deve preparar os próprios dados sintéticos e desfazer o que criou,
para poder repetir e rodar em paralelo. O resultado fica em
\`test-results/results.json\`.

## Pastas

| Pasta | Conteúdo |
| --- | --- |
| \`tests/<domínio>/\` | Specs, uma por comportamento, com o esperado visível. |
| \`tests/<domínio>/dados/\` | Casos de uma spec parametrizada. |
| \`src/clientes/\` | Chamadas HTTP, sem regra de negócio. |
| \`src/suporte/\` | Apoios de autoria, origem local e leitura de campos. |
| \`src/compartilhado/\` | Referências geradas pelo catálogo e tipos comuns. |
| \`tools/infra/\` | Captura das comparações. Não mude na rotina. |
| \`tools/core/\` | Núcleo gerenciado. Não edite. |
| \`docs/\` | Documentação da API, das regras e da cobertura. |

## Regras e cobertura

O catálogo \`docs/regras.json\` (\`schema: 2\`) registra cada regra, sua fonte e
seus casos. Dele saem \`docs/REGRAS.md\` e \`docs/COBERTURA.md\`, gerados por
\`qa automation rules render\`. Crie o catálogo quando houver a primeira regra
aprovada.
${withData ? directSpecs : ''}`
}

/** Supply the files that differ from a current Portuguese suite; the rest is shared. */
export function v3Files(name: string, product: string, withData: boolean) {
  return {
    'README.md': readme(name, product, withData),
    'playwright.config.ts': playwrightConfig(withData),
    'src/compartilhado/.gitkeep': '',
  }
}
