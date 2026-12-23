# Consumo por etapa

O comando soma os recibos de consumo de uma rodada de automação. Ele lê um JSON
local, não acessa a rede e não executa a suíte. A mesma entrada gera sempre a
mesma saída.

```powershell
qa automation api consumption consumo.json
```

O caminho fica dentro da pasta informada em `--root`.

## Entrada

```json
{
  "schema": 1,
  "expected": { "stages": ["planejamento", "autoria"], "agents": ["agente-c"] },
  "acceptedProofs": [
    { "requirement": "C4", "revision": "3", "review": "pareceres/c4.json" }
  ],
  "receipts": [
    {
      "id": "r1",
      "stage": "autoria",
      "agent": "agente-c",
      "attempt": 1,
      "kind": "work",
      "outcome": "failed",
      "criteria": ["C4"],
      "model": "modelo-a",
      "effort": "medium",
      "tokens": { "uncachedInput": 900, "cacheRead": 4000, "cacheWrite": 200, "output": 700 },
      "durationMs": 42000,
      "startedAt": "2026-12-23T12:00:00.000Z",
      "cost": { "amount": "0.0412", "currency": "USD", "origin": "reported" },
      "evidence": "artifacts/r1.json"
    }
  ]
}
```

| Campo | Regra |
| --- | --- |
| `schema` | Sempre `1`. |
| `expected` | Opcional. Listas `stages` e `agents` que precisam ter recibo. |
| `acceptedProofs` | Opcional. Cada prova aceita tem `requirement`, `revision` e `review`. O par `requirement` e `revision` não se repete. |
| `receipts` | Lista obrigatória, com até 5000 itens. |

Cada recibo:

| Campo | Regra |
| --- | --- |
| `id`, `stage`, `agent` | Obrigatórios. |
| `attempt` | Inteiro a partir de 1. |
| `kind` | `work`, `correction`, `retry` ou `review`. |
| `outcome` | `ok`, `failed`, `cancelled` ou `unknown`. |
| `evidence` | Obrigatório. Referência da evidência, sem o conteúdo. |
| `criteria` | Opcional. Até 100 IDs sem repetição. |
| `model`, `effort` | Opcionais. |
| `tokens` | Opcional. Inteiros em `uncachedInput`, `cacheRead`, `cacheWrite`, `output` e `total`. |
| `durationMs`, `startedAt` | Opcionais. `startedAt` em UTC, como no exemplo. |
| `cost` | Opcional. `amount` é texto decimal com até 9 casas. `currency` tem três letras maiúsculas. `origin` é `measured`, `reported` ou `estimated`. |

Campo ausente ou `null` significa não medido. Zero significa medido e igual a zero.

Se os quatro campos de tokens e `total` vierem juntos, `total` precisa ser igual
à soma. Sem `total`, ele é a soma quando os quatro campos existem. Só `total`
também vale.

IDs, etapas, agentes, modelos e referências não aceitam espaços. Use letras,
números e `. _ - : / @ #`, até 200 caracteres. Não há campo para prompt ou
mensagem. Um campo desconhecido recusa o arquivo. Não coloque segredos: o
formato restringe o texto, mas não reconhece todo segredo.

## Saída

```text
schemaVersion, kind: "automation-consumption"
receipts            número de recibos únicos
deduplicated        IDs repetidos com conteúdo idêntico, contados uma vez
complete            false sem recibos, ou se faltar o total de tokens, a duração,
                    o custo de algum recibo ou um recibo esperado
missing             { stages: [], agents: [] } esperados sem recibo
totals              Totais
elapsed             { spanMs: Soma, activeMs: Soma }
byStage, byAgent    [{ key, ...Totais }]
byKind, byOutcome   [{ key, ...Totais }]
byAttempt           [{ key, ...Totais }]
byModel             [{ model, effort, ...Totais }]
attribution         { criteria: [{ key, ...Totais }], shared: Totais, unattributed: Totais }
costPerAcceptedProof  { value, reason }
```

`Totais` tem `receipts`, `tokens`, `durationMs` e `cost`.

`Soma` tem `total`, `knownSum` e `missing`:

- `missing` é o número de recibos sem a medição.
- `knownSum` é o mínimo conhecido. É `null` se nenhum recibo informou o valor.
- `total` só aparece quando não falta nada. Caso contrário é `null`.

`tokens` tem uma `Soma` para cada campo. `durationMs` soma o tempo de cada
agente, mesmo em paralelo. `elapsed.spanMs` vai do primeiro início ao último
fim. `elapsed.activeMs` é a união dos intervalos. Os dois precisam de
`startedAt` e `durationMs`.

`cost` tem `missing` e `currencies`. Cada moeda tem `currency`, `measured`,
`reported`, `estimated`, `knownSum` e `total`, em texto decimal. A origem sem
recibo fica `null`. Moedas diferentes nunca são somadas.

Se faltar um recibo esperado, os `total` de `totals` ficam `null`.

### Atribuição

Um recibo com um só critério entra em `criteria`. Com vários critérios entra em
`shared`. Sem critério entra em `unattributed`. Cada recibo entra uma vez, então
os três grupos somam o total.

### Custo por prova aceita

`value` tem `currency`, `amount`, `includesEstimated`, `numerator` e
`acceptedProofs`. O numerador inclui falhas, correções, tentativas e trabalho
sem critério. `amount` é arredondado em 9 casas, com metade para cima.

Quando `value` é `null`, `reason` diz o motivo:

| `reason` | Significado |
| --- | --- |
| `proofs_not_declared` | `acceptedProofs` não veio. |
| `no_accepted_proofs` | A lista veio vazia. |
| `expected_receipts_missing` | Falta recibo de etapa ou agente esperado. |
| `cost_incomplete` | Há recibo sem custo ou não há recibo. |
| `multiple_currencies` | Há mais de uma moeda. |

## Duplicados

Dois recibos com o mesmo `id` e o mesmo conteúdo contam uma vez. Com conteúdo
diferente, o arquivo é recusado.

## Limites

O comando não confere se o recibo é verdadeiro. Ele não descobre o mesmo consumo
registrado com dois IDs. A lista `acceptedProofs` é uma declaração. O comando não
abre o parecer citado em `review`.
