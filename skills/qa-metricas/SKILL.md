---
name: qa-metricas
description: Acompanhar painel de investigação, limites da missão e consumo informado por agente.
---

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Para acompanhar uma sessão fora do cliente mediado use watch no diretório autorizado. Para criar uma versão local de consulta execute dashboard. Consulte next para ver os riscos sem evidência e o orçamento restante. Atualize usage com amostras cumulativas reais do provedor por agente, sem somar cache duas vezes. Não invente consumo quando a telemetria faltar.

**Leituras, gravações e atribuição.** Leia a sessão autorizada com `qa dashboard`, `qa next` e `qa cost`. Grave apenas o consumo com `qa usage consumo.json` na própria sessão e o painel local gerado pelo dashboard. Registre uma amostra cumulativa por agente com um identificador estável. O valor de `cached` já faz parte de `input`. Não o some ao total. Atribua cada chamada a um único agente e a uma única sessão. Não copie o consumo de um subagente para o coordenador nem o de uma missão produtora para a consumidora de um [risco planejado](../../docs/risco-planejado.md). Sem telemetria, marque o agente como sem medição.

As métricas descrevem a missão e não o produto. Não leia o acervo, catálogos ou índices privados para compor o painel. A cobertura vem do [mapa](../../docs/mapa-cobertura.md), e uma referência de plano ou de índice não conta como teste, critério ou achado.

Apresente separadamente experimentos, erros técnicos, divergências, achados confirmados, pendências, duplicatas, revisões e regressões. Em avaliações cegas, só o operador confere os casos conhecidos depois de selar os resultados. Informe tempo corrido e tempo por agente separadamente. Explique limitações e evite extrapolar uma taxa local para outros produtos.
