# Uso de ferramentas na investigação

[EXP-0060](../experiments/EXP-0060.md) · [Método](../baselines/uso-investigacao.md) · [Guia de conexão](../../docs/cliente-investigacao.md) · 22/12/2026

## Onde investir

No piloto anterior com dez missões do kit, 21 pedidos do modelo originaram 55 execuções. O encerramento ordenou oito reproduções internas. Executar e reproduzir concentraram 95,79% do tempo somado dos processos da CLI. As notas foram consultadas pelo adaptador em todas as missões e não entram no tempo da CLI. Não somar tempos de camadas sobrepostas.

| Operação interna | Missões | Operações | Tempo com inicialização |
| --- | ---: | ---: | ---: |
| Executar roteiro | 10/10 | 55 | 87,68 s |
| Reproduzir roteiro | 8/10 | 8 | 13,32 s |
| Encerrar investigação | 10/10 | 10 | 1,79 s |
| Ler documento | 10/10 | 10 | 1,22 s |
| Abrir missão | 10/10 | 10 | 1,15 s |
| Consultar fontes | 2/10 | 2 | 0,29 s |

A busca exata não estava disponível naquele adaptador. No piloto de leitura da [rodada anterior](canais-investigacao.md), cada uma das 12 missões com skill completa e transporte automático acionou a leitura. Houve 48 arquivos lidos e uma missão com busca literal. A frequência muda com o tipo de tarefa. Priorizar o executor em testes com navegador e a leitura em análise documental. Medir de novo em acervos grandes antes de retirar buscas.

## Escolha em clientes reais com missões sintéticas

No Claude Code, o pedido não mencionava ferramentas. A configuração nativa oferecia Read, Glob e Grep. Com os dois caminhos disponíveis, o modelo escolheu o MCP nas seis missões. As duas configurações com o kit fizeram uma abertura e duas leituras por missão. As 36 operações chegaram ao servidor e as 24 leituras reutilizaram o processo. Não houve execução de roteiro por esses modelos.

| Claude Code | Pareceres corretos | Sessões com MCP | Tokens | Tempo somado | US$ de lista |
| --- | ---: | ---: | ---: | ---: | ---: |
| Apenas nativas | 6/6 | Indisponível | 126.919 | 54,42 s | 0,1433 |
| Nativas e MCP | 6/6 | 6/6 | 135.352 | 51,92 s | 0,1458 |
| Apenas MCP | 6/6 | 6/6 | 93.031 | 53,76 s | 0,1325 |

Com escolha, o tempo caiu 4,59%, os tokens subiram 6,64% e o preço subiu 1,76% diante das nativas. Com apenas MCP, as reduções foram de 1,20%, 26,70% e 7,50%, respectivamente. A lista de ferramentas também altera o contexto. Amostra pequena, uma resposta por configuração e chamado. Não atribuir a economia isoladamente à velocidade do processo. O controle nativo destes pedidos curtos é diferente da referência com prompt profissional, notas e scripts.

No Codex, três tentativas de chamada na primeira sessão falharam antes do servidor. O modelo relatou bloqueio de aprovação. A causa interna exata não ficou registrada. Com consentimento específico das quatro consultas locais no cliente do ensaio, três sessões acertaram os três casos. Foram nove operações recebidas, das quais seis reutilizaram a conexão. As sessões autorizadas somaram 139.003 tokens e 44,15 s. Incluindo a primeira tentativa, foram 197.005 tokens, 61,98 s e três conclusões corretas em quatro processos. Sem medição monetária. O cliente não oferecia alternativas nativas, portanto o resultado comprova compatibilidade e uso nesse perfil.

## Ganho técnico e seus limites

| Série | Avulso | Manual sequencial | MCP | Economia do MCP contra avulso |
| --- | ---: | ---: | ---: | ---: |
| Consultas, primeira versão | 10,226 s | 2,814 s | 4,513 s | 55,87% |
| Consultas, carregamento sob demanda | 9,766 s | 2,721 s | 2,777 s | 71,56% |
| API e tela, primeira versão | 114,00 s | 79,20 s | 77,24 s | 32,24% |
| API e tela, confirmação após revisão | 101,71 s | 65,35 s | 59,52 s | 41,48% |

Cada série de consultas preservou 60 respostas e aproveitou 48 de 48 reusos possíveis. A maior diferença estava na primeira resposta. Adiar o carregamento do executor reduziu o tempo até essa resposta de 3,644 para 1,885 s somados, em blocos distintos. Na segunda série, o MCP ainda levou 2,07% mais tempo que o canal manual. Manter o canal manual para clientes que já o utilizam.

Na primeira série de execução, o MCP venceu o avulso em 12/12 trios e o manual em 6/12. Contra o manual, gastou 5,07% mais tempo em API e 9,11% menos em tela. Os 72 relatórios de uso sobre cópias das missões conferiram com os eventos. A reprodução e a execução ocuparam 98,28% do tempo interno do braço MCP nesta carga programada. Os roteiros eram fixos. A auditoria conferiu valores, etapas, arquivos e recibos, sem confronto visual por pixel.

Após a revisão, repetimos os 12 trios com a mesma ordem e o mesmo operador. Em 36 missões, 180 execuções incluindo 36 reproduções e 450 passos, resultados equivalentes. O MCP venceu o avulso em 12/12 e o manual em 9/12. Foram 72 chamadas MCP e 60 reusos. Os tempos de todos os braços mudaram entre séries. Comparar dentro de cada série. A nova compilação também respondeu às mesmas 45 operações registradas nos clientes de IA, com conteúdo compatível e 30 reusos, sem novas decisões do modelo.

## Decisão

Disponibilizar a integração opcional com consultas por padrão e planos concedidos explicitamente. Preservar alternativas nativas e os canais existentes. A conexão reaproveita o processo quando o cliente aciona estas ferramentas. A instalação não força o modelo a usá-las. O perfil de uso cotidiano de uma equipe ainda depende de medições nas suas missões. Nenhuma conclusão sobre descoberta aberta, aprendizado entre entregas ou custo de um profissional humano.
