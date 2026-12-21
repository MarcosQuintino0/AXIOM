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

Quando nenhuma escolha normal cabe na cota, não há motivo de parada e a redução comum não cabe nos passos restantes, o motor ainda pode tentar uma redução que só retira ações `"removable":true`. Para isso, precisam restar pelo menos duas execuções e duas tentativas de redução, uma para a tentativa e outra para o replay. Ele escolhe a primeira variante ainda não tentada na ordem atual e mantém os valores da amostra verificada. Essa tentativa nunca toma o lugar de reproduções, amostras ou cenários habilitados. A redução só é aceita quando o replay reproduz exatamente a tentativa reduzida: mesma verificação, mesmos valores e mesma divergência. Se a tentativa não reproduzir a falha, ela custa uma execução sem ganho e o caso anterior continua valendo. Se ainda houver cota, o motor pode fazer outras tentativas.

Escolha `maxShrinkRuns` conforme a missão:

- Com o padrão, parte da cota vai para reduções e confirmações. Use quando a missão precisa de um roteiro curto para reproduzir, revisar ou encaminhar uma falha já vista.
- Com `0`, toda a cota vai para amostras, controles, reproduções e cenários habilitados. Use quando a cota é limitada e a prioridade é procurar outras falhas. Em troca, cada divergência fica com o roteiro original, maior e com mais condições para a revisão separar.
- Com `1`, nenhuma redução é proposta, porque não sobra tentativa para o replay. Na prática, equivale a `0`. Use pelo menos `2` para reduzir uma vez.
- Uma cota menor, como `2` ou `3`, limita o esforço de redução e pode deixar mais execuções para procurar outras falhas.
- Quando a cota restante não comporta uma tentativa e seu replay, a redução fica mais barata. Por exemplo, se sobram 5 passos e uma tentativa de três passos mais o replay gastaria 6, a ferramenta pode retirar um snapshot removível, ao custo de 2 + 2 passos.

Exemplo de custo: uma redução confirmada consome duas execuções, a tentativa e o replay, e repete os passos do roteiro reduzido nas duas. Com cota de 10 execuções e o padrão de seis tentativas, até 6 execuções podem ir para três reduções confirmadas, sobrando 4 para o resto da campanha. Com `2`, no máximo 2 execuções vão para redução.

Nenhum valor garante mais falhas encontradas nem roteiros menores. O resultado depende da campanha e da cota. Se uma falha importante ficou sem redução, faça uma segunda campanha focada nela.

### Demonstração local: descoberta com `maxShrinkRuns: 0`

[`examples/exploration-discovery.json`](../examples/exploration-discovery.json) é uma campanha de loja sintética com duas regras independentes, cada uma com controle saudável e uma verificação: o carrinho deve registrar a quantidade pedida e pedidos a partir de R$ 200 têm frete grátis. A campanha usa `maxShrinkRuns: 0`. Para ver a competição pela cota, rode no checkout do QA Intelligence:

```sh
node --import tsx --test tests/browser/exploration-discovery.test.ts
```

O teste sobe um serviço HTTP local, só durante a execução, com dois defeitos construídos: o carrinho trunca quantidades a partir de 10 e o frete grátis exclui exatamente 200. Ele chama `explore` duas vezes, em missões separadas com a mesma cota de 8 execuções, o mesmo seed, os mesmos payloads e as mesmas verificações. Só muda o limite de redução: o arquivo como está e o mesmo arquivo sem `maxShrinkRuns`, que volta ao padrão.

- Com `0`, a cota vai para controles, amostras e replays. As duas divergências terminam reproduzidas, cada uma com execução e replay próprios, e o mesmo sintoma do carrinho não é contado duas vezes. Em troca, nenhum roteiro é reduzido: o caso do carrinho mantém o snapshot e o valor original.
- Com o padrão, depois do primeiro replay a redução do carrinho e sua confirmação têm prioridade sobre a segunda amostra de frete. A cota termina com um roteiro menor confirmado para o carrinho, sem o snapshot, e a causa do frete fica sem confirmação. Na execução registrada, a última execução foi para outro valor do carrinho por desempate na ordem declarada. O teste só conta divergências reproduzidas e não fixa esse desempate. O padrão continua sendo a escolha quando a missão precisa de um roteiro curto para encaminhar uma falha já vista.

O que não muda: seed, ordem das amostras, controles, exigência de replay para confirmar uma divergência e a cota da missão. O teste confere que as amostras de cada cenário seguem a mesma ordem nos dois braços. Nenhuma opção nova é usada.

Esta é uma ilustração construída para mostrar a competição pelo orçamento, não evidência de que `0` encontra mais falhas em geral. O seed `loja-4` foi escolhido como o primeiro, entre `loja`, `loja-2`, `loja-3` e `loja-4`, em que a primeira amostra de frete é a saudável. O teste falha com uma mensagem explícita se essa premissa mudar. Com outra ordem, ou com uma cota maior, os dois braços podem encontrar as mesmas falhas. Em [laboratório sintético](../evals/results/descoberta-dependente.md), com 15 alvos e duas sementes por grade, a configuração sem redução superou o padrão em +4 e +3 famílias na união, sem perdas, ao custo de roteiros sem redução. Diferenças tão pequenas dependem de poucas células e não valem como prevalência fora das relações modeladas.

Para adaptar, copie o arquivo e troque rotas, parâmetros e verificações pelas regras do produto. Mantenha um controle que deve passar em cada cenário. Rode apenas em uma missão de [laboratório local autorizado](laboratorio.md), com dados sintéticos, nunca contra alvos externos ou sem autorização. Se a campanha encontrar uma falha importante sem redução, faça depois uma campanha focada nela com o padrão.

Ao copiar, não traga um `maxCases` baixo de outra campanha, como o `5` do exemplo acima. Ele conta as amostras novas da campanha, inclusive as feitas antes de uma retomada, e encerra a busca com `case-limit` mesmo com execuções sobrando e `maxShrinkRuns: 0`. Sem `maxCases`, o limite é o de execuções da missão, 12 quando a missão não define `maxRuns`. Mantenha um `maxCases` pedido pela missão ou pelo operador. Não altere o arquivo de uma campanha em retomada: outro `maxCases` ou `maxShrinkRuns` gera uma campanha nova. Se o pedido também exige um roteiro curto para uma falha já vista, mantenha a redução para ela, por exemplo numa campanha focada com o padrão.

## Concorrência, tempo e recuperação

- Para inverter a ordem de respostas de uma busca, arme `network` com `effect: "hold"` na URL exata do primeiro GET. Acione a busca, sincronize com `networkWait` no estado `holding`, acione a segunda busca e observe o resultado novo. Libere a primeira resposta com `networkRelease`, aguarde `completed` e espere um sinal da interface que indique que a primeira resposta foi processada. Observe se o resultado final ainda representa a busca mais recente. Faça o controle com um cenário equivalente sem retenção.
- Para verificar a recuperação, arme `effect: "abort"` para o próximo GET ou use `offline` na sessão ativa. Observe a indicação de falha. Em seguida, restaure a rede se necessário, repita a operação e confirme a atualização observada. Use `effect: "delay"` para testar o intervalo em que a interface aguarda a resposta.
- Para variações de data e fuso, abra a primeira sessão com `session`, `timezoneId` e `time`. Use `clock` seguido de `reload` para alterar a data vista pela interface no carregamento. Compare o estado observado antes e depois. O relógio do servidor e os temporizadores da aplicação continuam no tempo real.

Um `wait` vencido ou uma intervenção de rede incompleta aparece como erro de execução. Use sinais da aplicação para verificar que uma resposta foi processada antes de medir o estado final.

## Evidências e retomada

O JSON de saída traz `coverage`, `decisions`, `divergences`, `pending`, `stop` e `budget`. Cada decisão registra parâmetros usados, evidência de origem quando aplicável, alternativas adiadas e IDs de execução. Os resultados `reproduced` e `unconfirmed` descrevem o estado do replay. O plano reduzido, quando confirmado, tem seus próprios IDs de execução e replay. Consulte os planos, valores e artefatos selados com `qa evidence ID plan` e `qa evidence ID`.

`.qa/exploration.json` preserva decisões por hash da campanha. Reenvie a mesma configuração para retomar. Uma última execução selada é incorporada ao registro sem repetir suas ações. Uma execução interrompida sem resultado selado aparece como inconclusiva. A saída conserva a cobertura parcial quando o orçamento termina. O operador decide o que encaminhar a revisão.
