# Consultas e investigação em missões e entregas

Base `0c7435b`, Windows, Node 24.11.1. Pilotos de desenvolvimento em dados locais sintéticos separados da reserva formal. Planos do laboratório congelados antes das respectivas coletas em 22/12/2026. Janela de pesquisa até 04h de Brasília, três orquestrações Opus 5.6 e até oito milhões de tokens Claude com cache. Medidas de engenharia e CI separadas. Consultar [resultados e limites](../results/fluxo-investigacao.md).

## Consulta

No [EXP-0044](../experiments/EXP-0044.md), alternar as quatro condições em oito rodadas com seis produtos, seis arquivos, dez termos e dezoito referências por produto. Três pedidos por sessão. Relógio do cliente até receber JSON, incluindo abertura do processo no primeiro pedido e em cada uso avulso. Medir também até a saída. Sem limpar cache do sistema operacional. Conferir 80 arquivos, 30 repetições, trava, alteração, autorização, recuperação e contabilização. O filtro simples não implementa os controles da CLI.

| Mediana ou percentil | Mínimo em ms | Extraordinário em ms |
| --- | ---: | ---: |
| Primeiro pedido | 100 | 25 |
| Recorrente | 50 | 5 |
| Conjunto de três, por resposta | 75 | 10 |
| P95 das respostas | 150 | 30 |

Exigir 20% de ganho para introduzir alternativa opcional com resultados equivalentes. Para aceitar também termos diretos, comparar 174 recorrências por método em seis pares de sessões com a geração do arquivo incluída, exigir redução de 15%. Não misturar esta medida adicional com o conjunto original.

## Descoberta e custo

[EXP-0045](../experiments/EXP-0045.md) e [EXP-0048](../experiments/EXP-0048.md) usam grupos independentes de investigação em nove missões por bloco, com prompt profissional e com o mesmo prompt acrescido de três trechos da skill qa-investigar e consulta literal facultativa. Duas ordens inversas por par. Sonnet 5.6 medium com MCP local restrito. Até 14 turnos, 12 chamadas, 12 roteiros próprios de até dez ações, 150 segundos, 150 mil tokens e US$ 2 por sessão. Três pedidos por tela, três por chamado e três por alteração, três controles sem alvo inserido. Defeitos extras exigem comprovação. Conferir roteiros em processos novos contra simulador e referência, com juiz independente sem identificação dos grupos. Ausência de prova completa conta contra a aprovação.

[EXP-0046](../experiments/EXP-0046.md) e [EXP-0047](../experiments/EXP-0047.md) usam dois blocos de dois produtos com dez entregas cada. Três estratégias em ordem rotativa, histórico isolado por série, nova sessão por entrega, uma chamada opcional ao mesmo modelo com 60 segundos, 30 mil tokens, US$ 1. Os três casos de cada entrega têm resultados simulados previamente, inacessíveis à interpretação. Dupla comparação independente após gravar as previsões. No segundo estudo, pedido fixo de revisão integral para todos, sem o rótulo administrativo que invalidou notas no primeiro. Escolher o melhor controle completo e correto. Registrar todos. Um empate em zero não gera economia.

| Critérios de decisão para os dois pares de pilotos | Meta |
| --- | --- |
| Causas encontradas pelo controle | Preservar todas |
| Oportunidades críticas | 100% |
| Precisão com prova completa | Pelo menos 98% |
| Reprodução das evidências | Pelo menos 98% |
| Perdas críticas por memória vencida após mudança | Zero |
| Tempo e tokens na segunda entrega | Reduzir ambos em 20% |
| Tokens e custo acumulados em dez | Reduzir ambos em 30% |
| Tempo técnico em dez | Reduzir em 20% |
| Compensar custo inicial | Vantagem em tempo, tokens e custo até a quinta e na décima |
| Alvos em ambas as repetições da investigação | Pelo menos 90% |

Exigir oito critérios e preservar causas, críticos e controle de falsos positivos. A nova leitura usa a série com entradas variáveis e o protocolo de evidência corrigido. Preservar o primeiro placar. Medir separadamente tempo técnico agregado e custo estimado da CLI. Os valores excluem o trabalho de construção da infraestrutura, julgamento e manutenção humana. Não há comparação com um profissional humano.
