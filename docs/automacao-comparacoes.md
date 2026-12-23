# Inventário de comparações executadas

Este relatório responde quais comparações rodaram de fato em uma execução, quantas
vezes em cada tentativa, quais requisitos elas atendem e o que diminuiu em relação
à referência. Ele complementa a [manutenção da automação](automacao-manutencao.md)
e o [relatório de provas](automacao-provas.md). Nenhum estado concede aceite.

## Pedido e comando

O arquivo é o mesmo pedido das demais operações de manutenção. Os caminhos da
suíte são relativos a `project` e os demais, à pasta de QA.

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "api",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "under": { "delivery": "v2", "testRevision": "suite-7" },
  "evidence": [
    { "id": "referencia", "plan": "qa/ref-plano.json", "report": "qa/ref-relatorio.json" },
    { "id": "atual", "plan": "qa/atual-plano.json", "report": "qa/atual-relatorio.json" }
  ],
  "current": "atual",
  "baseline": { "evidence": "referencia", "requirements": "qa/requisitos-ref.json" }
}
```

```console
node src/cli.mjs --root PASTA automation maintenance comparisons qa/manutencao.json
```

## Trecho da saída

```json
{
  "schema": 1,
  "kind": "automation-comparisons",
  "acceptance": "not-granted",
  "status": "review",
  "coverage": { "state": "complete", "gaps": [], "limit": "Só entram comparações ..." },
  "summary": { "comparisons": 1, "withoutRequirement": 0, "reduced": 1, "coverage": "complete" },
  "rows": [
    {
      "criterion": "RES-01",
      "stage": "persistence",
      "target": "reserva",
      "field": "status",
      "entity": "reserva",
      "case": "RES-01-ESTOQUE",
      "attempts": { "planned": 1, "executed": 1 },
      "comparisons": { "minimum": 1, "maximum": 1 },
      "attemptsWithOutcome": { "match": 1, "mismatch": 0, "entity-mismatch": 0 },
      "expectationsVaried": false,
      "requirements": ["RES-01-A"],
      "step": "readback",
      "stepReason": null,
      "relation": "declared",
      "baseline": {
        "before": 2,
        "after": 1,
        "baselineRequirements": ["RES-01-A"],
        "requirementLost": false
      }
    }
  ]
}
```

## Como ler

Há uma linha para cada combinação de critério, caso, etapa do assunto (`stage`),
alvo, campo e apelido da entidade. Os valores esperados e observados e os
identificadores das entidades nunca aparecem.

- `attempts`: tentativas planejadas do caso e quantas delas rodaram.
- `comparisons`: menor e maior número de leituras em uma única tentativa. Uma
  tentativa planejada sem resultado conta zero. Novas tentativas nunca são somadas.
- `attemptsWithOutcome`: em quantas tentativas houve ao menos uma leitura com cada
  resultado.
- `expectationsVaried`: a linha foi comparada com mais de um valor esperado. Isso
  também ocorre quando a identidade esperada muda de uma tentativa para outra.
- `step`: momento declarado pelos requisitos ligados à linha. A captura não registra
  o momento da leitura. Quando é `null`, `stepReason` informa
  `no-linked-requirement` (nenhum requisito) ou `requirements-disagree` (requisitos
  com momentos diferentes).

### Relação com os requisitos

A ligação usa a mesma regra do relatório de provas.

| `relation`            | Significado                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `declared`            | Todas as leituras atendem algum requisito do caso                                        |
| `partially-declared`  | Há leituras que comparam outra coisa, como outro valor, ou mais confirmações que `times` |
| `without-requirement` | Nenhuma leitura atende um requisito                                                      |
| `null`                | A linha existe só na referência                                                          |

### Cobertura

| `coverage.state` | Significado                                             |
| ---------------- | ------------------------------------------------------- |
| `not-executed`   | Não há execução atual                                   |
| `partial`        | Há pelo menos uma lacuna em `coverage.gaps`             |
| `complete`       | Nenhuma lacuna diante das entradas declaradas no pedido |

As lacunas incluem tentativas sem resultado, puladas, interrompidas, com falha,
fora do plano ou repetidas, execução de outra revisão ou sem `under`, tentativas de
outro projeto, casos da suíte fora da execução e requisitos cuja comparação não
rodou ou rodou menos vezes que o pedido. Uma falha encerra a tentativa e as
comparações seguintes podem não ter rodado.

`status` é `complete` somente com cobertura completa, todas as linhas `declared`,
nenhuma redução, nenhum requisito perdido e nenhum achado. Caso contrário é
`review`.

### Comparação com a referência

`before` e `after` são o menor número de comparações confirmadas entre as tentativas
aprovadas do caso (zero quando nenhuma passou). `totals` soma esses mínimos entre os
casos, por critério, assunto e entidade, e é nele que `reduced` é decidido. Assim,
um caso movido aparece nas duas linhas sem contar como redução.

`requirementLost` indica que a referência ligava um requisito e o arquivo atual não
liga nenhum. Na linha, isso também acontece quando o requisito mudou de caso. O
total mostra se ele sumiu de todos os casos.

Sem referência, sem execução atual ou com execução de outra revisão, `totals` e
`summary.reduced` são `null`, e as linhas trazem `baseline: null`. Desconhecido não
é zero.

## Limites

- Comparações feitas fora da captura, como um `expect` direto, são invisíveis.
- `complete` vale para as entradas declaradas: a suíte, os requisitos, o plano e o
  relatório informados. Não demonstra que as regras estão completas.
- O relatório mostra o que foi comparado. Se a prova detecta um defeito é assunto
  da eficácia, e se o requisito foi provado, do relatório de provas.
