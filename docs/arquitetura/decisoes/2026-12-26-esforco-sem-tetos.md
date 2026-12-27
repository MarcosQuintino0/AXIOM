# 2026-12-26-esforco-sem-tetos · A equipe define o esforço de cada investigação

Estado · Aceita · 2026-12-26

## Contexto

O operador escolhe quem participa da investigação. Antes a mesma escolha definia o tempo ativo permitido e o orçamento. Uma resposta demorada podia ser interrompida mesmo quando a investigação ainda tinha tempo disponível.

## Decisão

Esta decisão substitui os tetos da [central de investigações](2026-12-25-central-investigacoes.md) e das [investigações reais](2026-12-25-investigacoes-reais.md). O painel aguarda o cliente de IA até ele concluir, falhar ou ser interrompido. Isso vale para chamados, revisões, retestes, sugestões de Claude ou Codex e [falhas da automação](../../axiom-falhas.md). A AXIOM não passa orçamento ao cliente e não encerra a missão por duração ou valor acumulado.

As permissões de acesso, o cancelamento, os critérios de validade, o número de novas tentativas para respostas inválidas e a proteção contra saída excessiva continuam em vigor. As esperas técnicas das operações de rede, de navegador e de captura de evidências continuam independentes do tempo de resposta da IA.

## Consequências

O tempo ativo e os custos informados são dados de acompanhamento. Um custo ausente continua desconhecido. Uma resposta que nunca chega pode exigir cancelamento manual. O provedor ainda pode cobrar e aplicar cotas.

Na migração, remova `AXIOM_MISSION_MAX_USD` do ambiente. Seu valor não tem mais efeito. Se precisar de controle de gasto, configure-o no provedor antes de habilitar os agentes. Ao retomar uma tentativa, o motor ignora os tetos antigos e conserva os registros. Tentativas encerradas permanecem encerradas e exibem o motivo original.

Antes de atualizar, faça uma cópia dos dados com o painel fechado. Para voltar à versão anterior, restaure essa cópia. A versão antiga exige o campo de prazo da equipe que deixou de ser gravado.

Impacto na versão · mudança incompatível na configuração durante a fase 0.x, para o próximo MINOR.
