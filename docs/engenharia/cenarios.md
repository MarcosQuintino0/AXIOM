# Comparar cenários por regra

Este experimento usa o domínio finito do comando de combinações. Em uma comparação, uma única condição muda. Os dois resultados previstos vêm de uma tabela revisada pelo responsável pela missão. O agente escolhe o que executar e confere os dois resultados antes de afirmar que há um controle válido.

## Começar sem índice

No diretório privado de QA, prepare o escopo do [exemplo de cadastro](onboarding.md) em `scope.json`. Em `table.json`, declare a ordem das faixas, as restrições e as expectativas. O exemplo considera isenção até 100 unidades. Os números são rótulos em ordem de negócio. O programa não inventa valores intermediários.

```json
{
  "factors": {"amount":["99","100","101"],"channel":["store","app"]},
  "ordered":["amount"],
  "exclude":[{"channel":"app","amount":"99"}],
  "limit":1,
  "rules":[
    {"id":"free","when":{"amount":["99","100"]},"expect":"0","source":"Manual 4"},
    {"id":"fee","when":{"amount":"101"},"expect":"5","source":"Manual 4","priority":3}
  ]
}
```

Execute na raiz do QA Intelligence.

```sh
npm run --silent knowledge -- scenarios ../qa-sales scope.json table.json
```

A primeira comparação varia de 100 para 101 na loja. Confira a isenção junto com a cobrança de 5. Se as duas previsões divergirem do observado, preserve as evidências e procure um caso que passe. O comando apenas planeja. Nenhuma medida de cobertura indica execução.

## Usar uma coleção

Com autorização explícita, use `view` ou `context` do [fluxo local](onboarding.md). Confronte a condição e o resultado com o trecho original. Em cada regra substitua `source` pelo ID do registro e inclua seu `digest`. Na raiz da tabela inclua `revision` numérica e `binding` com os campos `organization`, `product`, `version` e `asOf` da consulta. Escolha o escopo mínimo que abrange as regras pertinentes e suas exceções.

```sh
npm run --silent knowledge -- scenarios ../qa-sales scope.json table.json catalog.json
```

A ferramenta confere identidade, data, revisão e referências normativas visíveis. Catálogo incompleto, referência em conflito explícito, registro desatualizado e mudanças de conteúdo exigem revisão. O vínculo prova a procedência do trecho. Interpretar o texto e aprovar a tabela continua sendo responsabilidade de quem prepara a missão. Sem catálogo a referência é uma anotação manual. Nunca remova o vínculo para aproveitar uma regra recusada. O comando exige escopo assistido em ambos os modos.

## Limites e seleção

- Use 2 a 8 fatores com 2 a 12 valores cada, até 4.096 combinações antes das exclusões, até 100 exclusões, 1 a 64 regras e 1 a 15 comparações. Cada chave em `when` precisa valer. Uma lista representa alternativas para aquela chave. Fatores omitidos são livres.
- O campo opcional `vary` fixa o único fator que pode mudar, por exemplo `"vary":"channel"`. Para comparar efeitos diferentes, rode planos separados com o mesmo orçamento total.
- `ordered` permite apenas vizinhos na ordem declarada ao variar aquele fator. Em situações com estado, modele a etapa e o evento permitido. Verifique a sequência e os efeitos persistidos na aplicação em separado.
- A ordem de escolha considera a prioridade das regras ainda sem exemplo (1 a 5), mudança do resultado esperado, vizinhança em fator ordenado e combinações de dois fatores ainda pouco exploradas. A ordem declarada desempata. A seleção é gulosa e pode deixar comparações viáveis de fora.
- Resultados incompatíveis na mesma linha suspendem aquela combinação, mesmo se uma regra tiver prioridade superior. Casos sem expectativa ficam separados. `diagnostics` exibe até dez linhas pendentes e o total omitido. Veja em `coverage` as combinações viáveis, pares planejados e regras sem exemplo. Revise lacunas antes de ampliar o escopo.
- Para completar o levantamento por pares, passe os valores efetivamente executados em `tried` no comando de combinações. Uma expectativa exige justificativa mesmo com cobertura total.

## Dois fatores com uma referência comum

No ensaio de três entradas, declare `"shared":true` e `"limit":2` sem `vary`. A saída reúne duas comparações com a mesma entrada à esquerda. Execute o centro uma vez e os dois vizinhos em condições iniciais independentes. Cada vizinho muda um fator diferente e precisa ter previsão diferente da do centro. Confira de fato qual caso passou. Se nenhum trio atender a esses critérios, a lista fica vazia. Consulte os diagnósticos e as regras pendentes. O limite é de comparações e a contagem de linhas planejadas considera a entrada central apenas uma vez.

## Conferência local

O [balcão de vendas](../../examples/settlement.ts) grava estoque e lançamentos no SQLite. O [teste de navegador](../../tests/browser/settlement.test.ts) intercepta as requisições localmente. Exercita venda, fechamento, devolução parcial, repetição, reabertura e devolução restante. Uma segunda verificação compara a versão de referência e três variantes sintéticas com defeitos isolados de período, arredondamento e repetição. Não use esses exemplos como reserva para medir descoberta.

```sh
node --import tsx --test tests/unit/scenarios.test.ts tests/integration/knowledge-cli.test.ts tests/browser/settlement.test.ts
```

Consulte as medições de [pares](../../evals/results/cenarios-1.md) e [trios](../../evals/results/cenarios-2.md) antes de escolher o modo. Nenhum dos dois demonstrou ganho de descoberta sobre a leitura direta.
