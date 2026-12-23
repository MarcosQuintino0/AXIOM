# Mapa e manutenção da automação de API

Estes comandos respondem a perguntas diferentes sobre a mesma suíte. Todos leem
arquivos locais, funcionam sem rede e não executam o produto nem a suíte.

| Pergunta | Comando | Detalhes |
| --- | --- | --- |
| Cada requisito foi provado? A refatoração perdeu prova? | `qa automation maintenance proofs PEDIDO.json` | [Provas](automacao-provas.md) |
| Quais comparações rodaram e quais não têm requisito? | `qa automation maintenance comparisons PEDIDO.json` | [Comparações](automacao-comparacoes.md) |
| O que uma mudança alcança e em que ordem corrigir? | `qa automation maintenance impact PEDIDO.json` | [Impacto](automacao-impacto.md) |
| O que preciso ler para resolver um item da fila? | `qa automation maintenance tasks PEDIDO.json [ID_DO_ITEM]` | [Fichas](automacao-fichas.md) |
| Quais casos podem estar repetidos? | `qa automation maintenance redundancies PEDIDO.json` | [Fichas](automacao-fichas.md) |
| A prova detecta um defeito? As transições ocorreram? | `qa automation maintenance efficacy PEDIDO.json` | [Eficácia](automacao-eficacia.md) |
| Que risco os sinais de cada operação sugerem? | `qa automation maintenance risks PEDIDO.json [alias=pasta]` | [Mapa](automacao-mapa-api.md) |
| Qual é a situação de cada operação? | `qa automation maintenance map PEDIDO.json [alias=pasta]` | [Mapa](automacao-mapa-api.md) |
| Qual perfil poupa tempo e preserva as validações? | `qa automation maintenance benchmark MEDICOES.json` | [Desempenho](automacao-benchmark.md) |
| Como propor evidências ao acervo e receber sugestões? | `qa automation maintenance exchange TROCA.json` | [Intercâmbio](automacao-intercambio.md) |

Os dois últimos comandos têm pedidos próprios. Os demais usam o pedido de manutenção.

O tamanho de specs e apoios é conferido à parte, com
[`qa automation standards size`](automacao-tamanho.md).

## Experimentar com o exemplo

O exemplo cria uma pasta de QA sintética, com suíte, contrato, regras e quatro
capturas escritas no formato do reporter. Ele mostra a leitura dos relatórios e
não prova nada sobre um produto.

```sh
npx tsx examples/automation-maintenance/example.ts ../qa-exemplo
npm run qa -- --root ../qa-exemplo automation maintenance proofs qa/manutencao.json
npm run qa -- --root ../qa-exemplo automation maintenance impact qa/manutencao.json
npm run qa -- --root ../qa-exemplo automation maintenance efficacy qa/manutencao.json
npm run qa -- --root ../qa-exemplo automation maintenance map qa/manutencao.json
```

O último comando devolve `directory`. Abra `mapa-api.html` dessa pasta no
navegador. No exemplo, o limite de um campo diminuiu no contrato, uma operação
não tem regra e parte das provas ainda não tem contraste. As três situações
aparecem no mapa.

## Montar o pedido

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "api",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "operations": "qa/operacoes.json",
  "inventory": "qa/fontes.json",
  "under": { "delivery": "v2", "testRevision": "suite-1" },
  "evidence": [
    { "id": "atual", "plan": "qa/atual-plano.json", "report": "qa/atual-relatorio.json" },
    { "id": "anterior", "normalized": "qa/anterior-convertida.json" }
  ],
  "current": "atual",
  "baseline": { "evidence": "anterior", "requirements": "qa/requisitos-anterior.json" },
  "history": ["anterior", "atual"]
}
```

`rules` e `requirements` são relativos à suíte. Os demais caminhos são relativos
à pasta de QA.

| Campo | Uso |
| --- | --- |
| `project`, `profile`, `specRoot` | Suíte, como em `standards check`. |
| `rules` | [Catálogo `schema: 2`](automacao-regras.md#catálogo-com-nomes-e-referências-schema-2). |
| `requirements` | [Requisitos de prova](automacao-provas.md). |
| `operations` | Opcional. O mesmo arquivo do [`risk plan`](automacao-risco.md). |
| `inventory`, `catalog` | Opcionais. As mesmas entradas de `api discover`. `catalog` exige `inventory`. |
| `under` | Opcional. Entrega e revisão de teste em avaliação. Uma captura de outra revisão não recebe crédito atual. |
| `evidence` | Capturas: plano congelado com relatório nativo, ou a saída salva de [`api capture`](automacao-api-captura.md). |
| `current` | Captura em avaliação. |
| `baseline` | Captura e requisitos anteriores, com `rules` opcional para comparar regras. |
| `approvals` | Opcional. Decisões do revisor sobre provas retiradas ou alteradas. Guarde fora da suíte. |
| `coverage` | Opcional. [Campos e decisões de acesso](automacao-mapa-api.md#cobertura-por-campo-e-por-acesso) ligados a requisitos, só para o mapa. |
| `contract` | Opcional. `before` e `after`, dois OpenAPI 3 em JSON. |
| `changedFiles` | Opcional. Arquivos alterados da suíte. |
| `trials` | Opcional. Contrastes por requisito. |
| `history` | Opcional. Capturas da mais antiga para a mais nova. |

Um campo desconhecido, uma chave repetida ou uma captura citada e não declarada
interrompe o comando.

## Proteger um esperado crítico

Marque o requisito com `"critical": true`. A partir daí, qualquer troca,
enfraquecimento ou retirada em relação à `baseline` bloqueia o relatório, mesmo
com a execução verde. Para liberar uma troca, o revisor escreve o novo esperado
na aprovação, com base na regra. Veja o formato em
[Provas](automacao-provas.md).

Para um ID criado durante o teste, use `"expectedFrom": "entity"` no lugar de
`expected`. O valor fica ligado à entidade de cada tentativa e não é escrito no
requisito. Veja o exemplo em [Eficácia](automacao-eficacia.md).

## O que cada fato significa

- **Aprovação da regra** vem do responsável, pelo catálogo do mapa de produto.
- **Revisão do teste** diz que alguém conferiu a comparação.
- **Execução** diz como cada tentativa terminou.
- **Prova** diz que a comparação exigida ocorreu, na etapa e na entidade certas.
- **Eficácia** diz que a mesma prova falhou diante de um defeito conhecido.
- **Risco proposto** é uma sugestão calculada por sinais. Uma pessoa decide.

Nenhum deles substitui outro. `acceptance` é sempre `not-granted`, porque o
aceite depende do [gate](automacao.md) e de uma pessoa.

## Limites

- Os relatórios não mostram valores esperados ou observados. Os arquivos de
  entrada continuam com eles e ficam na área privada de QA.
- A ferramenta não confirma quem aprovou nem se o requisito descreve a regra.
- A análise de impacto é estática. Um caminho não reconhecido amplia o escopo.
- O ganho em suítes reais ainda não foi medido.
