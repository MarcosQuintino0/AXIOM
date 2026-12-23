# Fichas de manutenção e candidatos a redundância

As fichas entregam a um agente, ou a uma pessoa, só o necessário para tratar um
item da [fila de impacto](automacao-impacto.md). Os comandos apenas leem
arquivos: não usam rede, não executam a suíte, não alteram nada e nunca
concedem aceitação.

## Entrada

O pedido é o mesmo do impacto:

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "api",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "evidence": [{ "id": "atual", "plan": "qa/plano.json", "report": "qa/relatorio.json" }],
  "current": "atual",
  "changedFiles": ["src/clientes/reservas/cancelar.ts"]
}
```

## Comandos

```sh
qa automation maintenance tasks qa/manutencao.json
qa automation maintenance tasks qa/manutencao.json operation:cancelar
qa automation maintenance redundancies qa/manutencao.json
```

Sem ID, `tasks` devolve o índice. Com o ID, devolve a ficha. Use o `id`
completo, e não a posição, que muda quando a fila muda. Um ID desconhecido é um
erro. Coloque entre aspas os IDs com espaço, como `"endpoint:POST /novo"`.

## Índice

`kind` é `automation-tasks`. `status` é `empty`, `queued` ou `blocked`. Fila
vazia não é aceitação. Cada item traz risco, certeza, `sheetBytes`,
`contextBytes`, omissões, arquivos indisponíveis e número de perguntas.
`unassignedBlockers` lista os bloqueios que não pertencem a nenhum item.

## Ficha

Trecho ilustrativo:

```json
{
  "kind": "automation-task",
  "acceptance": "not-granted",
  "status": "ready",
  "item": { "id": "operation:cancelar", "position": 1, "risk": "low", "certainty": "confirmed" },
  "sources": [{ "rule": "RES-01", "revision": "3", "title": "devolveVagas", "path": null }],
  "files": [
    {
      "order": 1,
      "path": "src/clientes/reservas/cancelar.ts",
      "role": "changed-file",
      "bytes": 160
    }
  ],
  "omitted": [],
  "size": { "sheetBytes": 2900, "contextBytes": 600 }
}
```

A ficha traz ainda `warnings`, `changes`, `questions`, `exceptions`,
`blockers`, `requirements` (rótulos, nunca valores), `transitions` (só o número
de estados), `cases`, `unavailable`, `steps` e `scopes`. O conteúdo dos arquivos
não é incluído.

| `status`      | Significado                                                                 |
| ------------- | --------------------------------------------------------------------------- |
| `ready`       | Nada ficou de fora                                                          |
| `partial`     | Algo opcional foi omitido, há arquivo indisponível ou o escopo foi ampliado |
| `needs-split` | A parte obrigatória passa de um limite; divida o trabalho                   |

## Como o agente deve usar

1. Leia `warnings`, `questions` e `blockers` antes de qualquer edição.
2. Confira a regra e o valor esperado contra a fonte em `sources`, nunca contra
   a resposta observada.
3. Abra os arquivos de `files` na ordem.
4. Edite a suíte e rode os casos afetados.
5. Informe a nova execução no pedido e rode `proofs` e `comparisons`. Nos
   comandos de `steps`, `PEDIDO.json` é o pedido que você usou.
6. Rode a suíte completa antes de pedir aceitação.

`scopes.iteration` descreve o subconjunto para iterar. `scopes.acceptance` traz
o total da suíte completa e onde obter a lista (`retest.onAcceptance` do
relatório de impacto). O subconjunto não autoriza aceitação.

## Limites de tamanho

São constantes, medidas em bytes UTF-8.

| Limite                                   | Valor   |
| ---------------------------------------- | ------- |
| Ficha                                    | 32.000  |
| Soma dos arquivos                        | 120.000 |
| Um arquivo                               | 60.000  |
| Casos transitivos                        | 30      |
| Requisitos sem `protects` nem `critical` | 30      |
| Arquivos não obrigatórios                | 20      |
| Nomes por omissão                        | 2.000   |

`size.sheetBytes` é o tamanho do JSON compacto da ficha sem o membro `size`. A
saída formatada no terminal pode ser maior. `size.contextBytes` soma os arquivos
listados em `files`, e cada um traz o próprio tamanho.

## Omissões

Cada item de `omitted` informa `kind`, `count` exato, `names` (os que cabem) e
`reason`: `list-budget`, `context-budget`, `file-budget` ou `sheet-budget`.
Arquivo ausente, ilegível, ligado por link, fora do projeto ou com nome de
aparência privada (como `password-reset.spec.ts`) aparece em `unavailable` e
não é lido.

Nunca são cortados: perguntas, bloqueios, exceções, mudanças, fontes, casos
diretos, arquivos obrigatórios (fontes das regras, arquivos alterados e specs
diretos) e requisitos protegidos ou críticos. Em item `ambiguous`, nenhum caso
ou requisito é cortado, e a ficha avisa que `files` não basta.

## Candidatos a redundância

`kind` é `automation-redundancies` e `action` é sempre `none`. O relatório não
apaga nem recomenda apagar.

| Lista               | Conteúdo                                                          |
| ------------------- | ----------------------------------------------------------------- |
| `requirementGroups` | A mesma prova (lugar, entidade e expectativa) em casos diferentes |
| `equalCases`        | Casos com o mesmo conjunto de provas                              |
| `coveredCases`      | Caso cujas provas estão contidas em `coveredBy`                   |
| `unknownCases`      | Casos sem requisito: desconhecidos, e não redundantes             |

Cada candidato traz `reason`, o que é comum (`shared`), os aspectos diferentes
(`differs`), os `blockers` para remoção e os `checks` que uma pessoa precisa
fazer. Os bloqueios são: prova protegida ou crítica, único caso de uma regra,
operações diferentes, sequência de estados, falta de prova atual, comparações
sem requisito e análise incerta. A execução precisa ser a da entrega e revisão
declaradas em `under`; sem isso, a análise é incerta. A lista sem bloqueios
também não autoriza remover.

Cada lista mostra até 200 candidatos e até 20 nomes por candidato. A comparação
de conjuntos tem um teto. O que passar aparece em `omitted`.

## Limites

- Bytes não são tokens. A economia de contexto em suítes reais não foi medida.
- Requisitos parecidos não provam testes iguais. Preparação, massa e
  verificações não declaradas precisam ser lidas.
- A ficha depende da análise estática do impacto, com os mesmos limites.
- O índice não repete os bloqueios que só a captura revela, como uma comparação
  crítica trocada na execução. Rode também [`proofs`](automacao-provas.md).
