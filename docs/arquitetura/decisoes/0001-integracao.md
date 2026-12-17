# 0001 · Integração conduzida pelo agente

Estado · Aceita · 2026-12-13

## Contexto

Na data da decisão, o repositório privado não dispunha de proteção de branches no plano contratado. O proprietário precisava manter o controle da publicação sem aprovar manualmente cada integração.

## Decisão

O proprietário controla a publicação em main. As mudanças solicitadas evoluem em branches de tarefa e chegam à develop por PR com evidência e revisão. Usamos workflows somente leitura e um comando local conservador de merge. O agente que conhece o pedido decide se o parecer e o escopo autorizam executar o comando. Os workflows não recebem credenciais de escrita e a CLI investigativa continua separada.

## Consequências

O custo dessa escolha é depender de um agente ativo e da disciplina dos demais clientes Git. Reavaliar regras nativas quando disponíveis. Não ativar integração automática indiscriminada ou aprovação do próprio PR por um bot.
