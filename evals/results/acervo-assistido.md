# O registro compartilhado melhorou a decisão?

O [piloto aberto](../experiments/EXP-0006.md) não atingiu o ganho exigido. Mantemos o uso opcional do acervo. Registrar um risco não demonstra que outra equipe o consultou.

## O que foi comparado

Cada uma das 60 missões documentais sintéticas passou pelas três alternativas. A usou a [referência](../baselines/README.md) em `fdce50d8cabb904dcffb8c03b81b9de30ecf40f7`. B ofereceu consulta por critério e C acrescentou o registro compartilhado, ambas em `f85b71ec179a991cac40e39413539875fdd001cf`. A comparação inclui diferenças entre versões e mede o fluxo completo. Cada ordem ocorreu dez vezes. Os cinco sistemas, as cinco tarefas e as cinco condições tiveram doze missões cada, contando cada dimensão separadamente.

Cada alternativa começou com um planejador e, se possível, seguiu com outro agente em sessão nova. Dois leitores avaliaram respostas completas sem identificar o método. Um terceiro resolveu divergências. O limite por sessão foi de 40 mil tokens e 15 minutos. As seis falhas de execução permaneceram no denominador.

| Alternativa | Acertos | Falhas de execução | Segundos | Tokens |
| --- | ---: | ---: | ---: | ---: |
| A · Referência | 59/60 | 0 | 2.570,943 | 4.306.187 |
| B · Consulta | 58/60 | 2 | 2.577,204 | 4.470.291 |
| C · Registro | 55/60 | 4 | 2.566,836 | 4.422.805 |

Quatro falhas foram respostas fora do formato e duas foram paradas preventivas por orçamento. Das 174 respostas avaliadas, uma em A teve justificativa sem suporte e outra em C teve referências sem correspondência. Nenhum alerta crítico foi registrado. As 708 sessões do Sonnet 5.5 com esforço alto solicitado incluíram 180 de planejamento, 179 de consumo, 348 de leitura e uma de desempate. Uma falha no planejamento impediu o início da sessão seguinte. O provedor não confirmou o esforço efetivo.

O tempo de cada alternativa soma os intervalos do início ao fim de cada execução. Inclui a preparação local e conta uma única vez o período em que os leitores trabalharam em paralelo. Os tokens incluem entrada, saída e cache de todas as sessões da rodada completa. Esses totais excluem desenvolvimento, validação prévia das fontes, manutenção e duas rodadas interrompidas após uma e 21 missões completas por falhas no processamento de pareceres. Uma sessão interrompida ficou sem telemetria. Os números não representam o custo total do projeto nem o valor cobrado.

## O que mudou em pares

Ganho significa acertar onde a alternativa de comparação errou. Perda significa o inverso. Intervalos de 95% por percentis de 10 mil reamostragens pareadas de famílias dentro de cada sistema, com semente `558017`. Os poucos casos por sistema limitam a precisão.

| Comparação | Ganhos | Perdas | Diferença de acerto em pontos percentuais | Intervalo em pontos percentuais |
| --- | ---: | ---: | ---: | ---: |
| C contra A | 1 | 5 | −6,67 | −15,00 a 0,00 |
| B contra A | 1 | 2 | −1,67 | −6,67 a 3,33 |
| C contra B | 2 | 5 | −5,00 | −13,33 a 3,33 |

A acertou mais de 95%. Nesse ramo do protocolo, C teria de reduzir o tempo em pelo menos 15%. A redução observada foi de 0,16%, com intervalo de −4,24% a 5,25%. O limite inferior da diferença de acertos também ficou abaixo da margem de −2 pontos. O consumo cresceu 2,71%, dentro do teto de 10%. Falhas precoces podem encurtar a duração. Não há economia comprovada.

Nos 56 pares em que A e C chegaram à avaliação, cada alternativa ganhou uma vez e perdeu uma vez. Nesses pares, C levou 3,98% mais tempo. A diferença líquida de quatro acertos na comparação principal corresponde às quatro falhas de execução de C. A análise dos pares completos é apenas diagnóstica.

## Limites da interpretação

Em C houve 59 recibos de registro e nenhuma chamada explícita à lista de planos. A consulta por critério ocorreu uma vez em B e uma em C. O pedido destacava o acesso ao plano original. O menu oferecia as demais consultas pelo nome. Os agentes podiam resolver a tarefa diretamente pelas fontes.

O adaptador oferecia lista e leitura da origem em uma operação. No [fluxo do produto](../../docs/risco-planejado.md), a lista traz referências e exige conferir o risco na origem. O piloto não isolou o efeito de ler um plano compartilhado. Também não mediu descoberta de defeitos ou transferência para sistemas reservados.

Antes de outro ensaio, descrever as alternativas com o mesmo nível de detalhe e distinguir disponibilidade, consulta e uso comprovado. Conferir separadamente as tarefas que exigem continuidade entre equipes. A reserva permanece fechada.

## Identificação da rodada

Resumos SHA-256 dos registros externos da rodada aberta 283. A rodada reutilizou o cálculo de pares preparado na etapa 282. A segunda conferência, identificada como `recheck282`, reproduziu a auditoria da rodada 283 byte a byte. Calculamos o resumo da comparação sobre o arquivo final. Os dados e as respostas ficam fora do repositório.

- Protocolo · `74b2cd45561a8fc7598c5f0b4bcb8d4a2b5c2577276575556808744842d800b1`
- Auditoria · `5288e37ec6da0f902b81775bef0da80edd2cd17ed9840ee9868328f3a95c3ffc`
- Comparação · `ba748760863deec0a3c3199d1f77c912366d4b72d9496d0b94765d029bf71e11`
