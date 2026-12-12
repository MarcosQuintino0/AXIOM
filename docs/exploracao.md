# Exploração funcional com campanha declarativa

Use `qa explore campanha.json` em uma missão local autorizada. O agente ou o autor da campanha escolhe as regras e os fluxos observáveis. O motor escolhe combinações, segue resultados que habilitam outros cenários, tenta reproduzir divergências e reduz casos dentro da mesma cota usada por `run` e `replay`.

## Campanha

Cada cenário registra `id`, `title`, `expected`, `source`, `alternative`, `steps` e `checks`. Use uma fonte verificável para o esperado e registre uma interpretação alternativa que a revisão possa investigar. `priority` aceita `high`, `medium` ou `low`. `risks` pode associar IDs criados por `qa plan`.

`parameters` define uma lista ordenada de valores JSON por parâmetro. Use limites, valores típicos e combinações funcionalmente válidas. A ordem das listas indica preferência na redução. Um marcador `{"$param":"nome"}` substitui um valor inteiro, inclusive uma lista ou um objeto. Em listas, `{"$param":"nome","$transform":"reverse"}` inverte a ordem para executar a segunda metade de uma comparação. Os passos seguem a linguagem de `qa actions` e a política de origem da missão. [Experimentos declarativos](experiments.md)

O exemplo supõe uma rota local de cálculo que aceita uma lista e devolve os itens calculados com seus valores. A igualdade de multiconjuntos compara os itens de duas respostas, preservando multiplicidade. A propriedade verifica a resposta HTTP diretamente.

```json
{
  "seed": "cálculo",
  "maxCases": 5,
  "maxShrinkRuns": 4,
  "scenarios": [
    {
      "id": "ordem",
      "title": "A ordem de entrada preserva os itens calculados",
      "source": "Contrato do endpoint /calcular, seção Itens",
      "expected": "As duas chamadas devem retornar os mesmos itens e valores",
      "alternative": "O endpoint pode consolidar itens repetidos por código",
      "parameters": {
        "itens": [[17, 22], [17, 17, 22], [22, 35, 17]],
        "moeda": ["BRL", "USD"]
      },
      "control": { "itens": [17, 22], "moeda": "BRL" },
      "steps": [
        { "action": "api", "method": "POST", "url": "/calcular", "body": { "itens": {"$param":"itens"}, "moeda": {"$param":"moeda"} }, "saveAs": "entrada" },
        { "action": "api", "method": "POST", "url": "/calcular", "body": { "itens": {"$param":"itens","$transform":"reverse"}, "moeda": {"$param":"moeda"} }, "saveAs": "invertida" }
      ],
      "checks": [
        { "id": "aceitaEntrada", "kind": "property", "operator": "equals", "actual": {"ref":"entrada","path":["status"]}, "expected": 200 },
        { "id": "aceitaInvertida", "kind": "property", "operator": "equals", "actual": {"ref":"invertida","path":["status"]}, "expected": 200 },
        { "id": "mesmosItens", "kind": "metamorphic", "operator": "sameMultiset", "actual": {"ref":"entrada","path":["body","itens"]}, "expected": {"ref":"invertida","path":["body","itens"]} }
      ]
    }
  ]
}
```

- `checks` executa ao fim dos passos. `property` compara pelo menos uma observação do produto. `metamorphic` compara duas observações distintas. `assert` dentro de `steps` serve de pré-condição. A primeira asserção que falhar interrompe aquela execução. Distribua verificações independentes em cenários diferentes para preservar a cobertura.
- `control` opcional usa uma combinação do próprio domínio que deve passar. Se falhar ou tiver erro de execução, o cenário fica pendente e o controle aparece nas evidências. O motor testa os outros valores depois de verificar o controle.
- `when` opcional habilita um cenário a partir da evidência de outro. Exemplo de condição `{"scenario":"ordem","outcome":"reproduced","check":"mesmosItens"}`. Os resultados aceitos são `passed`, `failed`, `error`, `reproduced` e `inconclusive`. `failed` refere-se a uma divergência observada em amostra. `error` cobre execução e preparação. `inconclusive` cobre controle inválido ou replay sem a mesma observação. Omita `check` para reagir ao resultado do cenário inteiro.
- `repeatable` tem padrão `true`. Use `false` quando repetir a operação exigir restaurar a massa. Cada execução usa um Chromium novo. O estado do servidor pode persistir entre execuções. Use operações repetíveis e dados sintéticos descartáveis.

## Ordem e orçamento

`seed` torna a ordem inicial reproduzível. As combinações são escolhidas entre valores ainda disponíveis, dando preferência a valores e pares ainda sem observação. O motor prioriza reproduzir a falha observada, validar uma redução já tentada e abrir cenários habilitados pela evidência. Uma falha de preparo consome orçamento, mas fica fora da cobertura observada. O mesmo arquivo com as mesmas evidências gera as mesmas decisões dentro da cota disponível.

`maxCases` limita amostras novas e tem como padrão o limite de execuções da missão. Cada controle, replay ou redução também consome execuções e passos da missão. `maxShrinkRuns` limita tentativas de redução e confirmações, com padrão de até seis e `0` para desativar. O motor tenta eliminar condições na ordem declarada do domínio e retirar ações marcadas com `"removable":true`. Preserve preparos, asserções e intervenções de rede. Cada redução aceita deve reproduzir a mesma verificação com valores idênticos aos da sua própria tentativa. Entre a amostra inicial e a reduzida, o motor conserva o operador e o tipo ou a direção da divergência. O caso encontrado é o menor observado na busca dentro da cota. A revisão confirma a regra de negócio e a interpretação da evidência.

## Concorrência, tempo e recuperação

- Para inverter a ordem de respostas de uma busca, arme `network` com `effect: "hold"` na URL exata do primeiro GET. Acione a busca, sincronize com `networkWait` no estado `holding`, acione a segunda busca e observe o resultado novo. Libere a primeira resposta com `networkRelease`, aguarde `completed` e espere um sinal da interface que indique que a primeira resposta foi processada. Observe se o resultado final ainda representa a busca mais recente. Faça o controle com um cenário equivalente sem retenção.
- Para verificar a recuperação, arme `effect: "abort"` para o próximo GET ou use `offline` na sessão ativa. Observe a indicação de falha. Em seguida, restaure a rede se necessário, repita a operação e confirme a atualização observada. Use `effect: "delay"` para testar o intervalo em que a interface aguarda a resposta.
- Para variações de data e fuso, abra a primeira sessão com `session`, `timezoneId` e `time`. Use `clock` seguido de `reload` para alterar a data vista pela interface no carregamento. Compare o estado observado antes e depois. O relógio do servidor e os temporizadores da aplicação continuam no tempo real.

Um `wait` vencido ou uma intervenção de rede incompleta aparece como erro de execução. Use sinais da aplicação para verificar que uma resposta foi processada antes de medir o estado final.

## Evidências e retomada

O JSON de saída traz `coverage`, `decisions`, `divergences`, `pending`, `stop` e `budget`. Cada decisão registra parâmetros usados, evidência de origem quando aplicável, alternativas adiadas e IDs de execução. Os resultados `reproduced` e `unconfirmed` descrevem o estado do replay. O plano reduzido, quando confirmado, tem seus próprios IDs de execução e replay. Consulte os planos, valores e artefatos selados com `qa evidence ID plan` e `qa evidence ID`.

`.qa/exploration.json` preserva decisões por hash da campanha. Reenvie a mesma configuração para retomar. Uma última execução selada é incorporada ao registro sem repetir suas ações. Uma execução interrompida sem resultado selado aparece como inconclusiva. A saída conserva a cobertura parcial quando o orçamento termina. O operador decide o que encaminhar a revisão.
