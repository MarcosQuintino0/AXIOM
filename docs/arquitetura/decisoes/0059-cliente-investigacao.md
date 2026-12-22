# 0059 · Conexão local e medição por operação

Estado · Aceita · 2026-12-22

## Contexto

Os [canais sequenciais](0058-canais-investigacao.md) exigem um adaptador. É possível uma IA não ter acesso a eles ou gastar tempo reiniciando o programa. O catálogo informa disponibilidade. Para priorizar trabalho, é preciso observar a operação que chegou à missão e saber se o processo já havia sido utilizado.

## Decisão

Oferecer uma conexão [MCP por entrada e saída padrão](../../cliente-investigacao.md) iniciada pelo cliente, limitada a uma missão local. A conexão reutiliza as operações de consulta e de execução da CLI. Manter a escolha da intenção com o modelo. Fornecer somente consultas por padrão. Limitar execução a planos explicitamente listados pelo operador, conferir o conteúdo autorizado e prender a reprodução ao plano registrado durante a conexão. Isolar cada navegador e interromper novas execuções em caso de falha técnica.

Acrescentar aos eventos da sessão a propriedade opcional `usage` com código de operação, canal e indicador de reuso. Gravar apenas após conferir a identidade sob a trava. Não enviar os eventos a outro serviço. O relatório local usa nomes fixos e não repete parâmetros recebidos. Não atribuir a registros antigos uma rota que eles não informam.

## Consequências

O cliente precisa conectar o servidor da missão e permitir as consultas. Uma vez conectado, cada solicitação usa o mesmo processo sem uma instrução de otimização do QA. O registro não vê as chamadas bloqueadas no próprio cliente. A evidência de uso com alternativas e a diferença entre custo interno e de atendimento estão no [ensaio de desenvolvimento](../../../evals/results/uso-investigacao.md). Manter os canais manuais. Reavaliar antes de ampliar o conjunto exposto ou de mudar os padrões do cliente.
