# Canais de investigação e custo da sessão

[EXP-0059](../experiments/EXP-0059.md) · [Método e limites](../baselines/canais-investigacao.md) · 22/12/2026

## Transporte com provas

Em oito pares de missões, o processo sequencial de experimentos foi mais rápido nos oito. A comparação usou a mesma compilação nos dois lados, com novo navegador por roteiro. Houve 80 execuções, incluindo 16 reproduções, e 200 passos. O auditor conferiu as observações, os planos, os recibos e os arquivos de prova. Os rastros e imagens foram conferidos por presença e formato, sem equivalência visual por pixel.

| Operação no conjunto local | Avulsa | Sequencial | Economia |
| --- | ---: | ---: | ---: |
| Roteiros de API, quatro pares | 34,105 s | 22,264 s | 34,72% |
| Roteiros de tela, quatro pares | 34,808 s | 20,026 s | 42,47% |
| Roteiros nas duas modalidades | 68,913 s | 42,291 s | 38,63% |
| Cinco consultas mistas em cada um de 22 pares | 17,070 s | 4,470 s | 73,81% |

As 110 respostas mistas tiveram conteúdo e sequência de operações equivalentes. A primeira preparação do ensaio usou caminho relativo duplicado e falhou antes da medição. O operador passou a usar caminhos absolutos. No protótipo do executor, o aquecimento revelou um erro no guia de tela, corrigido antes da série. A tentativa de reutilizar também o Chromium teve ganho adicional irregular na tela. Preservar o ciclo completo de navegador. Os comandos sequenciais são opcionais.

## Quando o acervo aumenta

Em 24 pares com quatro consultas literais, o transporte de lotes já existente preservou as 96 respostas e reduziu o tempo de 12,804 s para 4,577 s. A entrada por linha evita criar arquivo de termos. Em 80 fontes a mediana de 287 ms ainda perdeu para 160 ms do script paralelo.

A prova de escala repartiu externamente as fontes sintéticas em grupos de até 80, usando o módulo de consulta literal. Em 5 mil arquivos foram localizadas 28/28 linhas, em 10 mil 32/32 e em 20 mil 38/38. No conjunto de 20 mil, as medições foram de 6,47 s para o módulo e 2,97 s para o script paralelo. A chamada sem partição encontrou 14 das 38 linhas e sinalizou `source-limit`. O teste não mede descoberta de fontes ou integração automática dessa divisão. Não ampliar os limites nem presumir cobertura global.

Uma seleção experimental de diferenças com o primeiro estado preservado reduziu 743.176 bytes para 371.772 em 5 mil registros, com mediana local de 21,018 ms contra 8,912 ms. Reordenação ou erro persistente exigem consultar os valores absolutos. Manter a comparação explícita.

## Piloto com IA em leitura mediada

Doze chamados de desenvolvimento, 48 registros em cada grupo. Todos os grupos conferiram os 12 desvios e 36 controles da amostra, com valor e linha de regra e sem falso alerta. As ações foram leituras de valores estáticos. Os 12 desvios não são necessariamente causas independentes. O cliente teve acesso a todos os documentos curtos das missões. Não houve avaliação de exploração livre ou de memória.

| Configuração | Tokens com cache | Tempo somado | US$ estimados |
| --- | ---: | ---: | ---: |
| M · Skill completa e comandos individuais | 723.722 | 132,36 s | 0,8045 |
| D · Skill completa e transporte automático | 737.750 | 126,53 s | 0,8001 |
| S · Instrução de leitura via skill e transporte automático | 487.182 | 115,27 s | 0,5132 |
| A · Prompt profissional e script | 271.785 | 129,78 s | 0,3522 |

D reduziu em 70,1% a soma das durações internas das chamadas frente a M. A investigação ficou 4,41% mais rápida, com 1,94% mais tokens. A hipótese de adoção por padrão não passou. M e D usaram a mesma interface, a estratégia automática agrupou o transporte de leituras sem trocar a intenção. Foram 48 leituras de arquivo por grupo, uma busca literal por grupo M e D e uma consulta de relevância em M. A não usou o mesmo algoritmo de relevância. A orientação fornecida pelo cliente exigiu ativação da skill em M, D e S.

S consumiu 33,96% menos tokens e 35,86% menos dinheiro que D. A diferença de tempo foi de 8,90%. S e D rodaram em blocos diferentes. Frente a A, S consumiu 79,25% mais tokens e custou 45,71% mais, com 11,18% menos tempo. Evitar generalizar a variante de leitura para missões de tela, integração ou alteração de estado.

## Nova amostra de leitura

Mais 12 chamados com três processos novos por chamado em ordem de início rotativa. Os três grupos acertaram os 12 desvios e os 36 controles com referência exata. Todos leram os 55 arquivos disponíveis, sem busca literal ou por relevância. A interface I recebeu no pedido o corpo da instrução curta de S, sem habilitar o mecanismo nativo de skills. Não atribuir o resultado a uma mudança isolada no texto. Além da invocação, mudam os recursos carregados pelo cliente.

| Configuração | Tokens com cache | Tempo somado | US$ estimados |
| --- | ---: | ---: | ---: |
| A · Prompt profissional e script | 245.320 | 120,11 s | 0,3378 |
| S · Instrução curta via skill | 488.067 | 111,08 s | 0,5151 |
| I · Instrução curta entregue diretamente | 245.992 | 112,34 s | 0,3449 |

I poupou 49,60% dos tokens e 33,04% do preço de S, mas o tempo aumentou 1,14%. Contra A, I usou 0,27% mais tokens e 2,10% mais dinheiro. Foi mais rápido em 9 de 12 pares e 6,47% no agregado. O preço venceu em apenas 3 de 12 pares. Não houve ganho em todos os custos. O teto da amostra, o uso de instrução mediada e a variabilidade do modelo limitam a conclusão.

As 84 sessões de investigação usaram 3.199.818 tokens com cache e US$ 3,6679 estimados em recibos de lista. A coordenação usou mais 5.321 tokens e US$ 0,0559. A conta exclui a implementação e a revisão de engenharia. Os exemplos estáticos não substituem um sistema com múltiplos caminhos, histórico acumulado e regras incompletas.

**Decisão.** Disponibilizar os [canais de transporte](../../docs/investigation-intelligence.md#pedidos-sequenciais) para clientes que repetem operações na mesma missão. Manter as instruções gerais e os comandos avulsos disponíveis. Não promover as variantes de leitura, o reuso de navegador ou a substituição da evidência original. O [placar longitudinal](../../docs/engenharia/valor-investigacao.md) continua separado.
