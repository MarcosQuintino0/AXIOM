# Mapa dos módulos

O [diagnóstico funcional](diagnostico-funcional.md) usa diagnosis para conferir observações e transition para reproduzir efeitos tardios em scripts/observatory/missions.

A [busca de engenharia](retomada-3-1.md) usa search e evaluation, ao lado da conferência de conteúdo em delivery e do controle local em dispatch, sob scripts/observatory/missions.

O [laboratório reproduzível](fase-3-1.md) liga a simulação de persistência e o adaptador sintético à conferência de séries no observatório. Nenhum módulo do produto depende do laboratório.

A [avaliação de investigação](fase-3.md) mapeia o papel do operador, do kit e do juiz em cada etapa.

A [conferência de eventos](eventos.md) é opcional e pertence ao observatório de engenharia.

A [prontidão do cliente](prontidao.md) pertence à engenharia do observatório. Não participa da execução do produto.

A CLI recebe a missão e despacha comandos para coleta, investigação e
acompanhamento. O código TypeScript fica em `src/` e o build gera JavaScript e
declarações em `dist/`. O lançador `src/cli.mjs` encaminha para `dist/cli.js`.
O pacote também expõe `axiom-qa/regression` para testes de regressão.

```mermaid
flowchart LR
  Operator["Operador ou agente com skill"] --> CLI["src/cli.ts · comandos"]
  Mission["mission.json"] --> Core["src/core · política e sessão"]
  CLI --> Core
  Core --> Contracts["src/contracts · contratos compartilhados"]
  Domain --> Contracts
  CLI --> Context["src/context · evidências e impacto"]
  CLI --> Domain["src/modules · regras e fluxo de QA"]
  Domain --> Context
  Domain --> Tools["src/tools · execução e observação"]
  Context --> Sources["Fontes, Git declarado e chamado"]
  Tools --> Lab["UI e API do laboratório"]
  Domain --> Core
  Core --> Artifacts[".qa · estado e evidências"]
```

| Mudança | Onde começar | Como verificar |
| --- | --- | --- |
| Automação preventiva | [Comandos de automação](../../src/modules/automation/index.ts) e [orientação](../automacao.md). | Verifique a decisão, as duas camadas, conflitos de atualização e a entrega com evidência incompleta. |
| Entrada, escopo e estado | [CLI](../../src/cli.ts), [tipos da missão e sessão](../../src/core/types.ts), [política](../../src/core/policy.ts) e [transação](../../src/core/session/transaction.ts). | Teste o comando com uma missão válida e com entrada rejeitada. Para persistência, exercite retomada e leitura de estado existente. |
| Contexto, diff e inteligência | [Coletor](../../src/context/index.ts), [impacto](../../src/context/impact.ts) e [comandos de inteligência](../../src/modules/intelligence.ts). O [grafo](../../src/context/intelligence-graph.ts) reúne sinais, regras e achados com proveniência. | Verifique caminhos declarados, limites, lacunas, invalidação e associação de hipóteses a evidências. |
| Planejamento e execução | [Planejamento](../../src/modules/planning.ts) valida planos, limites e vínculos. [Investigação](../../src/modules/investigation.ts) usa os mesmos [limites de execução](../../src/core/run-limits.ts) em `preflight` e `run`. Apenas a execução reserva uma tentativa. [Navegador](../../src/tools/browser.ts) executa passos declarativos. | Exercite `run` com um controle e um caso divergente. Ao mudar um passo, siga o protocolo em [experimentos](../experiments.md) e verifique a ação real no laboratório. |
| Comparação e cobertura | [Comparação](../../src/modules/compare.ts), [cobertura](../../src/modules/coverage.ts), [fluxos](../../src/modules/flows.ts) e [exploração](../../src/modules/exploration.ts). | Compare evidências das mesmas ações nas duas versões. Verifique se o resultado distingue observação, lacuna e inferência. |
| Mapa do produto | [Comando](../../src/modules/product-map/index.ts), [contrato](../../src/contracts/product-map.ts) e [fluxo de cobertura](../mapa-cobertura.md). | Verifique fontes parciais, isolamento de entregas, comparação revisada, execução e navegação sem scripts. |
| Fechamento e regressão | [Relato](../../src/modules/report.ts), [guia](../../src/modules/guide/model.ts), [revisão](../../src/modules/review.ts), [ciclo](../../src/modules/lifecycle.ts) e [executor de regressão](../../src/modules/lifecycle-regression.ts). | Exercite fechamento, revisão e reteste com os artefatos da sessão. Ao mudar o executor, rode o teste gerado no formato documentado em [ciclo](../ciclo.md). |
| Testes de segurança | [Comando](../../src/cli/security.ts), [política de escopo](../../src/modules/security/scope.ts), [mapa da superfície](../../src/modules/security/surface/index.ts) e [relatório](../../src/modules/security/report/render.ts). | Exercite a recusa de missão inválida, a extração do mapa em uma árvore sintética e o relatório com conteúdo hostil. Consulte o [módulo de segurança](../seguranca/modulo.md). |
| Apresentação local | [Painel](../../src/modules/dashboard.ts), [central](../../src/modules/center.ts) e [renderização do guia](../../src/modules/guide/render.ts). | Abra a saída local com dados sintéticos e confira os estados vazio, preenchido e indisponível. |

## Quem é responsável por cada decisão

| Se a mudança for em | Comece por |
| --- | --- |
| Comando novo | `src/cli/workspace.ts` e o grupo de comandos em `src/cli/`. Deixe `src/cli.ts` cuidar da entrada e da saída. |
| Formato da missão ou sessão | `src/core/types.ts` e os leitores de `src/core/session/`. A análise interna de histórico pode dispensar URL e instrução. Os comandos de sessão da CLI exigem os dois campos. |
| Acesso simultâneo, histórico e retomada | `src/core/session/lock.ts`, `history.ts`, `state.ts` e `transaction.ts`. Verifique se uma falha preserva o arquivo anterior. |
| Leitura e gravação | `src/core/persistence/`. Importe a operação específica. `src/core/store.ts` mantém compatibilidade com consumidores antigos. |
| Resumo de evidências | `src/core/presentation.ts`. Teste limites, ordem, deduplicação e conservação dos dados completos. |
| Observação pelo navegador | `src/tools/browser.ts` coordena os módulos `browser-*.ts`. Uma regra de CSV pertence a `browser-csv.ts`. |
| Fluxo de investigação | `src/modules/investigation/` registra execução e fechamento. `src/modules/lifecycle/` trata evidências persistidas, reteste e automação. |

A CLI pode chamar os módulos. Os módulos podem chamar contexto e ferramentas,
que não podem depender dos módulos nem da CLI. O núcleo só depende de contratos
e de suas próprias unidades entre as camadas da aplicação. Os contratos ficam
independentes das outras camadas. Veja os [controles de qualidade](qualidade.md).

## Extensão por módulo

O [guia modular](modulos/README.md) traz o mapa dos dois ambientes, a
correspondência entre nomes conceituais e diretórios, os limites de dependência
e uma página por camada. Para acrescentar uma capacidade sem alterar o
coordenador, siga o [roteiro de extensão](extensao.md). Cada área declara sua
capacidade em `capability.json` e `npm run architecture:index` gera o índice
comum, conferido por `npm run lint:architecture`. A decisão está no
[ADR 0035](../arquitetura/decisoes/0035-capacidades.md).

## Evolução do código

1. Localize o comando, o tipo de entrada e o artefato afetado. Valide dados de
   JSON na fronteira e mantenha a operação de negócio no módulo responsável.
   Preserve os campos já consumidos por clientes e os artefatos de sessões
   anteriores.
2. Exercite a mudança em uma missão sintética autorizada. Para uma alteração em
   `run`, por exemplo, confirme a validação do plano, a observação retornada e
   o resultado persistido. Use `npm run example` para verificar o ciclo
   integrado em laboratório.
3. Execute `npm run antes-de-enviar` e siga os [padrões de engenharia](padroes.md).
   Atualize as instruções que o operador usa quando mudar um comando ou
   contrato.

## Responsabilidade na coordenação

O cliente interpreta o pedido. A skill orienta a divisão das entregas. O comando prepara a missão, cada módulo responde pelo contrato que declara e o coordenador concilia evidências. A permissão é verificada por operação. No [ensaio de coordenação](fase-2-2.md), uma ponte externa restringiu as ações e apresentou as fontes. A lista leve e a releitura foram intervenções no cliente, sem alterar o algoritmo de distribuição.

## Ver também

- [Decisões da Fase 2.1 por requisito](fase-2-1.md)
- [Decisões da Fase 2.2 por requisito](fase-2-2.md)
- [Avaliadores independentes por área](avaliadores.md)
- [Matriz de alcance da Fase 2.3](fase-2-3.md)
