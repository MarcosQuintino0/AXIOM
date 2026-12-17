# 0005 · Encerrar o worktree junto com a tarefa

Estado · Aceita · 2026-12-16

## Contexto

Depois da consolidação havia apenas duas branches, mas 38 pastas auxiliares ainda ocupavam espaço. Um checkout limpo pode guardar um commit sem branch, evidências ignoradas ou um ambiente em uso. Apagar por idade ou ao detectar o merge colocaria esses dados em risco.

## Decisão

O agente usa o checkout disponível quando ele estiver livre. Se precisar de isolamento, cria uma pasta temporária para a tarefa. O mesmo agente executa a [limpeza no fechamento](../../governanca/branches.md#limpeza-no-fechamento) após a [confirmação da entrega](0002-entrega.md). Um bloqueio ou uma exceção de retenção exige motivo, responsável e condição para nova conferência.

## Consequências

Uma tarefa concluída deixa a pasta principal e as áreas ainda necessárias. Não há agendamento, exclusão por tempo ou aprovação extra para remover a cópia temporária própria que passou nas verificações. O agente confere dados ignorados e o resultado da remoção. Reavaliar se pastas sem responsável voltarem a se acumular ou se o custo de recriar ambientes superar o benefício.
