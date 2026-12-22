# Custo do catálogo, da orientação e do cache

[EXP-0062](../experiments/EXP-0062.md) · [Referência e grupos](../baselines/custo-investigacao.md) · 22/12/2026

## Comércio com chamados independentes

Os sete grupos detectaram as mesmas quatro causas, incluindo as duas críticas. Cada grupo também reconheceu uma cobrança correta e um caso sem informação suficiente. As 42 respostas tiveram prova funcional conferida. Quatro precisaram de recuperação do objeto JSON na auditoria e duas outras excederam o comprimento solicitado da nota. Esses desvios entram na coluna de formato. A revisão encontrou dois controles em que mais de uma variável mudou. A evidência de código sustentou a causa nesses casos.

| Seis chamados | Formato | Tokens | Tempo | Preço de lista em US$ |
| --- | ---: | ---: | ---: | ---: |
| A · Profissional | 5/6 | 281.356 | 142,41 s | 0,3895 |
| B · Catálogo amplo, longa | 5/6 | 476.228 | 111,69 s | 0,4729 |
| C · Uma local, longa | 4/6 | 445.119 | 108,15 s | 0,4203 |
| D · Uma local, curta | 6/6 | 448.065 | 122,33 s | 0,4077 |
| E · Direta curta | 5/6 | 252.680 | 100,75 s | 0,2999 |
| F · E com concisão | 5/6 | 266.215 | 96,61 s | 0,3114 |
| G · F com opção de cache | 6/6 | 227.779 | 88,07 s | 0,2544 |

- **Catálogo.** O cliente anunciou 41 skills em B, 21 em C e D e zero nos grupos diretos. As 18 ativações solicitadas entregaram o corpo previsto. De B para C, o preço caiu 11,13% com seis vitórias e os tokens caíram 6,53%. C teve um desvio adicional de formato.
- **Comprimento.** A redução manual de 4.532 para 1.541 caracteres no corpo diminuiu o preço em 3,00% de C para D. Os tokens subiram 0,66% e o tempo aumentou 13,12%. A economia de texto não se transferiu para o total.
- **Entrega.** De D para E, o mesmo corpo direto poupou 43,61% dos tokens, 17,64% do tempo e 26,44% do preço, com seis vitórias de preço. Houve uma nota acima do limite. A medição inclui retirar o catálogo, dispensar a ativação e mudar a posição do texto.
- **Saída e cache.** Pedir concisão de E para F encareceu 3,86%. De F para G, o preço caiu 18,32% com cinco vitórias, os tokens caíram 14,44% e o tempo 8,84%. Houve também 16,01% menos saída e menos interações com o modelo. A diferença observada não pode ser atribuída toda ao cache.

G teve o menor preço entre os diretos elegíveis. Frente a B, poupou 52,17% dos tokens, 21,15% do tempo e 46,21% do preço. Frente a A, poupou respectivamente 19,04%, 38,15% e 34,69%. A seleção aproveita o desempenho no próprio conjunto. O teste seguinte usa outro produto.

## Transporte com notas entre sessões

Em dez atendimentos, cada grupo confirmou as mesmas seis causas, quatro críticas, e distinguiu três comportamentos corretos e um pedido inconclusivo. Nas 27 sessões de retorno houve consulta ao histórico. A exceção comercial foi aplicada nos dias 1 e 14, descartada com a revogação no dia 30 e mantida fora da conta no dia 90. A documentação corrente também indicava a revogação. Esse desenho não estima o benefício isolado de guardar notas. Uma nota inicial de G ficou com 221 caracteres e foi mantida integralmente.

| Dez chamados | Entrada comum | Cache gravado | Cache lido | Saída | Tokens | Tempo | US$ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A · Profissional | 82 | 88.147 | 300.813 | 23.290 | 412.332 | 202,60 s | 0,6157 |
| I · Profissional otimizado | 84 | 68.155 | 320.435 | 21.463 | 410.137 | 193,82 s | 0,5195 |
| G · QA direto otimizado | 84 | 70.393 | 332.613 | 17.092 | 420.182 | 165,93 s | 0,4859 |

G consumiu 2,45% mais tokens e poupou 14,39% de tempo e 6,46% de preço frente a I. Foram sete vitórias de preço em dez. Ambos fizeram 87 chamadas de ferramentas. As 4.371 unidades de saída a menos pouparam US$ 0,04371. Gravar e reler mais custou cerca de US$ 0,01017 adicionais. O saldo foi uma economia de US$ 0,03354. Contra A, G gastou 1,90% mais tokens e poupou 18,10% do tempo e 21,08% do preço. I já poupava 15,64% do preço de A.

| G diante de I | Tokens | Tempo | Preço |
| --- | ---: | ---: | ---: |
| Primeiro chamado | −19,35% | −26,81% | −17,44% |
| Segundo chamado isolado | +3,96% | −19,16% | −10,83% |
| Primeiros cinco | +1,70% | −16,16% | −9,49% |
| Nove retornos | +5,27% | −13,10% | −5,31% |
| Últimos cinco | +3,17% | −12,62% | −3,52% |

A diferença de preço diminuiu ao longo da história, com chamados diferentes em cada data. A meta acumulada de economizar 30% em preço e tokens ficou aberta. A segunda entrega também ficou aquém de 20% de economia em tokens e tempo.

Os recibos de Sonnet nesta rodada reconciliam com US$ 2 por milhão de entradas comuns, US$ 4 por milhão de gravações longas, US$ 0,10 por milhão de leituras e US$ 10 por milhão de saídas. São estimativas de lista na execução. Como sensibilidade, reprecificar toda entrada como comum reduz a vantagem em preço de G diante de I a 1,50%. Reprecificar apenas as leituras iniciais como gravações longas leva G a US$ 0,6734 e I a US$ 0,7069. Nenhuma conta simula integralmente uma execução a frio.

## Verificação de qualidade além da decisão

Uma nota de G generalizou um resultado particular apesar do diagnóstico correto. O defeito ignora a mudança de dia e pode encurtar a duração medida. A nota afirmava que a duração sempre zerava. Uma verificação adicional manteve a função original e trocou somente os horários sintéticos em memória. De 9h até 10h do dia seguinte, o cálculo devolveu 60 minutos para uma duração de 1.500. Sem mudança de dia, devolveu os 60 esperados. Entre 576 pares de horas cheias com uma virada, 276 retornaram um valor positivo abaixo do devido. A matriz verifica a frase e não representa a prevalência no produto.

A revisão encontrou ainda uma desigualdade escrita com o sinal incorreto em G, uma formalidade documental sugerida sem base em A e inferências sobre cadastro além do alcance da regra em G e I. As decisões e os valores dos controles permaneceram corretos. O experimento não demonstra equivalência na qualidade das notas. O próximo teste de memória deve trazer um novo chamado em que a mesma causa muda de manifestação e medir o efeito da nota sobre a decisão seguinte.

## Agenda com a mesma opção de cache

Cada grupo encontrou quatro causas, duas críticas, reconheceu o caso saudável e declarou insuficiência de informação no outro. G excedeu o limite de uma nota. Os demais grupos respeitaram o formato nos seis casos. Houve citações incompletas de normas antigas e referências temporais ambíguas. Na agenda e no transporte, os autores dos cenários revisaram os pareceres sem os nomes dos grupos. A revisão do comércio ficou com o autor das orientações, também sem identificação explícita das variantes.

| Seis chamados | Tokens | Tempo | US$ |
| --- | ---: | ---: | ---: |
| G · Direto | 239.583 | 100,79 s | 0,2766 |
| I · Profissional | 251.544 | 131,54 s | 0,3392 |
| J · G com etapas | 250.491 | 92,44 s | 0,2654 |
| K · I com etapas | 234.243 | 120,04 s | 0,3149 |
| L · J via skill curta | 386.852 | 95,81 s | 0,3567 |
| M · J via skill longa | 417.088 | 95,86 s | 0,3876 |

G poupou 4,76% dos tokens, 23,38% do tempo e 18,45% do preço diante de I, mas houve o desvio de formato. As instruções de agrupar leituras, encerrar buscas suficientes e conferir a nota reduziram o preço de J frente a G em 4,05% e de K frente a I em 7,16%. Ambos ficaram abaixo dos 10% de triagem. J poupou 22,99% do tempo e 15,73% do preço diante de K, com 6,94% mais tokens, acima da margem de 5%.

A skill curta L poupou 7,97% do preço e 7,25% dos tokens frente a M. A entrega direta J poupou 25,59% do preço, 35,25% dos tokens e 3,52% do tempo diante de L. Venceu no preço nos seis pares. J e L preservaram o formato e os valores nos seis casos. A ordem de grandeza da redução no tempo variou entre os produtos.

## Decisão e limites

O contraste entre a instrução direta e a skill local merece confirmação em uso normal. As adaptações são específicas do simulador. Manter a skill distribuída, o catálogo padrão e o acesso a outras capacidades. Não houve seleção automática de documentação ou histórico. Não há base para atribuir o ganho a remover ferramentas de pesquisa do kit, ausentes em todos os grupos.

Foram 108 sessões com 108 diagnósticos e controles conferidos, 250 execuções de transações, 30 ativações solicitadas e recebidas e oito desvios de formato. Ao todo, 14 causas distintas, oito críticas, 70 detecções contando repetições, sem falso alarme ou causa perdida na amostra. Os investigadores consumiram 5.419.894 tokens e US$ 6,1176 estimados. Com a consulta metodológica a Opus, 5.426.981 tokens e US$ 6,2101. Os custos de desenvolvimento e da revisão externa a esses processos não entram nessa conta.

Os 36 testes locais abrangem os três produtos e a verificação adicional da nota. O campo usou um cliente, um modelo investigador e uma execução por combinação em cada produto. A ordem alternada não elimina variação de serviço, compartilhamento de prefixo entre sessões ou competição entre processos. A análise não mede uso espontâneo das skills, ganho sobre uma pessoa, exploração aberta, produção nem eficácia da versão instalada. A reserva de avaliação permanece separada.
