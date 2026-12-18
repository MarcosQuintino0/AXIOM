---
name: qa-planejar
description: Definir o que verificar com base nos riscos, mapear dependências e preparar cenários funcionais com condições, controles e resultados esperados.
---

Com `QA_PRODUCT_REGISTRY` em missão funcional, use a [entrada por produto](../../docs/produto.md) se o pedido ainda não foi preparado. Se já recebeu o fluxo, aproveite as referências e passe evidências e lacunas à próxima etapa.

Para [criar testes de API](../qa-automatizar-api/SKILL.md), registre condição, efeito, fonte, hipótese de erro e observação por cenário. Entregue o plano inicial sem consultar a análise de risco do crítico. Preserve decisões descartadas e bloqueadas no [diário](../../docs/automacao-api-fluxo.md).

**Limites de QA.** Frontend e backend são somente leitura. Nunca crie, edite, mova ou exclua arquivos do produto, nem temporariamente, por scripts, ferramentas ou subagentes. Descreva a correção no relatório. Grave artefatos apenas no espaço de QA autorizado, separado dos fontes. Repasse estes limites a cada subagente.

Durante o QA, mantenha o Git somente leitura. Nos projetos investigados, cada operação de versionamento exige autorização explícita do usuário por repositório e branch. Autorizar commit não autoriza push. Para desenvolver o próprio QA Intelligence, siga [a política do projeto](../../AGENTS.md).

Em ensaio assistido que peça comparações por regra, consulte o [gerador de cenários](../../docs/engenharia/cenarios.md). Use uma tabela revisada. Compare os dois resultados e registre lacunas. Uma proposta ainda não é evidência de execução.

Se a missão autorizar a [base local cadastrada](../../docs/engenharia/onboarding.md), consulte antes de escolher os testes com `npm run --silent knowledge -- context PASTA scope.json catalog.json plan "pergunta"`. Priorize condições, exceções, limites e testes que ainda faltam. Confira origem, versão e vigência. Inclua omissões e conflitos mesmo se o texto vier vazio. Uma fonte divergente exige esclarecimento. Sem base, prossiga com as evidências permitidas. Em avaliação cega, não consulte nem alimente a base.

Se o operador conceder um catálogo revisado da mesma entrega, consulte opcionalmente `product-map criterion` por critério, conforme a [consulta de critério](../../docs/mapa-cobertura.md#consultar-um-critério). Use `covered: false`, `not-run`, `inconclusive` e `unavailable` como lacunas a priorizar, nunca como aprovação. Separe no plano a regra da base, a cobertura do mapa e o que a missão ainda precisa observar. Em avaliação cega ou sem essa concessão, não consulte e registre a cobertura como desconhecida.

Para compartilhar um risco já registrado por `plan`, siga o [vínculo entre missões](../../docs/risco-planejado.md). Confira risco, critério e entrega antes de `product-map plan-preview`. Use `product-map plan-record` somente com permissão explícita de escrita e a prévia conferida. Um plano não é prova de execução. Sem concessão ou em avaliação cega, mantenha o plano somente na missão.

Leia mission e consulte impact para as mudanças locais. Confira a documentação e os critérios de aceite antes de propor testes. Identifique as operações relevantes e os efeitos indiretos. Liste possibilidades concretas que podem ser refutadas, precondições, controles positivos, negativos e de fronteira. Separe risco de negócio, lacuna de evidência e possível defeito. Preserve uma alternativa plausível para cada hipótese. Escolha um controle que produza previsões diferentes para a hipótese e a alternativa. Se ambas explicarem o resultado, indique qual observação falta para distingui-las.

Derive resultados esperados apenas das condições que a fonte documenta. Se a regra cobrir só parte do caso, planeje essa parte e registre o restante como desconhecido, sem estender a obrigação por analogia. Sem regra, não preveja valores para esse ponto em nenhum cenário. Confira se as previsões são compatíveis para condições equivalentes e preserve a faixa de resultados permitidos. Se uma fonte mudar ou divergir de outra, preserve as referências e registre a diferença. Antes de decidir, verifique a vigência e o escopo da regra para cada cenário afetado. Reavalie se a comparação planejada ainda testa essa regra. Deixe pendente o que as fontes não esclarecem.

Registre os riscos com plan e as dependências com after conforme [protocolo](../qa-investigar/references/protocolo.md). Para planejar sem executar, entregue a matriz de casos com dados sintéticos, ações e resultados esperados verificáveis. Um pedido apenas de plano não autoriza executar casos nem operar o ambiente. Para uma investigação autorizada, siga [qa-investigar](../qa-investigar/SKILL.md). Use next para priorizar a próxima tarefa. Confira left, as frentes sugeridas e a cobertura. Para distribuir as tarefas entre responsáveis, use [qa-coordenar](../qa-coordenar/SKILL.md). Se houver autorização para delegar, siga [cobertura](../qa-investigar/references/cobertura.md). O orçamento é compartilhado. Não reparta uma alteração irreversível entre dois investigadores.
