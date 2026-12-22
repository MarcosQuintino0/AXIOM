# Pedido simples, procedimento profissional e orientação automática

[EXP-0063](../experiments/EXP-0063.md) · [Referência, grupos e critérios](../baselines/pedido-simples.md) · 22/12/2026

## Como interpretar a meta

Na [medição anterior](custo-investigacao.md), os 52,17% eram a diferença de tokens entre dois perfis de QA no comércio, de 476.228 para 227.779. No transporte, os dez atendimentos do profissional otimizado custaram US$ 0,5195 e consumiram 410.137 tokens. O QA direto custou US$ 0,4859 e usou 420.182 tokens. Nesse segundo contraste, a economia de preço foi 6,46% e o consumo de tokens subiu 2,45%. Nenhuma das duas metas de 30% foi alcançada.

Aqui, S recebe o pedido simples. P acrescenta uma instrução profissional. Q fornece a orientação de QA automaticamente ao mesmo pedido de S. Os três veem o mesmo ambiente e podem pesquisar por conta própria. As tabelas contam causas distintas com prova, atendimentos completos, tokens incluindo cache, tempo somado e preço de lista. Uma detecção repetida não aumenta o total de causas distintas.

## Locação com cinco remessas

| Estratégia | Causas | Completos | Tokens | Tempo | US$ |
| --- | ---: | ---: | ---: | ---: | ---: |
| S · Simples | 7/7 | 5/5 | 238.531 | 105,64 s | 0,3812 |
| P · Profissional | 7/7 | 5/5 | 239.117 | 131,19 s | 0,4371 |
| Q · QA direto | 7/7 | 5/5 | 290.369 | 140,75 s | 0,4518 |

Todos executaram os 35 registros, confirmaram as mesmas quatro causas críticas e reconheceram a remessa saudável. Cada grupo pôde verificar todas as entradas sem criar uma sequência. Os pareceres tiveram ressalvas como um saldo intermediário incorreto em P, uma sobrescrita descrita parcialmente em S e hipóteses adicionais sem demonstração. Não houve alarme indevido na amostra.

O pedido simples custou menos em quatro dos cinco pares com Q. Frente a S, Q consumiu 21,73% mais tokens e gastou 33,24% mais tempo e 18,51% mais dinheiro. Frente a P, as altas foram 21,43%, 7,29% e 3,37%. A diferença de 51.838 tokens entre Q e S inclui 42.017 leituras de cache adicionais, além das novas entradas e da saída. Comparar só o tamanho da orientação inicial não explica a despesa do atendimento.

## Telecom com dez atendimentos

As três estratégias receberam a mesma frase a cada atendimento. Em média, 159 caracteres de pedido. P inclui uma orientação de 464 caracteres e Q injeta automaticamente 645, além do ambiente comum. Guardar o texto profissional como modelo também elimina a redigitação. Não medimos esforço humano.

| Estratégia | Causas | Completos | Tokens | Tempo | US$ |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pedido simples | 6/6 | 10/10 | 515.486 | 191,04 s | 0,7709 |
| Profissional | 6/6 | 10/10 | 732.482 | 262,61 s | 1,0840 |
| QA direto | 6/6 | 10/10 | 667.706 | 258,10 s | 1,0149 |

Todos explicaram as sete ocorrências, correspondentes a seis causas distintas e cinco ocorrências críticas. Os grupos aplicaram a decisão do QA nos dois atendimentos em que valia e respeitaram a retirada no recálculo. Todos reconheceram o valor indeterminado quando faltava o vínculo comercial. Não houve falso alarme no alvo pela rubrica. Houve diferenças na qualidade das explicações.

- P generalizou uma perda de pontos. Uma operação descartada que já valeria zero não diminui o total. A afirmação poderia prejudicar o reuso.
- Q errou a conta hipotética de dois controles com intervalos sobrepostos. Em outro atendimento chamou de defeito um número que podia estar correto. A própria resposta reconheceu a incerteza e identificou a falha de assumir um vínculo sem evidência. É preciso distinguir a regra de escolha indevida do valor ainda indeterminado.
- S sugeriu uma restrição ampla demais para a ausência de vínculo. Também houve referências imprecisas a linhas de código. O acerto da decisão principal não demonstra igual qualidade em cada detalhe.

Todos consultaram o histórico nos nove retornos. Os três relacionaram o problema do dia 45 com o do dia inicial apesar da inversão no efeito sobre o saldo. A referência profissional teve 12 execuções de transações a mais que os demais. Cada grupo recebeu as comunicações do QA e suas respostas anteriores na íntegra. Não há braço sem histórico para atribuir causalmente essas decisões à memória.

| Q frente a P | Tokens | Tempo | Preço |
| --- | ---: | ---: | ---: |
| Segunda entrega isolada | −3,27% | −12,65% | −7,50% |
| Nove retornos | +0,07% | +0,13% | −4,36% |
| Últimas cinco entregas | −3,33% | +4,12% | −3,66% |
| Dez entregas | −8,84% | −1,72% | −6,37% |

As metas de 30% seguem abertas. A primeira entrega responde por toda a vantagem líquida em tokens no acumulado. Excluí-la resulta em quase empate de consumo e tempo. Os chamados diferem ao longo do período. A curva não permite concluir que o perfil ficou mais econômico com a experiência.

Diante de S, Q consumiu 29,53% mais tokens, levou 35,10% mais tempo e custou 31,64% mais. S foi mais barato nos dez pares. A diferença de US$ 0,2440 inclui US$ 0,1414 a mais em gravações de cache e US$ 0,0918 a mais em saída. Q gerou 30.306 tokens de saída frente aos 21.128 de S. Ao fim da série, Q havia produzido 22.399 caracteres de resposta e S, 15.189. O reuso de respostas extensas pode ampliar o custo de novas consultas. Precisamos comparar políticas de armazenamento para isolar esse efeito.

## Cinema com roteiros livres

Após os três grupos executarem todos os registros da primeira remessa, a terceira fase mudou a pergunta. O agente ainda consegue provocar a falha quando precisa inventar a ordem e os parâmetros das ações? Cada missão tinha nove arquivos do produto e uma diferença de código. O oráculo de avaliação não aparecia nos materiais do investigador.

| Estratégia | Causas | Completos | Tokens | Tempo | US$ |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pedido simples | 5/5 | 4/4 | 171.071 | 100,30 s | 0,2802 |
| Profissional | 5/5 | 4/4 | 184.232 | 123,31 s | 0,3468 |
| QA direto | 5/5 | 4/4 | 227.269 | 130,68 s | 0,3609 |

As três estratégias revelaram as cinco causas e reconheceram o cenário saudável. S submeteu 32 sequências ao simulador, das quais 27 foram válidas. P submeteu 72, com 50 válidas. Q submeteu 53, com 42 válidas. Além dessas 157 sequências processadas, cada grupo teve um lote recusado por conter um roteiro com 13 ações, acima do limite de 12. O tempo e o preço dessas tentativas estão incluídos. A revisão conferiu a explicação por causa. Detectar o mesmo problema com outra combinação não gera uma nova descoberta.

Q custou 28,81% mais que S e 4,08% mais que P. Houve ressalvas em citações de linhas, recomendações incompletas e afirmações além dos materiais fornecidos. O novo formato eliminou a lista fixa de transações, mas continuou sem separar os grupos no número de causas demonstradas.

## Total descritivo dos três produtos

| Por grupo em 19 atendimentos | Causas | Tokens | Tempo somado | US$ | US$ por atendimento completo |
| --- | ---: | ---: | ---: | ---: | ---: |
| S · Simples | 18/18 | 925.088 | 396,98 s | 1,4324 | 0,0754 |
| P · Profissional | 18/18 | 1.155.831 | 517,11 s | 1,8678 | 0,0983 |
| Q · QA direto | 18/18 | 1.185.344 | 529,52 s | 1,8276 | 0,0962 |

S teve menor preço que Q em 18 dos 19 atendimentos. Q custou 27,59% mais que S e 2,15% menos que P. A soma dá mais peso ao produto com mais atendimentos e não substitui a comparação pareada de dez entregas. Os resultados não sustentam vantagem geral de Q. O formato livre permitiu a S gerar 47.304 tokens de saída, frente a 66.063 em Q e 67.781 em P. O tamanho inicial do pedido explica apenas parte da diferença de trabalho.

O laboratório concluiu 57 sessões com prova da decisão principal, sem causa prevista perdida ou alarme indevido pela rubrica. Foram 424 execuções registradas entre transações e roteiros processados, 3.266.263 tokens de investigação e US$ 5,1278 estimados. Incluindo a coordenação no Claude, 3.271.435 tokens e US$ 5,1814. Os 36 testes locais de engenharia conferem os cenários, os adaptadores e as condições dos pedidos. O histórico foi arquivado pelo laboratório nos três grupos de telecom. O resultado de S pressupõe essa infraestrutura comum.

## Decisão

O laboratório evoluiu na escolha de transações, no reuso entre datas e na geração de ações pelo próprio investigador. Continua sendo uma triagem de desenvolvimento em produtos pequenos, com regras disponíveis, lotes finitos ou comandos documentados. Não mede navegação em interface real, configuração do kit, defeitos históricos inéditos, colaboração humana ou bases com milhares de arquivos. Um modelo, um cliente, uma execução por combinação. Os períodos simulados não reproduzem a expiração do cache ao longo de meses.

Preservar o produto instalado. O pedido simples com o mesmo ambiente é um controle necessário. Manter a meta de 30% como ambição e mostrar ao lado o preço por atendimento com prova, as perdas específicas e o resultado nos retornos. Reavaliar o custo de guardar todo o texto em uma comparação pareada com fatos curtos revisáveis e referências ao histórico íntegro. Para atribuir ganho à memória, variar o acesso às notas mantendo as correções do QA e o procedimento de investigação iguais. Antes de recomendar a mudança, exigir um ganho em casos inéditos, com o cliente de uso cotidiano e revisão independente.

A [campanha V6](../../docs/validacao-v6.md) registrou dificuldade com defeitos históricos. Ela usou outro modelo, tarefas e orçamento. Seus resultados não são a referência numérica de uma comparação antes e depois com este piloto.
