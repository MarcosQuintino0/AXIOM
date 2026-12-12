# Comparar versões no laboratório

`qa compare comparacao.json` executa o mesmo plano declarativo na referência e na candidata. Cada versão e largura usa pelo menos dois contextos Chromium novos. A ordem alterna entre referência e candidata nas rodadas. O resultado registra as observações, a classificação, os tempos, os planos executados e as evidências sob `.qa/comparisons/C1/`.

## Escopo e massa

Preencha `url` e `version` da referência na missão. Autorize a candidata em `comparison.targets`. Use duas origens HTTP(S) locais, uma para cada versão, com a mesma rota inicial, consulta e fragmento. O executor usa somente a origem da versão em execução. Rotas absolutas do plano que apontam para a referência são adaptadas para a candidata.

```json
{
  "mode": "ticket",
  "prompt": "Verificar a atualização da tela de estoque",
  "environment": "lab",
  "authorized": true,
  "url": "http://127.0.0.1:4101/stock",
  "version": "1.4.0",
  "comparison": {
    "targets": [{ "version": "1.5.0", "url": "http://127.0.0.1:4102/stock" }],
    "fixtures": ["inventory-reserved"],
    "versionCheck": { "url": "/version", "path": ["build"] }
  }
}
```

`versionCheck` é opcional. Quando configurado, cada execução exige HTTP 200 e a versão registrada no campo indicado, antes dos passos do cenário. Use `path: []` se a resposta JSON for a própria string da versão. O relatório registra `identity: "endpoint"` quando a sondagem foi configurada e `identity: "mission"` quando as versões vêm da declaração do operador. Consulte os problemas por largura para verificar falhas na sondagem.

Use `fixture` com o identificador da massa, a preparação e as confirmações `synthetic: true` e `isolated: true`. Se a missão listar `comparison.fixtures`, use um dos identificadores autorizados. Antes de repetir ações que alteram o produto, prepare o estado inicial em cada rodada. Declare `fixture.preconditions` para interromper uma rodada quando uma leitura do plano encontrar um estado incompatível. Cada item indica o número de `step`, um `path` opcional no valor retornado pelo executor e o valor `equals` esperado. A verificação ocorre imediatamente após a leitura. O executor registra as diferenças nas precondições como inconclusivas.

Passos `database` exigem o grant de tabelas e colunas em `mission.database` e um `databasePath` no alvo correspondente. Os dois caminhos precisam referenciar arquivos SQLite distintos dentro da pasta da missão. SQLite permanece em modo de leitura e os parâmetros declarativos seguem a [referência do executor](experiments.md).

## Plano e oráculos

Envie `steps` ou `replay: "E1"`. Um replay usa o plano de um experimento concluído da mesma missão. O módulo confere os hashes do plano e do resultado de origem e executa novamente nas duas versões. Use números de passo a partir de 1, conforme o plano original.

```json
{
  "candidate": { "version": "1.5.0", "url": "http://127.0.0.1:4102/stock" },
  "fixture": {
    "id": "inventory-reserved",
    "setup": "Mesma carga de estoque sintética restaurada nos dois ambientes",
    "synthetic": true,
    "isolated": true,
    "preconditions": [{ "step": 1, "path": ["body", "fixture"], "equals": "inventory-reserved" }]
  },
  "steps": [
    { "action": "api", "url": "/api/stock" },
    { "action": "text", "target": "h1" },
    { "action": "download", "target": { "role": "link", "name": "Exportar" } }
  ],
  "viewports": [{ "id": "desktop", "width": 1280, "height": 720 }, { "id": "mobile", "width": 390, "height": 844 }],
  "checks": [
    { "id": "quantity", "at": 1, "path": ["body", "quantity"], "rule": { "expectation": "preserve", "baseline": 50, "source": "EST-41 saldo disponível" } },
    { "id": "title", "at": 2, "rule": { "expectation": "change", "baseline": "Estoque", "candidate": "Itens", "source": "EST-52 novo texto da página" } },
    { "id": "csv", "at": 3, "path": ["rows"] },
    { "id": "layout", "at": "layout", "path": ["overflow", "x"], "rule": { "expectation": "preserve", "baseline": 0, "source": "EST-66 sem rolagem horizontal" } },
    { "id": "aria", "at": "accessibility" },
    { "id": "appearance", "at": "screenshot", "visual": { "channelTolerance": 12, "maxChangedRatio": 0.001, "maxNoiseRatio": 0.0005 } }
  ]
}
```

Sem `checks`, a comparação observa valores de UI, API, CSV, SQLite, rede e asserções presentes nos passos. Também verifica a captura final, a árvore ARIA final e o excesso de largura do documento. Ao informar `checks`, escolha as observações relevantes para o veredito. Os resultados das execuções continuam disponíveis para inspeção. `path` seleciona um campo ou posição no valor capturado. Arrays preservam a ordem por padrão. Use `mode: "unordered"` para comparar uma lista com as mesmas ocorrências em qualquer ordem. Linhas SQLite sem ordenação explícita são sempre comparadas sem ordem. Uma observação truncada é inconclusiva.

| Status | Critério |
| --- | --- |
| `unchanged` | Valor estável nas duas versões ou dentro da tolerância declarada. |
| `regression` | Regra de preservação documentada violada em todas as repetições da candidata. Também se aplica a uma asserção de produto com fonte documentada que passa repetidamente na referência e falha na candidata usando o mesmo esperado. |
| `expected-change` | Uma fonte documenta a mudança e as duas versões reproduzem os valores previstos. |
| `inconclusive` | Falta de expectativa documentada para uma diferença, evidência incompleta, comportamento instável ou precondição incompatível. |

`rule.source` indica o requisito, chamado ou referência que sustenta o veredito. `rule.expectation: "preserve"` usa o valor estável da referência e pode exigir um valor `baseline` explícito. `rule.expectation: "change"` exige `baseline` e `candidate` distintos. Para usar uma asserção já declarada no plano como oráculo, indique a fonte em `source` no pedido ou no plano do replay. O resumo geral prioriza `regression`, seguido de `inconclusive`, `expected-change` e `unchanged`. Os resultados de cada verificação continuam disponíveis mesmo quando o resumo tem outra classificação.

## Visual, acessibilidade, largura e tempo

- **Visual.** `at: "screenshot"` usa a captura PNG final de cada execução. `channelTolerance` indica a diferença por canal acima da qual um pixel é contado. `maxChangedRatio` e `maxNoiseRatio` são frações da área medida de 0 até menos de 1. Por padrão, o limiar de canal é 12 e as frações têm tolerância zero. Use `visual.region` com `x`, `y`, `width` e `height` em pixels da captura, se houver uma área a preservar. O relatório inclui proporção, quantidade, diferença média por canal, caixa da mudança, até 12 regiões da grade de 64 pixels e PNG com as áreas alteradas em rosa. A classificação também usa as diferenças entre repetições da mesma versão. Uma mudança visual prevista exige os hashes SHA-256 das capturas aprovadas como `rule.baseline` e `rule.candidate`.
- **Acessibilidade.** `at: "accessibility"` compara a árvore semântica final, incluindo título e rota. As linhas adicionadas e removidas ajudam a encontrar mudanças de papel, nome ou conteúdo acessível. Um passo `snapshot` observa um ponto intermediário do fluxo. Use asserções de papel, estado e foco quando fizerem parte do requisito. A árvore ARIA cobre uma parte da avaliação de acessibilidade.
- **Responsividade.** `viewports` aceita até quatro larguras e alturas. Cada par controla os pixels CSS da janela na sessão. `at: "layout"` verifica a geometria final do documento. `geometry` dentro do plano mede elementos específicos, excesso de largura, recorte e posição relativa à janela. Os resultados cobrem as larguras e os estados executados no Chromium.
- **Tempo.** O relatório inclui mediana, mínimo, máximo e amostras da execução. Para aplicar um limite ao plano (`at: "duration"`) ou a um passo (`at` numérico), use `repeats: 3` ou mais e `timing` com `maxIncreaseMs`, `maxIncreaseRatio` e uma regra `preserve` com fonte. Uma regressão exige que a menor amostra da candidata ultrapasse a maior da referência nos dois limites. Uma distribuição que cruza os limites é inconclusiva. A duração inteira inclui a inicialização do navegador e a coleta de evidências.

Estabilize as telas com condições observáveis e use o mesmo Chromium, fontes locais, dados e condições de rede. Animações, relógio e conteúdo variável podem afetar capturas. O executor bloqueia recursos fora da origem autorizada e mantém esse contexto nos logs. A imagem corresponde ao viewport na sessão ativa ao final do plano.

## Histórico e evidências

Use `qa compare` para listar as comparações da missão. Use `qa compare consulta.json` com `{"id":"C1"}` para reler o registro. A consulta confere os hashes do pedido, planos, resultados e artefatos listados. Um registro iniciado sem resultado final aparece como `interrupted`.

Cada rodada consome o orçamento compartilhado da missão. Abertura, verificação de versão, precondições e medição de layout entram na contagem de ações. Com duas larguras e duas repetições, a comparação usa oito execuções. Planos com passos auxiliares precisam caber no limite de 100 ações por execução.
