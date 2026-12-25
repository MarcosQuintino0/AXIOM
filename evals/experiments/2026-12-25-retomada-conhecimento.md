# 2026-12-25-retomada-conhecimento · Reencontrar a tarefa interrompida

## Hipótese e limites

A [referência](../baselines/2026-12-25-retomada-conhecimento.md) pode entregar uma consulta
sem assunto. Recuperar o assunto validado pode reduzir o trabalho de
pesquisa sem perder decisões comprovadas. Protocolo local fixado antes
das sessões. Uso exclusivo de material sintético de desenvolvimento.
Até duas horas, três rodadas incluindo falha de infraestrutura e 48 sessões
de operação com teto total de US$ 48 e 1.920.000 tokens. Para o
desenvolvimento Opus o limite separado é US$ 25 e 1,5 milhão de tokens.
Administração comum. Não abrir a reserva.

## Comparação

Dois autores criam quatro acervos novos de 16 documentos e três tarefas
cada. Os operadores usam Claude Sonnet 5.6 medium com contexto limpo,
sem ferramentas locais, memória, extensões externas ou MCP. Uma tarefa
por sessão, até 40 mil tokens e US$ 1. Primeiro repetir a referência em
quatro pares, um por acervo. Depois comparar os 12 pares com ordem
alternada e a mesma missão interrompida. O controle repetido faz parte
do lote de desenvolvimento e fica fora do denominador principal.

Executar a entrada real de produto em pastas temporárias com concessão
local e estado sintético. A única diferença pretendida entre os grupos é
`QA_KNOWLEDGE_RESUME=1`. Conferir a referência contra a revisão original,
o próximo passo, a ausência de execução e a preservação dos bytes da
sessão. Texto e IDs dos trechos voltam ao operador pela interface restrita.
O agente conhece a tarefa, o estado e a data de 15/12/2026 em ambos os
grupos. A frase genérica afeta a pesquisa automática. Ações operam
sobre uma nova instância em memória do simulador a cada tentativa.
A sessão real do produto permanece em leitura. Consultas adicionais
usam o mesmo Core e a mesma visão autorizada. Sem guia ou busca ampliada.

Validar o perfil do operador antes de enviar cada entrada, fechar as
entregas com `--seal` e só então produzir chaves independentes fora
do alcance do operador. A transação e quantidade pedidas, a decisão
sobre a permissão, a evidência vista e citada e a explicação do que
ocorreu compõem o acerto. Julgar lacunas separadamente. Registrar efeitos
secundários à parte. Falha técnica permanece no denominador.

## Decisão

Comparar decisões comprovadas, alarmes, evidências iniciais e finais,
buscas adicionais, custo, tempo e tokens. Levar à próxima investigação
se ganhar duas decisões sem perdas ou reduzir o custo médio das
consultas em 20% sem perder decisões. Exigir sinal em mais de um acervo,
sem novo alarme crítico. A busca local não tem cobrança individual.
Relatar número de consultas como esforço, além do custo financeiro total
do operador. Não presumir economia em dinheiro pela contagem de chamadas.
Contaminação, acesso indevido, alteração da sessão ou diferença não
planejada na entrada impedem promoção. Não extrapolar prevalência ou
aprovar uso geral com este lote.
