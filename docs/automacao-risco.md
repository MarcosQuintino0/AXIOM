# Planejamento por risco

Use antes de escrever casos, para saber que famílias de teste cada operação
pede, o que falta e o que revisar primeiro. Os comandos apenas leem JSON local e
devolvem JSON. Eles não executam testes.

```text
qa automation risk plan operacoes.json [--previous anterior.json]
qa automation risk pairwise modelo.json
qa automation risk candidates campos.json
```

O planejamento por campo (ausência, nulo, tipo, limites e valores de lista)
está em [candidatos por campo](automacao-candidatos.md).

## Operações

```json
{
  "schema": 1,
  "operations": [
    {
      "id": "consultar-preco",
      "method": "GET",
      "risk": "low",
      "traits": [],
      "rules": [{ "code": "P-01", "revision": "2" }],
      "covered": [{ "family": "contract", "cases": ["P-01-OK"] }]
    },
    {
      "id": "criar-pedido",
      "method": "POST",
      "risk": "high",
      "traits": ["writes", "calculation"],
      "rules": [{ "code": "P-04", "revision": "3" }],
      "dependsOn": ["consultar-preco"],
      "effects": [{ "id": "pedido-gravado", "required": true, "proof": "GET do pedido" }],
      "uncertainties": ["O total considera frete?"],
      "sources": [{ "path": "docs/contrato.md", "revision": "3" }]
    }
  ]
}
```

Cada operação exige `id`, `kind` ou `method`, `risk` (`high`, `medium`, `low`),
`traits` e `rules`. São opcionais `dependsOn`, `effects`, `exceptions`,
`uncertainties`, `covered`, `notApplicable` (`family` e `reason`) e `sources`
(`path` ou `reference`, com `revision`). Um efeito aceita `proof` e `family`
(padrão `persistence`).

## Características e famílias

`contract` vale para toda operação. A coluna "Obrigatória" indica o menor risco
em que a família é exigida. Abaixo dele ela é apenas recomendada. O risco não
define quantidade de casos.

| Família | Rótulo | Obrigatória | Características | Prova mínima |
| --- | --- | --- | --- | --- |
| `contract` | Contrato | low | todas | Status, formato e campos conforme a regra |
| `nulls` | Nulos e ausências | medium | `optional-or-nullable` | Ausente, nulo e vazio |
| `boundaries` | Fronteiras | medium | `numeric-input`, `bounded-range`, `rounding` | No limite, antes e depois |
| `partitions` | Partições de valores | medium | `numeric-input`, `enum-or-format`, `bounded-range`, `pagination-or-filter` | Um representante por classe |
| `calculation` | Cálculo | low | `calculation`, `rounding` | Valor exato derivado da regra |
| `error-precedence` | Erros e precedência | medium | `multiple-errors` | Dois erros juntos |
| `persistence` | Persistência | low | `writes`, `deletes` | GET novo da entidade e de um vizinho |
| `rejection-no-effect` | Recusa sem efeito | low | `writes`, `deletes`, `stateful` | Estado antes e depois |
| `concurrency` | Concorrência | medium | `concurrent` | Ações simultâneas e estado final |
| `states` | Estados | medium | `stateful` | Transição permitida e proibida |
| `idempotency` | Idempotência | medium | `repeatable` | Repetição e efeito acumulado |
| `async` | Assíncrono | medium | `asynchronous` | Condição observável de sucesso e falha |
| `time` | Tempo | medium | `date-or-timezone` | Virada de dia, fuso, data inválida |
| `isolation` | Isolamento | low | `multi-tenant` | Outro dono não lê nem altera |
| `roles` | Perfis | low | `roles` | Perfil permitido e recusado |
| `properties` | Propriedades | high | `numeric-input`, `calculation` | Invariante sobre várias entradas |
| `metamorphic` | Metamórficos | high | `calculation`, `pagination-or-filter` | Relação entre execuções |
| `compatibility` | Compatibilidade | medium | `versioned-contract` | Cliente anterior atendido |
| `recovery` | Recuperação | high | `recoverable-failure` | Falha, nova tentativa, consistência |
| `cleanup` | Limpeza | low | `creates-data` | Massa removida e conferida |

## Como ler o resultado

- Situações: `covered` (há casos **declarados**, a ferramenta não os prova),
  `missing`, `justified` e `recommended`.
- `notApplicable` numa família obrigatória continua `missing` e recebe
  `review: contested-justification`.
- `gaps` lista famílias ausentes, efeitos obrigatórios sem `proof` ou sem a
  família coberta, e dependências desconhecidas (que bloqueiam o plano).
- `questions` repete as incertezas abertas.
- `queue` ordena por risco, lacunas, incertezas, efeitos obrigatórios e `id`.
- `dictionary` traz rótulos, provas e motivos uma única vez.

## Contexto e reuso

`context` lista o que o autor ou revisor precisa ler: regras com revisão,
fontes, exceções, incertezas, efeitos e dependências diretas e transitivas.
Nada é cortado. Ciclos são aceitos.

Salve a saída e passe-a em `--previous` na próxima rodada. Cada operação recebe
`new`, `unchanged` ou `review-again`, com os campos ou dependências que mudaram
(`changed`) e os impedimentos (`blockedBy`). Lacuna, incerteza ou dependência em
aberto impedem `unchanged`. Operações removidas aparecem em `findings`.
`unchanged` permite reaproveitar o planejamento. Não dispensa executar testes
nem revisar evidências.

## Combinações de pares

```json
{
  "schema": 1,
  "parameters": [
    { "name": "cliente", "values": ["comum", "vip"] },
    { "name": "cupom", "values": [null, "DEZ"] },
    { "name": "itens", "values": [1, 50] }
  ],
  "constraints": [
    { "if": { "cliente": "vip" }, "not": { "cupom": "DEZ" }, "reason": "P-07" }
  ],
  "critical": [
    { "values": { "cliente": "vip", "cupom": null, "itens": 50 }, "reason": "P-09" }
  ]
}
```

Uma restrição proíbe o caso que satisfaz `if` e `not` ao mesmo tempo. Os tipos
são preservados: `1` e `"1"` são valores diferentes.

- `infeasible`: nenhuma combinação completa válida contém o par.
- `unresolved`: o limite de busca acabou antes da resposta.
- `uncovered`: o par ficou fora por causa de `maxCases`.
- `complete` é `false` se houver `uncovered` ou `unresolved`.

Pares não substituem regras de três ou mais fatores. Declare essas combinações
em `critical`. O resultado esperado de cada caso vem da regra.

## Limites

Até 12 parâmetros com 20 valores cada, 100 restrições, 100 combinações críticas
e `maxCases` de 1 a 10000. Cada lista das operações aceita até 200 itens. O
conjunto gerado é pequeno, mas não é garantidamente o menor possível.
