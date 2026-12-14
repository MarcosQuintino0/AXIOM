# Mapa dos módulos

A CLI recebe a missão e despacha comandos para coleta, investigação e
acompanhamento. O código TypeScript fica em `src/` e o build gera JavaScript e
declarações em `dist/`. O lançador `src/cli.mjs` encaminha para `dist/cli.js`.
O pacote também expõe `qa-intelligence/regression` para testes de regressão.

```mermaid
flowchart LR
  Operator["Operador ou agente com skill"] --> CLI["src/cli.ts · comandos"]
  Mission["mission.json"] --> Core["src/core · política e sessão"]
  CLI --> Core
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
| Entrada, escopo e estado | [CLI](../../src/cli.ts), [tipos da missão e sessão](../../src/core/types.ts), [política](../../src/core/policy.ts) e [persistência](../../src/core/store.ts). | Teste o comando com uma missão válida e com entrada rejeitada. Para persistência, exercite retomada e leitura de estado existente. |
| Contexto, diff e inteligência | [Coletor](../../src/context/index.ts), [impacto](../../src/context/impact.ts) e [comandos de inteligência](../../src/modules/intelligence.ts). O [grafo](../../src/context/intelligence-graph.ts) reúne sinais, regras e achados com proveniência. | Verifique caminhos declarados, limites, lacunas, invalidação e associação de hipóteses a evidências. |
| Planejamento e execução | [Planejamento](../../src/modules/planning.ts) valida planos, limites e vínculos. [Investigação](../../src/modules/investigation.ts) registra a execução. [Navegador](../../src/tools/browser.ts) executa passos declarativos. | Exercite `run` com um controle e um caso divergente. Ao mudar um passo, siga o protocolo em [experimentos](../experiments.md) e verifique a ação real no laboratório. |
| Comparação e cobertura | [Comparação](../../src/modules/compare.ts), [cobertura](../../src/modules/coverage.ts), [fluxos](../../src/modules/flows.ts) e [exploração](../../src/modules/exploration.ts). | Compare evidências das mesmas ações nas duas versões. Verifique se o resultado distingue observação, lacuna e inferência. |
| Fechamento e regressão | [Relato](../../src/modules/report.ts), [guia](../../src/modules/guide/model.ts), [revisão](../../src/modules/review.ts), [ciclo](../../src/modules/lifecycle.ts) e [executor de regressão](../../src/modules/lifecycle-regression.ts). | Exercite fechamento, revisão e reteste com os artefatos da sessão. Ao mudar o executor, rode o teste gerado no formato documentado em [ciclo](../ciclo.md). |
| Apresentação local | [Painel](../../src/modules/dashboard.ts), [central](../../src/modules/center.ts) e [renderização do guia](../../src/modules/guide/render.ts). | Abra a saída local com dados sintéticos e confira os estados vazio, preenchido e indisponível. |

## Evolução do código

1. Localize o comando, o tipo de entrada e o artefato afetado. Valide dados de
   JSON na fronteira e mantenha a operação de negócio no módulo responsável.
   Preserve os campos já consumidos por clientes e os artefatos de sessões
   anteriores.
2. Exercite a mudança em uma missão sintética autorizada. Para uma alteração em
   `run`, por exemplo, confirme a validação do plano, a observação retornada e
   o resultado persistido. Use `npm run example` para verificar o ciclo
   integrado em laboratório.
3. Execute `npm run check` e siga os [padrões de engenharia](padroes.md).
   Atualize as instruções que o operador usa quando mudar um comando ou
   contrato.
