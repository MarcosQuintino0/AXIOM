# 0058 · Canais de investigação

Estado · Aceita · 2026-12-22

## Contexto

Um cliente que conduz várias operações na mesma missão paga a inicialização da CLI e dos módulos a cada processo. O [canal de lotes literais](0055-consulta-sequencial.md) não cobre leituras diretas, perguntas abertas nem a execução de planos. A qualidade da evidência tem prioridade sobre a economia.

## Decisão

Adicionar dois [canais locais opcionais](../../investigation-intelligence.md#pedidos-sequenciais) com entrada e saída JSON por linha. Cada processo atende apenas uma missão. Vincular a identidade da sessão e o hash da missão sob a trava do comando. Recarregar dados e validar permissões e orçamento em cada pedido. Não introduzir um servidor permanente ou guardar respostas de cliente.

Em consultas, os campos do pedido distinguem leitura direta, chaves exatas e relevância. Preservar as lacunas da operação escolhida. Não converter perguntas em chaves literais por heurística. Em experimentos, aceitar planos locais ou identificadores de reprodução. Manter o ciclo completo de navegador, prova e estado por roteiro. Falhas técnicas encerram o canal de execução, sem reenvio implícito.

## Consequências

O cliente integra os canais explicitamente. Uma chamada isolada pode continuar avulsa. A abertura não precisa incluir novas instruções extensas. O retorno a comandos individuais não exige conversão de dados. O comportamento da investigação precisa de avaliação própria antes de selecionar esta estratégia por padrão. Reutilizar o navegador, ampliar fontes ou substituir uma prova por diferenças não faz parte deste contrato.
