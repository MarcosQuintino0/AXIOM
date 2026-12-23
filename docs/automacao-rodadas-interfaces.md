# Ligações entre os comandos de automação

Esta página reúne os formatos que um comando entrega a outro. Cada guia próprio
traz o uso completo. Todos os comandos leem JSON local e não acessam a rede.

| Assunto | Comando | Guia |
| --- | --- | --- |
| Candidatos por campo | `qa automation risk candidates CAMPOS.json` | [Candidatos](automacao-candidatos.md) |
| Pistas de rotas e validadores | `qa automation api discover FONTES.json` | [Pistas de código](automacao-pistas-codigo.md) |
| Revisão e arquivos conferidos | `qa automation oracle` e opção `--oracle` dos gates | [Esperados](automacao-esperados.md) |
| Decisões de acesso | `qa automation access plan MATRIZ.json` | [Acesso](automacao-acesso.md) |
| Consumo por etapa | `qa automation api consumption CONSUMO.json` | [Consumo](automacao-consumo.md) |
| Qualificação por produto e executor | `qa automation maintenance benchmark MEDICOES.json` | [Desempenho](automacao-benchmark.md) |
| Cobertura por campo e acesso no mapa | `qa automation maintenance map PEDIDO.json` | [Mapa](automacao-mapa-api.md) |

O [piloto de portabilidade](automacao-portabilidade.md) compara as fontes com `qa automation api portability PILOTO.json`. As oportunidades faltantes continuam no denominador.

## Funções compartilhadas

O mapa recalcula os planos a partir das entradas. Ele não confia em uma saída
salva, que alguém poderia editar.

| Módulo | Funções exportadas |
| --- | --- |
| `src/modules/automation/risk/candidates/index.ts` | `parseFieldPlan(value)`, `planCandidates(plan)`, `candidatesCommand(root, args)` |
| `src/modules/automation/access/index.ts` | `parseAccessMatrix(value)`, `planAccess(matrix)`, `accessCommand(root, args)` |

## Identidade e definição

Cada candidato e cada caso de acesso tem dois campos para ligação:

- `id`: texto legível e estável, sem o valor de teste. Exemplo:
  `criar-item.body.quantidade.maximum.above`.
- `definition`: SHA-256 da restrição ou decisão que originou o caso. Se ela
  mudar, a ligação antiga deixa de valer e volta para revisão.

O candidato traz `operation`, `location`, `field`, `technique`, `mandatory` e
`status`, que é `candidate`, `conflict` ou `gap`. O caso de acesso traz
`operation`, `profile`, `ownership`, `session`, `decision` e `status`, que é
`planned`, `missing` ou `unknown`. O campo `endpoint`, no formato
`MÉTODO /caminho`, é opcional na operação e permite uni-la ao inventário.

Itens da operação, como a persistência, usam `location: "operation"` e `field`
vazio. Uma dúvida sem operação usa `operation: "_plan"`.

## Ligação com a prova

O pedido de manutenção aceita `coverage`, o caminho de um arquivo na pasta de QA:

```json
{
  "schema": 1,
  "fields": "qa/campos.json",
  "access": "qa/acesso.json",
  "links": [
    {
      "kind": "field",
      "id": "criar-item.body.quantidade.maximum.above",
      "definition": "SHA256_DO_CANDIDATO",
      "requirement": "quantidade-acima-do-limite"
    }
  ]
}
```

Uma ligação `access` também exige `proves`, a parte do caso que o requisito prova.
A ligação só declara a intenção. As situações possíveis estão no
[guia do mapa](automacao-mapa-api.md#cobertura-por-campo-e-por-acesso).

O fluxo `automation api brief` aceita `--plan` e `--previous`. Veja o
[fluxo](automacao-api-fluxo.md).
