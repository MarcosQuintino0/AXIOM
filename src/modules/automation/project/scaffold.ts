import { initialTools } from '../toolkit/index.js'
import { evidenceFiles } from './evidence-files.js'
import { API_RESPONSE_FIELD_PATH, helperRoot } from './helper-path.js'
import type { Profile } from './input.js'

const baseUrl = `/** Read the local laboratory origin before the runner performs any action. */
export function labBaseUrl(): string {
  const configured = process.env.QA_BASE_URL
  if (!configured) throw new Error('Set QA_BASE_URL to the authorized laboratory origin')
  const url = new URL(configured)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  const http = ['http:', 'https:'].includes(url.protocol)
  const originOnly = url.pathname === '/' && !url.search && !url.hash
  if (!local || !http || !originOnly || url.username || url.password) {
    throw new Error('QA_BASE_URL must be a local HTTP(S) origin without credentials')
  }
  return url.origin
}
`

const responseField = `/** Read only fields that the JSON response actually contains. */
export function responseField(body: unknown, path: readonly string[]): unknown {
  let field = body
  for (const key of path) {
    if (field === null || typeof field !== 'object' || !Object.hasOwn(field, key)) return undefined
    field = (field as Record<string, unknown>)[key]
  }
  return field
}
`

const playwrightConfig = `import { defineConfig } from '@playwright/test'

import { labBaseUrl } from './src/support/base-url.ts'

const results = process.env.QA_REHEARSAL === '1' ? 'tools/.qa-toolkit/test-results' : 'test-results'

export default defineConfig({
  outputDir: results + '/artifacts',
  testDir: 'tests',
  forbidOnly: true,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: results + '/results.json' }],
    ['./src/support/comparison-reporter.ts'],
  ],
  use: { baseURL: labBaseUrl() },
})
`

const cypressConfig = `import { defineConfig } from 'cypress'

import { labBaseUrl } from './src/support/base-url.ts'
import { configureComparison } from './src/support/comparison-node.ts'

const rehearsal = process.env.QA_REHEARSAL === '1'
const results = rehearsal ? 'tools/.qa-toolkit/test-results' : 'test-results'

export default defineConfig({
  ...(rehearsal && {
    downloadsFolder: results + '/downloads',
    screenshotsFolder: results + '/screenshots',
    videosFolder: results + '/videos',
  }),
  retries: 0,
  allowCypressEnv: false,
  reporter: 'junit',
  reporterOptions: { mochaFile: results + '/results-[hash].xml', toConsole: true },
  e2e: {
    baseUrl: labBaseUrl(),
    setupNodeEvents: configureComparison,
    specPattern: 'tests/**/*.cy.ts',
    supportFile: false,
    testIsolation: true,
  },
})
`

function apiConfig() {
  return playwrightConfig
    .replace(
      'import { labBaseUrl }',
      "import { projectIdentity } from './src/support/project-identity.ts'\nimport { labBaseUrl }",
    )
    .replace(
      "    ['list'],",
      "    ['list'],\n    ['./tools/core/api-capture-reporter.ts', { project: projectIdentity.project, product: projectIdentity.product }],",
    )
}

function json(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n'
}

function packageJson(profile: Profile, name: string) {
  const cypress = profile === 'cypress'
  const runner = cypress ? { cypress: '15.21.0' } : { '@playwright/test': '1.66.0' }
  return json({
    name,
    private: true,
    type: 'module',
    engines: { node: '>=24' },
    scripts: {
      lint: 'eslint .',
      typecheck: 'tsc --noEmit',
      test: cypress ? 'cypress run' : 'playwright test',
      check: 'npm run lint && npm run typecheck && npm test',
    },
    devDependencies: {
      ...runner,
      '@types/node': '^24.19.5',
      eslint: '^10.17.0',
      typescript: '^5.9.3',
      'typescript-eslint': '^8.75.0',
    },
  })
}

function tsconfig(profile: Profile) {
  return json({
    compilerOptions: {
      target: 'ES2024',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: true,
      types: profile === 'cypress' ? ['node', 'cypress'] : ['node'],
      allowImportingTsExtensions: true,
      noEmit: true,
    },
    include: ['*.config.ts', 'src/**/*.ts', 'tests/**/*.ts', 'tools/**/*.ts'],
  })
}

function readme(profile: Profile, name: string, product: string) {
  const prepare =
    profile === 'playwright'
      ? '\n2. Instale o Chromium com `npx playwright install chromium`.\n'
      : '\n'
  const reports = profile === 'cypress' ? 'results-[hash].xml' : 'results.json'
  return `# ${name}

Projeto de automação do produto \`${product}\`, perfil \`${profile}\`.

## Executar

1. Use Node.js 24, entre na raiz do projeto e execute \`npm install\`.${prepare}
Configure \`QA_BASE_URL\` com a origem do laboratório autorizado, por exemplo
\`$env:QA_BASE_URL = 'http://127.0.0.1:3000'\` no PowerShell. Prepare a versão
e os dados sintéticos documentados para o cenário. Use massa isolada para cada
caso que modifica dados. Restaure o estado inicial a cada repetição e
reserve dados distintos para execuções paralelas.${
    profile === 'api'
      ? ''
      : `

Em testes gerados que terminam em clique, um texto já presente pode esconder
um botão sem efeito. Se o resultado permanecer igual, a comparação fica
inconclusiva. Quando o mesmo texto for legítimo ou puder mudar em segundo
plano, verifique um sinal específico da operação. Uma consulta sem clique
final pode conferir o valor já exibido.`
  }

- \`npm run lint\` aplica os controles locais.
- \`npm run typecheck\` verifica os tipos.
- \`npm test\` executa a suíte.
- \`npm run check\` reúne os três comandos.

O resultado do executor fica em \`test-results/${reports}\`. Confira o ID e a
asserção central em \`tests/\`. A referência da regra e sua revisão ficam no
cabeçalho da spec. Uma falha na preparação ou no transporte pede diagnóstico
antes de atribuir o erro à regra do produto.

Em uma cópia de ensaio de atualização, use \`QA_REHEARSAL=1\` antes de executar
\`npm run check\` sem captura. Os resultados ficam em \`tools/.qa-toolkit/test-results/\` e
não alteram o inventário. Não use essa opção para uma execução normal.

Para adicionar cenários, gere e revise cada spec pelo QA Intelligence.
Edite configurações e extensões locais em \`tools/config/\` e \`tools/custom/\`.
A origem e a revisão dos arquivos oficiais ficam em \`tools/manifest.json\`.
`
}

const apiGuide = `
## Captura de API e restauração

Importe test de \`tools/core/api-capture.ts\` para comparações diretas. Antes de
executar, fixe QA_ORGANIZATION, QA_ENVIRONMENT, QA_TEST_REVISION, QA_DELIVERY
e QA_RUN. Configure QA_API_CAPTURE_REPORT com o nome de um arquivo JSON novo
em pasta existente dentro da suíte. Sem esse caminho não há captura. Evite
sobrescrever a lista de reporters na linha de comando.

Para criar massa use \`tools/core/api-data-index.ts\` com configuração em
\`tools/config/\` e adaptador revisado em \`tools/custom/\`. A presença dos
arquivos não autoriza SQL nem efetua limpeza por si. Registre intenção,
finalize em falha e exija observação externa da restauração.
`

/** Assemble a standalone project with a single executor and a project-local toolkit. */
export function scaffold(profile: Profile, name: string, product: string, withData = false) {
  const files: Record<string, string> = {
    ...evidenceFiles(profile, name, product),
    'package.json': packageJson(profile, name),
    'tsconfig.json': tsconfig(profile),
    'README.md': readme(profile, name, product) + (withData ? apiGuide : ''),
    '.gitignore':
      'node_modules/\ntest-results/\nplaywright-report/\ncypress/screenshots/\ncypress/videos/\n.env\n.qa-automation-writing\ntools/.qa-toolkit/\nqa-evidence/\n',
    '.gitattributes': 'tools/core/** text eol=lf\ntools/manifest.json text eol=lf\n',
    'eslint.config.mjs': `import tseslint from 'typescript-eslint'

import qaRules from './tools/core/eslint.config.mjs'

export default [
  { ignores: ['test-results/**', 'playwright-report/**', 'cypress/screenshots/**', 'cypress/videos/**'] },
  ...tseslint.configs.recommended,
  ...qaRules,
]
`,
    'src/support/base-url.ts': baseUrl,
    'tests/.gitkeep': '',
    'tools/config/.gitkeep': '',
    'tools/custom/.gitkeep': '',
  }
  if (profile === 'cypress') files['cypress.config.ts'] = cypressConfig
  else files['playwright.config.ts'] = withData ? apiConfig() : playwrightConfig
  if (profile === 'api') {
    files[API_RESPONSE_FIELD_PATH] = responseField
  } else files[helperRoot(profile) + '/.gitkeep'] = ''
  for (const [path, content] of Object.entries(initialTools(profile, withData))) {
    if (Object.hasOwn(files, path)) throw new Error('Scaffold path conflict: ' + path)
    files[path] = content
  }
  return files
}
