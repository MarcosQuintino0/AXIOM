# Auditoria de um projeto de automação

Use a auditoria para conferir a identidade da suíte, as specs planejadas,
as fontes de regra e os comprovantes de uma execução já realizada. Selecione
um projeto de QA autorizado com o marcador `.qa-automation-project.json`.
A CLI lê os arquivos locais e retorna JSON.

```sh
qa automation audit CAMINHO_DA_SUITE plano.json comprovante.json
```

O projeto pode ser selecionado por caminho absoluto ou relativo à raiz de QA.
O plano e o comprovante ficam sob essa raiz. Use caminhos relativos, sem
travessia nem links, dentro dos manifestos. Use JSON em UTF-8 com nomes
de campos únicos em cada objeto. Se o resultado de um caso tiver dois
campos `status`, a auditoria bloqueia o comprovante com `invalid-receipt`
(QA-25). Um plano com campos repetidos gera `invalid-plan` (QA-19).
Confira a origem da divergência e gere um arquivo sem ambiguidade.

## Projetos adotados

`qa automation adopt` prepara uma cópia de uma suíte existente. Na prévia,
`conflicts` lista os arquivos existentes que impedem instalar o toolkit,
inclusive arquivos que ocupam as pastas reservadas `tools/`, `tools/config/`,
`tools/core/` ou `tools/custom/`.

O campo `adoption.specRoot` do marcador registra a pasta de specs que
`standards check` e `audit` inventariam. A adoção usa `cypress/e2e/` para
Cypress, ou `tests/` quando só essa pasta contém specs Cypress entre as duas.
Para Playwright e API, a pasta inicial é `tests/`. Specs de projetos adotados
podem usar JavaScript ou TypeScript. Se o executor usa um caminho diferente,
ajuste apenas `adoption.specRoot` no marcador da cópia antes de montar o plano.
Por exemplo, use `"adoption": {"specRoot": "qa/flows"}` para o diretório
`qa/flows/`. Confirme a descoberta efetiva no executor. Sem specs legíveis ou
sem a declaração de um caso planejado, a auditoria bloqueia.

Para uma cópia adotada, inclua em `configs` o marcador da cópia, o
`package.json` e as configurações presentes do executor, do compilador e do
linter na raiz, além dos lockfiles existentes. Inclua os auxiliares em `src/`,
`tools/` e na pasta de specs e, em Cypress, também em `cypress/fixtures/`,
`cypress/support/` e `cypress/plugins/`. Use os caminhos e bytes reais, como
`cypress.config.js`. Inclua outros arquivos de configuração e auxiliares
usados pela execução. Os quatro controles do comprovante continuam
obrigatórios e devem refletir a execução da suíte adotada.

## Plano fixado antes da execução

Crie um documento JSON com `schema: 1` e os campos da tabela. Calcule
SHA-256 sobre os bytes de cada arquivo, incluindo as quebras de linha.
Repita o planejamento se qualquer arquivo vinculado mudar.

| Campo | Conteúdo |
| --- | --- |
| `project`, `product`, `profile` | Nome, produto e perfil do marcador. |
| `productVersion`, `testRevision` | Versão do produto e revisão da suíte declaradas para a execução. |
| `specs` | Lista exata de `{path, sha256}` das specs em `tests/` no projeto gerado ou na pasta do marcador da suíte adotada. |
| `configs` | Lista de `{path, sha256}` da configuração e dos arquivos auxiliares descritos abaixo. |
| `documents` | Lista opcional de `{path, sha256, kind}` com `rule` para fontes Markdown e `supplement` para complementos. |
| `cases` | Lista de `{id, spec, required, source}`. Use o ID literal do título, o caminho da spec, um booleano e o vínculo da regra. Pelo menos um caso deve ser obrigatório. |
| `exceptions` | Lista de `{id, owner, reason, expiresOn}` para casos opcionais. Quando não houver exceções, use `[]`. |

Em um projeto gerado, inclua em `configs` o `package.json`, `tsconfig.json`,
`eslint.config.mjs` e `playwright.config.ts` ou `cypress.config.ts`,
conforme o perfil. Inclua
`package-lock.json` se existir. Inclua também os arquivos auxiliares em
`src/`, `tools/` e `tests/`, com exceção das specs inventariadas,
`.gitkeep` e do diário `tools/.qa-toolkit/`. Registre outros arquivos
específicos da configuração nessa mesma lista.

Os caminhos de `specs`, `configs`, `cases[].spec` e `cases[].source.path`
são relativos à suíte. Em `source`, use `{path, anchor, sha256}` para um
documento Markdown de regra separado da implementação, dos testes e do
relatório de execução. O campo `anchor` contém o ID do título ou da âncora
HTML explícita. Por exemplo, `## Limite de gratuidade` fornece a âncora
`limite-de-gratuidade`. A spec precisa vincular o mesmo par no cabeçalho,
como em `// Source: "docs/frete.md#limite-de-gratuidade"`.

Em suítes com casos parametrizados, `cases[].spec` é a spec que registra o
caso. Os arquivos `dados/*.dados.ts` ficam na pasta de specs, portanto entram
em `configs` com hash. Mudar um item exige um novo plano.

### Escopo dos documentos

Cada fonte em `cases[].source` entra no inventário como `rule`. Use
`documents` para registrar outros documentos daquelas pastas e declarar
complementos em novas pastas. O caminho é relativo à suíte. Se repetir
uma fonte de caso em `documents`, use o mesmo caminho, hash e tipo `rule`.

A auditoria inventaria as pastas dos documentos declarados e suas subpastas.
Para uma fonte na raiz da suíte, a busca cobre apenas os arquivos da raiz.
A busca tem limite de 5.000 entradas e ignora caminhos ocultos, pastas de
dependências e saídas do executor. O README da suíte e seus arquivos de
configuração seguem os respectivos controles. Os complementos podem ser
Markdown, MDX, texto, reStructuredText, AsciiDoc, PDF, Word, OpenDocument,
HTML, JSON, YAML ou CSV. O plano pode omitir `documents` quando as fontes
dos casos forem o inventário completo das pastas.

A ausência ou duplicidade de uma configuração no inventário recebe QA-19.
Uma configuração declarada cujo conteúdo não corresponde ao plano recebe QA-25.
QA-19 cobre documentos omitidos, declarados com tipo incompatível ou com
hash divergente. Fonte de regra ausente ou sem a âncora exigida recebe QA-22.

A data da exceção usa `YYYY-MM-DD` e inclui o dia do vencimento em UTC.
Uma exclusão escrita na spec só pode corresponder à declaração de um
caso identificável. A exceção deve indicar aquele ID, o responsável e o
motivo. Toda exclusão de caso obrigatório bloqueia a auditoria. QA-29 indica
a causa de uma exceção inválida, vencida ou sem responsável ou motivo.

## Comprovante da mesma revisão

Guarde os comprovantes originais e produza um JSON com `schema: 1`, os cinco
campos de identidade do plano e `planSha256`, calculado sobre os bytes do
plano. Em `checks` inclua exatamente `configuration`, `types`, `lint` e
`execution`. Em cada entrada informe `{exitCode, artifact: {path, sha256}}`.
Cada controle requer um arquivo distinto sob a raiz de QA, com saída
sanitizada e conteúdo. Identifique a etapa no arquivo, inclusive quando o
comando terminar sem emitir saída. Use os códigos de saída reais.

QA-20 indica os campos de identidade do recibo que divergem do plano.
Uma divergência em `planSha256` aciona QA-19.

Em `results`, inclua exatamente uma entrada `{id, status}` para cada caso
planejado. Os estados aceitos são `passed`, `failed` e `skipped`. O
status `failed` bloqueia a auditoria. Todos os casos obrigatórios precisam
constar como `passed`. Um caso opcional ignorado com exceção vigente
aparece em `summary.exceptedSkips`. A conciliação de casos que faltam no plano,
nas declarações ou nos resultados usa a regra QA-13. Resultado desconhecido
ou de caso extra também aciona QA-13. Registrar como aprovado um caso
excluído na spec aciona QA-14.

## Exemplo local

O script abaixo cria uma fixture com um caso e quatro comprovantes
sintéticos. Salve o conteúdo como `exemplo-auditoria.mjs` em uma pasta
de QA vazia e execute `node exemplo-auditoria.mjs` nessa pasta.

```js
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

function save(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

function hash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

const identity = {
  project: 'loja-api',
  product: 'loja',
  profile: 'api',
  productVersion: '2.4.1',
  testRevision: 'suite-7',
}
const marker = { schema: 1, name: 'loja-api', product: 'loja', profile: 'api' }
const spec = 'tests/frete/gratuidade.spec.ts'
const rule = 'docs/frete.md'
const configs = {
  'package.json': { scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit', test: 'playwright test' } },
  'tsconfig.json': { compilerOptions: { strict: true } },
  'eslint.config.mjs': 'export default []\n',
  'playwright.config.ts': 'export default { forbidOnly: true }\n',
}
save('suite/.qa-automation-project.json', marker)
save('suite/README.md', '# Suíte de frete\n\nExecute `npm test`.\n')
save('suite/' + rule, '## Limite de gratuidade\n\nCompra de R$ 200 tem frete zero.\n')
save('suite/' + spec, [
  '// Scope: Cotação no limite',
  '// Limit: Consulta de frete',
  '// Source: "docs/frete.md#limite-de-gratuidade"',
  "import { test, expect } from '@playwright/test'",
  "test.describe('Cotação', () => {",
  "  test('Cota frete zero no limite [FRETE-01]', async ({ request }) => {",
  "    const quote = await request.get('/cotacao?total=200')",
  "    expect((await quote.json()).shipping).toBe(0)",
  '  })',
  '})',
].join('\n'))
for (const [path, value] of Object.entries(configs)) save('suite/' + path, value)
const suiteFile = (path) => ({ path, sha256: hash('suite/' + path) })

save('plano.json', {
  schema: 1,
  ...identity,
  specs: [suiteFile(spec)],
  configs: Object.keys(configs).map(suiteFile),
  cases: [{
    id: 'FRETE-01',
    spec,
    required: true,
    source: { ...suiteFile(rule), anchor: 'limite-de-gratuidade' },
  }],
  exceptions: [],
})

const checks = {}
for (const stage of ['configuration', 'types', 'lint', 'execution']) {
  const path = 'evidencias/' + stage + '.log'
  save(path, 'Fixture sintética · ' + stage + ' · exit 0\n')
  checks[stage] = { exitCode: 0, artifact: { path, sha256: hash(path) } }
}
save('comprovante.json', {
  schema: 1,
  ...identity,
  planSha256: hash('plano.json'),
  checks,
  results: [{ id: 'FRETE-01', status: 'passed' }],
})
```

Na mesma pasta de QA, execute `qa automation audit suite plano.json comprovante.json`.
A fixture retorna `review-pending` com um registro coerente em `summary.consistentPassRecords`.
Se alterar a spec mantendo o plano, a próxima auditoria retorna `blocked`
e registra `spec-hash-mismatch`.

## Decisão da auditoria

- `blocked` indica que pelo menos um controle encontrou uma violação.
  Consulte `findings` para ver regra, código e localização.
- `review-pending` indica que os arquivos e declarações passaram pelos
  controles aplicados. Confira `pendingReviews` para revisar as evidências
  originais, a independência da regra e a força da comparação.

A saída `evidenceOrigin: unverified` informa que a autoria do recibo e a origem
dos comprovantes exigem verificação independente. A contagem
`summary.consistentPassRecords` resume a coerência entre o plano, os resultados
declarados e os hashes. A completude das métricas do executor e a descoberta
de casos definidos por wrappers exigem conferência própria. Para avaliar
a eficácia de uma asserção, use os [controles de contraste](automacao-diagnostico.md).
Para decidir sobre o resultado do produto, confira a [entrega no mapa](automacao.md).
