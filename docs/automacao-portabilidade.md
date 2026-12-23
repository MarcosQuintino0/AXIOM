# Piloto de portabilidade de APIs

Use este diagnóstico para separar dois problemas. A ferramenta encontra a operação certa? O teste detecta o defeito pelo efeito esperado? Uma rota corrigida manualmente pode permitir um bom teste mesmo com descoberta incompleta.

## Antes de executar

1. Congele a lista de produtos sintéticos abertos, as famílias de defeitos de cada produto e as gerações. Mantenha os reservados fora deste piloto. Para cada família declare o efeito que identifica o defeito e todas as comparações obrigatórias.
2. Repita a descoberta por produto com `openapi` e com `code` sem contrato. Preserve a mesma regra aprovada. Registre a descoberta original antes de qualquer intervenção. Alterne a ordem entre as gerações.
3. Execute a mesma prova em uma entrega correta (`reference`), uma entrega com defeito conhecido (`defect`) e outra implementação correta (`control`). Isole as tentativas e confirme a limpeza. A mesma revisão identifica o teste e seus dados congelados, não o código do produto.
4. Vincule os recibos às tentativas originais, sem valores de negócio. Registre falhas técnicas e tentativas incompletas. Não escolha uma repetição favorável. Compare a mesma grade antes e depois da alteração da ferramenta em relatórios separados.

## Formato e exemplo

```sh
qa automation api portability piloto.json
```

O exemplo declara duas oportunidades, uma por fonte. Só a primeira tem execução. No relatório a outra aparece como incompleta.

```json
{
  "schema": 1,
  "generations": ["g1"],
  "products": [
    {
      "id": "pedidos",
      "families": [
        { "id": "prioridade", "effect": "prioridade.get", "required": ["prioridade.get"] }
      ]
    }
  ],
  "trials": [
    {
      "product": "pedidos",
      "source": "openapi",
      "generation": "g1",
      "family": "prioridade",
      "discovery": "exact",
      "runs": [
        {
          "id": "r1",
          "side": "reference",
          "revision": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          "clean": true,
          "technical": false,
          "checks": [{ "id": "prioridade.get", "passed": true }]
        },
        {
          "id": "r2",
          "side": "defect",
          "revision": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          "clean": true,
          "technical": false,
          "checks": [{ "id": "prioridade.get", "passed": false }]
        },
        {
          "id": "r3",
          "side": "control",
          "revision": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          "clean": true,
          "technical": false,
          "checks": [{ "id": "prioridade.get", "passed": true }]
        }
      ]
    }
  ]
}
```

Use IDs sintéticos não sensíveis de até 80 caracteres. Comece com letra ou dígito ASCII. Também são aceitos ponto, hífen e sublinhado. A revisão é o SHA-256 hexadecimal minúsculo. Os IDs de execução são únicos em toda a grade. `discovery` aceita `exact`, `partial` e `missing`. Informe `clean: false` se a limpeza não foi confirmada. O limite é de 20 produtos, 100 famílias por produto, 10 gerações, 2.000 oportunidades e 60 comparações por execução, sujeito ao limite de leitura local.

## Leitura

| Resultado | Significado |
| --- | --- |
| `detected` | Os controles passaram e a comparação esperada falhou na versão defeituosa. |
| `wrong-effect` | O teste falhou por outra comparação. |
| `missed` | A versão com defeito passou. |
| `false-positive` | Uma das duas versões corretas falhou. |
| `incomplete` | Falta algum lado, houve erro técnico, a limpeza ficou incerta, a revisão mudou ou as comparações diferem da lista obrigatória. |

Cada grupo mostra o total esperado e os resultados por oportunidade. `exactDiscovery` conta oportunidades com descoberta exata. `detectedWithExactDiscovery` exige também a detecção direta. Mostre as quantidades por produto e fonte, inclusive falhas e lacunas.

O comando verifica consistência de declarações. Não executa serviços, não atesta a origem das medições e não aprova uma suíte. Confira os rastros com [eficácia](automacao-eficacia.md) e a [revisão de esperados](automacao-esperados.md). Um piloto não substitui [B02 e B03](automacao-api-metricas.md).