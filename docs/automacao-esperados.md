# Conferência dos valores esperados

`qa automation oracle` confere se cada valor esperado vem de uma regra aprovada
e passou por revisão independente. Ela só lê arquivos.

## Fluxo

1. O responsável pela regra mantém `authority.json`.
2. O autor escreve os esperados em `manifest.json` antes de ver resultados.
3. Outra pessoa roda `oracle digest`, confere e preenche `reviews.json`.
4. O operador roda `oracle seal` e guarda o selo fora do alcance do autor.
5. A suíte é executada. O autor pode anotar `observed`.
6. O operador roda `oracle check` ou o gate com o selo guardado.
7. Cada pendência volta para quem pode resolvê-la.

## Comandos

```text
qa automation oracle digest pedido.json
qa automation oracle seal pedido.json
qa automation oracle check pedido.json --seal qo1-...
qa automation gate catalogo.json escopo.json --plan plano.json --oracle pedido.json --seal qo1-...
qa automation api gate ... --plan plano.json --cleanup recibos.json --oracle pedido.json --seal qo1-...
```

`--oracle` vem logo depois de `--plan` e `--cleanup`. Sem ele, o gate não muda.

## Arquivos

`manifest`, `authority`, `reviews`, `baseline` e `source.path` são relativos à
raiz do QA. `spec` e `files` são relativos a `project`.

### `pedido.json`

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "playwright",
  "manifest": "manifest.json",
  "authority": "authority.json",
  "reviews": "reviews.json"
}
```

Opcionais: `baseline` (manifesto anterior preservado), `profile` e `specRoot`.

### `manifest.json`

```json
{
  "schema": 1,
  "author": "autor",
  "assertions": [
    {
      "id": "A1",
      "criterion": "R1",
      "case": "P-01",
      "spec": "tests/precos/total.spec.ts",
      "files": ["src/clientes/precos.ts"],
      "rule": { "id": "P-04", "revision": "3" },
      "expectation": "total",
      "target": "body.total",
      "purpose": "acceptance",
      "origin": "approved-rule",
      "comparison": { "operator": "equals" },
      "expected": "10.01"
    }
  ]
}
```

- `purpose`: `acceptance` ou `characterization`.
- `origin`: `approved-rule`, `observation`, `inference` ou `implementation`.
- `observed` guarda o valor visto. Use `observedAbsent: true` se o campo faltou.
- `condition` distingue situações diferentes do mesmo alvo.

| Operador | `expected` |
| --- | --- |
| `equals` | um valor, com o tipo certo (`"10"` difere de `10`) |
| `one-of` | lista de valores |
| `range` | `{ "min": "1", "max": "5" }`, limites incluídos |
| `tolerance` | valor central; `comparison.tolerance` dá a distância |
| `present`, `absent` | não informar |

### `authority.json`

```json
{
  "schema": 1,
  "rules": [
    {
      "id": "P-04",
      "revision": "3",
      "criterion": "R1",
      "status": "approved",
      "approvedBy": "responsavel",
      "source": { "reference": "Contrato de preços, revisão 3" },
      "expectations": [
        {
          "id": "total",
          "target": "body.total",
          "outcome": {
            "calculation": {
              "premises": { "preco": "3.335", "quantidade": "3" },
              "result": "string",
              "formula": {
                "op": "multiply",
                "args": [
                  { "op": "round", "arg": { "premise": "preco" }, "scale": 2, "mode": "half-up" },
                  { "premise": "quantidade" }
                ]
              }
            }
          }
        }
      ]
    }
  ]
}
```

Este cálculo resulta em `"10.02"`, então o manifesto acima seria rejeitado.

- `criterion`: único critério que a regra autoriza. Sem o campo, vale o `id` da
  regra. É ele que o gate compara com o escopo.
- `status`: `approved`, `superseded` ou `draft`.
- `source` aceita `path` com `sha256` para conferir o documento.
- `outcome` tem uma só forma: `equals`, `oneOf`, `range`, `presence` ou
  `calculation`.
- Cálculo: `add`, `subtract`, `multiply`, `divide` e `round`. Os modos são
  `half-up`, `half-even`, `down` (rumo ao zero) e `up` (contra o zero).
- A conta é exata. Divisão por zero e resultado sem forma decimal são erros.
- Use texto decimal para números que perderiam precisão na leitura do JSON
  ou inteiros fora da faixa segura. A conferência preserva o tipo do valor.

### `reviews.json`

```json
{
  "schema": 1,
  "reviews": [
    {
      "assertion": "A1",
      "reviewer": "revisor",
      "decision": "approve",
      "digest": "copie o valor de oracle digest",
      "reason": "Confere com o contrato",
      "execution": {
        "project": "precos-api",
        "testRevision": "suite-7",
        "subject": { "stage": "api", "target": "response", "field": "total" }
      }
    }
  ],
  "initial": { "reviewer": "revisor", "reason": "Primeiro conjunto revisado" }
}
```

O `digest` cobre o autor declarado, a asserção, a regra, a expectativa e o conteúdo de `spec` e
`files`. O arquivo de dados de um caso parametrizado entra sozinho. Qualquer
edição posterior vence a revisão. `observed` fica de fora.

`execution` é obrigatório para o gate e opcional em `oracle check`. Quem preenche
é o revisor, antes da execução, e o selo cobre esses dados:

- `project`: nome lógico do projeto na captura (`scope.project`). Não é a pasta
  `project` do pedido.
- `testRevision`: revisão do teste na captura (`scope.testRevision`).
- `subject`: observação da captura que corresponde ao `target` da asserção.

Com `baseline`, cada mudança precisa de uma entrada em `changes`:

```json
{
  "assertion": "A1",
  "kind": "changed",
  "reviewer": "revisor",
  "reason": "O teste antigo contradizia a regra"
}
```

`kind` é `removed`, `changed` ou `relaxed`. Se a revisão da regra mudou,
informe `ruleRevision` com a nova.

## Vínculo com a execução

Sem este vínculo, o gate não sabe se os arquivos e as comparações revisados são
os que rodaram. O revisor pode fixar isso no campo opcional `pins` de
`reviews.json`. O selo cobre o arquivo inteiro. Mudar `pins` depois da selagem
gera `seal-mismatch`.

### O que o revisor fixa

```json
{
  "schema": 1,
  "reviews": [
    {
      "assertion": "A1",
      "reviewer": "revisor",
      "decision": "approve",
      "digest": "copie o valor de oracle digest",
      "reason": "Confere com o contrato",
      "execution": {
        "project": "precos-api",
        "testRevision": "suite-7",
        "subject": { "stage": "api", "target": "response", "field": "total" }
      }
    }
  ],
  "initial": { "reviewer": "revisor", "reason": "Primeiro conjunto revisado" },
  "pins": {
    "files": [
      { "path": "tests/precos/total.spec.ts", "sha256": "...", "role": "spec" },
      { "path": "src/suporte/teste.ts", "sha256": "...", "role": "helper" },
      { "path": "playwright.config.ts", "sha256": "...", "role": "config" },
      { "path": "regras/precos.md", "sha256": "...", "role": "rule" }
    ],
    "comparisons": [
      {
        "assertion": "A1",
        "subject": { "stage": "api", "target": "response", "field": "total" },
        "matcher": "equals"
      }
    ]
  }
}
```

- `files`: o SHA-256 de cada arquivo. `role` é `spec`, `helper`, `fixture`,
  `config` ou `rule`. Arquivos `rule` são relativos à raiz do QA. Os demais são
  relativos a `project`. Liste **todos** os arquivos que a execução carrega,
  inclusive os de `tools/core/`.
- `comparisons`: comparações obrigatórias. A asserção dá o caso. `subject` dá a
  etapa, o alvo e o campo. `matcher` é `equals`, `present` ou `absent`.
- `captures` (opcional): `[{ "path": "qa/captura.json", "sha256": "..." }]`.
  Só serve quando a revisão é feita depois da execução.

O reporter de arquivos compara o inventário estático no início e no fim. Lê a sintaxe com TypeScript, ignora comentários e marca chamadas dinâmicas a `import` ou `require` como incompletas. O inventário descreve dependências alcançáveis e não atesta cada instrução executada. Mantenha o executor e o selo separados da autoria. O gate confere também a organização, o produto, o ambiente e o perfil da captura contra o contraste.

### O que o pedido informa depois da execução

```json
{
  "schema": 1,
  "project": "suite",
  "manifest": "manifest.json",
  "authority": "authority.json",
  "reviews": "reviews.json",
  "captures": ["qa/captura.json"],
  "executedFiles": ["qa/arquivos.json"]
}
```

`captures` são os relatórios do
[reporter de captura](automacao-api-captura.md). `executedFiles` vem do reporter
`src/suporte/executed-files.ts`. Os caminhos são relativos à raiz do QA. O selo
não cobre o pedido nem essas evidências.

Para gerar a lista de arquivos, acrescente o reporter à configuração. Depois
defina `QA_EXECUTED_FILES_REPORT` com um arquivo novo, além de
`QA_TEST_REVISION`, `QA_DELIVERY` e `QA_RUN`:

```ts
reporter: [
  ['./tools/core/api-capture-reporter.ts', { project: 'precos-api', product: 'precos' }],
  ['./src/suporte/executed-files.ts', { project: 'precos-api' }],
],
```

O resultado tem esta forma:

```json
{
  "schema": 1,
  "project": "precos-api",
  "testRevision": "suite-7",
  "delivery": "token-da-entrega",
  "run": "execucao-1",
  "complete": true,
  "files": [{ "path": "tests/precos/total.spec.ts", "sha256": "..." }]
}
```

### O que o gate bloqueia

Mesmo com todos os testes verdes:

| Código | Motivo |
| --- | --- |
| `reviewed-file-changed`, `reviewed-file-unavailable` | O arquivo mudou ou sumiu depois da revisão |
| `executed-file-differs` | Rodou um conteúdo diferente do revisado |
| `unreviewed-file-executed` | Rodou um arquivo que ninguém revisou |
| `reviewed-file-not-executed` | Spec, apoio ou configuração revisados não rodaram |
| `files-missing`, `files-duplicated`, `files-incomplete` | Falta a lista, há duas, ou ela não está completa |
| `comparison-omitted` | A comparação obrigatória não rodou |
| `comparison-moved` | Rodou em outra etapa ou alvo |
| `comparison-weakened` | O esperado ou o tipo de prova é mais fraco |
| `comparison-failed`, `comparison-duplicated` | Não conferiu, ou há mais de uma leitura |
| `pinned-assertion-unreviewed` | O pin cita uma asserção não aceita |
| `capture-missing`, `capture-duplicated`, `capture-not-passed` | Sem captura única e completa da tentativa |
| `capture-pin-mismatch` | A captura difere da que o selo fixou |
| `evidence-foreign` | Evidência de outra execução, revisão ou entrega |
| `evidence-not-pinned` | O pedido traz evidência que nenhum pin exige |

Entradas repetidas em `pins` ou na lista de arquivos são erro de leitura. Dado
ausente nunca conta como aprovação.

O resultado traz `link`, com `files`, `comparisons` e `captures`, e as frases do
que ficou sem vínculo. Sem `pins`, o resultado aprovado continua o mesmo, e
`link` informa `not-linked`. No `oracle check` os arquivos fixados são
conferidos no disco, e o vínculo aparece como `pinned`. Só o gate confere a
execução.

### Prova de ausência

Uma comparação comum não prova que um campo faltou. Use uma destas provas:

- `ausentes` em `conferirCampos`, que publica `campo (presente)` com `false`;
- `checkFieldState` de `src/suporte/field-state.ts`, que publica
  `campo (estado)` com `absent`, `null` ou `value`.

```ts
checkFieldState(capture, {
  criterion: 'cliente.sem-cpf',
  stage: 'api',
  target: 'response',
  path: 'cliente.cpf',
  body,
  expected: 'absent',
})
```

A leitura é `unreadable` quando o pai falta ou não é objeto nem lista, quando o
corpo não foi interpretado ou quando um getter falha. Ela nunca prova ausência.
`null` não é ausência. Só contam propriedades próprias. Nenhum conteúdo é
guardado. No pin, o `field` é o nome puro (`cliente.cpf`) e o `matcher` é
`absent`. No `subject` de `execution`, use o nome publicado, com o sufixo.

## Resultado

Cada asserção recebe `accepted`, `clarify`, `investigate`, `characterization`
ou `rejected`. `passed` exige selo válido, nenhum bloqueio, ao menos uma
`accepted` e o restante `accepted` ou `characterization`. Caracterização não
conta como aceite nem como cobertura da regra. Ela dispensa regra, exceto se uma
regra aprovada já define o mesmo alvo e condição. Sem `baseline`, também exige
`initial`.

No gate, cada tentativa obrigatória do escopo precisa de uma asserção `accepted`
do mesmo critério, caso, projeto e revisão do teste. O `subject` do parecer deve
ser o efeito comparado no contraste revisado. O gate então confere:

- o esperado que o teste executou e o valor capturado contra a asserção;
- `observed`, se declarado, contra o valor capturado. Vale sempre a captura.

Sem contraste revisado (`review` no escopo) ou sem `execution`, o gate com
`--oracle` bloqueia. O texto livre do catálogo não é comparado e aparece como
`catalogValue: "unlinked"`.

## Códigos

| Código | Como resolver |
| --- | --- |
| `expected-from-observation` | Obter a regra aprovada ou declarar caracterização |
| `declared-characterization` | Nada; não vale como aceite |
| `inferred-expectation` | Pedir que o responsável aprove a regra |
| `missing-rule`, `rule-revision-mismatch` | Corrigir a referência ou registrar a regra |
| `draft-rule`, `superseded-rule` | Usar a revisão aprovada vigente |
| `source-changed` | O responsável confere o documento e atualiza o hash |
| `conflicting-rules` | O responsável decide qual regra vale |
| `self-approved-rule` | Outra pessoa aprova a regra |
| `criterion-mismatch` | Usar o critério autorizado ou pedir que o responsável o declare na regra |
| `beyond-rule` | Completar a regra ou retirar a afirmação |
| `narrower-than-rule` | Aceitar as alternativas aprovadas |
| `weaker-than-rule`, `different-from-rule` | Ajustar a comparação à regra |
| `product-divergence` | Investigar o produto; não trocar o esperado |
| `case-not-found`, `case-excluded` | Corrigir o ID ou reativar o caso |
| `case-ambiguous` | Reservar um ID único para cada caso da suíte |
| `spec-unreadable`, `file-unavailable` | Corrigir o arquivo ou o caminho |
| `unreviewed`, `stale-review` | Pedir nova revisão |
| `self-approval`, `missing-initial-review` | Usar um revisor independente |
| `review-rejected` | Atender ao motivo do revisor |
| `unjustified-removal`, `unjustified-change`, `unjustified-relaxation` | Restaurar ou justificar em `changes` |
| `expected-changed-without-revision` | Restaurar ou obter nova revisão da regra |
| `corrected-to-authority`, `justified-change` | Aviso; nada a fazer |
| `unasserted-expectation` | Aviso; cobrir a expectativa ou explicar a lacuna |
| `orphan-review` | Restaurar a asserção revisada. Se a retirada é legítima, o revisor a justifica e retira o parecer |
| `seal-mismatch` | O operador confere o que mudou e sela de novo |
| `missing-execution` | Incluir a tentativa no contraste revisado |
| `execution-not-reviewed` | Pedir parecer para este caso, projeto e revisão |
| `effect-not-reviewed` | Revisar a asserção do efeito que o contraste compara |
| `captured-expected-mismatch` | Alinhar o esperado do teste executado à regra |
| `captured-divergence` | Investigar o produto; não trocar o esperado |
| `observed-mismatch` | Corrigir ou retirar `observed` |
| `not-captured` | Aceite bloqueado até a captura conter um valor único para o `subject` revisado |

## Limites

- Não interpreta texto nem o código do teste.
- Não autentica pessoas. Nomes são apenas declarados.
- O selo garante integridade desde a selagem, não quem aprovou.
- Só confere o que foi declarado no manifesto.
- Um arquivo fora de `files` pode mudar sem vencer a revisão.
- Em `oracle check`, `observed` é só a palavra do autor. O gate o compara com a
  captura quando ela tem o `subject`.
- `testRevision` é declarada na captura. Sem `pins.files`, o gate não prova que
  ela corresponde aos arquivos cobertos pelo `digest`.
- O selo prova que o material não mudou desde a selagem. Não prova quem o
  escreveu. Capturas e listas de arquivos são declaradas por quem executou.
- A lista de arquivos segue apenas imports estáticos das specs e da
  configuração. Não vê arquivos lidos com `fs`, reporters citados por texto nem
  pacotes instalados. Fixe massas como `fixture`, que é conferida no disco.
  Import que não se resolve, como um apelido de `tsconfig`, deixa a lista
  incompleta.
- A captura não diz o projeto nativo do Playwright ao gate. Duas tentativas do
  mesmo caso em projetos diferentes bloqueiam como `capture-duplicated`.
- O revisor responde pela ligação entre `target` e `subject`.
- A captura não guarda conteúdo de objetos e listas. Um critério cujo único
  efeito é a ausência de um campo só passa com `--oracle` quando há `pins` e uma
  [prova de ausência](#prova-de-ausência).
- A revisão do critério no catálogo e a da regra em `authority.json` não são
  comparadas entre si.
