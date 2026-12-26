# 2026-12-26-leitura-e-notas-por-chamado · A pessoa pede a Release Note por chamado

Estado · Aceita · 2026-12-26

## Contexto

O painel de [investigações](2026-12-25-central-investigacoes.md) preparava uma nota quando um reteste passava. Um chamado pode dispensar uma nota, exigir uma antes dos testes ou passar por várias tentativas. Os testes podem até descobrir outro defeito. Publicar esse achado como descrição da mudança comunicaria algo diferente do pedido original.

## Decisão

Na web, a pessoa escolhe o chamado recebido e aciona a solicitação. A chave considera o produto e o chamado. A pessoa pode alterar ou desfazer a escolha de tipo. Abrir uma tela, receber um chamado, investigar, revisar e retestar preservam essa escolha. O relato técnico segue seu próprio fluxo de revisão.

A tela de Release Notes consulta os dados de origem do chamado. A solicitação guarda a referência e o tipo escolhido. Evidências, alterações de código, hipóteses, defeitos adicionais, respostas dos agentes e tentativas ficam fora da entrada editorial. Os modelos de **BUG**, **Melhoria** e **Atendimento legal** aguardam definição pelo proprietário. Até lá, salvar registra a intenção local, sem escrever, aprovar ou publicar um texto. Registros antigos de nota permanecem históricos, sem autorização de envio. Esta decisão substitui a geração automática no painel e preserva os contratos da CLI.

O painel agrupa o histórico pelo chamado e mantém a prova ligada à [execução do caso](2026-12-26-provas-do-chamado.md). O resultado resume o que os registros sustentam. Casos que falharam não contam automaticamente como defeitos distintos. O último agente a escrever não define a conclusão. As leituras individuais continuam disponíveis para auditoria. A apresentação distingue o pedido, a hipótese de impacto, as verificações, a discordância e as lacunas.

## Consequências

Uma correção validada pode encerrar a investigação sem pendência editorial. O dado salvo nesta etapa não autoriza geração futura em lote. Ao definir os modelos, será preciso conferir a revisão do chamado de origem e a decisão de publicar. O painel continua local. A identificação da origem simulada deve permanecer visível.

Impacto MINOR no ciclo aberto. Para reverter, preservar o armazenamento, restaurar as telas por PR e manter os envios legados desativados até revisão explícita.
