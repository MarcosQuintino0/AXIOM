# Calibração de atendimentos sucessivos

22/12/2026 · Windows, Node 24.11.1. Revisão de contexto `faae61d5b0c2cd47594a9bfb645538cc70f78562`. O [objetivo permanente](../../docs/investigation-intelligence.md#objetivo-permanente) orienta a escolha de casos. Os [pilotos anteriores](../results/fluxo-investigacao.md) mediram a busca opcional em missões pequenas. Não há nesses recortes uma medida de reaproveitamento de correções em chamados de naturezas diferentes. Não usar zero como referência de benefício.

A primeira referência técnica é a reprodução pareada de cada roteiro no simulador afetado e no corrigido. Como controle negativo, manter a contagem de relatos e trocar a identidade do defeito. Na versão corrigida, tentar confirmar um reparo com uma sequência que também terminava corretamente antes da mudança. Para o histórico, usar dois registros no mesmo atendimento, só um com data coberta pela orientação.

Dois produtos sintéticos de desenvolvimento, cinco momentos por produto, sem conversas anteriores. O operador separa data de negócio, data do atendimento, revisão e versão instalada. A única informação persistida para reutilização é a orientação sintética fornecida depois de fechar cada atendimento. O operador predefine o tópico e as permissões. Um termo parecido não concede acesso.

Até três passagens técnicas em uma hora. No cliente, até doze processos incluindo duas repetições técnicas permitidas somente em falha na abertura. Limite de 120 segundos, 110 mil tokens e US$ 1 por processo, com verificação de consumo ao final. Dois processos simultâneos no máximo, janela de vinte minutos. Encerrar em falha de supervisão, ausência de fechamento ou perda de isolamento. Não refazer um diagnóstico ruim para melhorar a contagem.

## Chamado aberto

Ensaio adicional após a calibração. Três processos novos do mesmo cliente, um chamado, 12 chamadas por processo, até sete comandos por roteiro incluindo uma consulta final. Limites de 120 segundos, 110 mil tokens e US$ 1 estimado por processo, em até vinte minutos. Encerrar em falha técnica ou de isolamento. Sem repetição seletiva. Congelar a nova entrada antes da execução. A referência passa a ser o resultado da sequência efetivamente escolhida sobre a versão corrigida.

Amostra conhecida de desenvolvimento. A avaliação competitiva requer outros casos, referência profissional completa e validação independente. Não incluir estes resultados no [placar de dez entregas](../../docs/engenharia/valor-investigacao.md).
