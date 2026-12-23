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
- `testRevision` é declarada na captura. O gate não prova que ela corresponde
  aos arquivos cobertos pelo `digest`.
- O revisor responde pela ligação entre `target` e `subject`.
- A captura não guarda conteúdo de objetos e listas nem compara campo ausente.
  Um critério cujo único efeito é a ausência de um campo não passa com `--oracle`.
- A revisão do critério no catálogo e a da regra em `authority.json` não são
  comparadas entre si.
