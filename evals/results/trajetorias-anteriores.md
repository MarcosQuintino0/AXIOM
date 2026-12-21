# Resultado · Trajetórias anteriores na descoberta funcional

A recomendação automática de trajetórias anteriores empatou com o pedido comum em causas distintas e superou a dica curta por uma causa. O ganho exigido pelo [EXP-0030](../experiments/EXP-0030.md) era de três causas frente a cada controle. A recomendação também ficou aquém das metas de exploração e eficiência. O protótipo foi rejeitado no laboratório.

## Descoberta e perdas

A é o pedido profissional comum. B acrescenta uma dica de uso do histórico. C acrescenta a B a sugestão automática de trajetórias. Os três recebem o mesmo índice e acesso integral ao histórico. As 24 sessões produziram relatórios válidos, com 91 achados julgados exatos. Cada braço teve seis oportunidades por sessão e 48 no total. O efeito revelador caracteriza a ativação. A confirmação exige crédito exato do julgador. A união conta uma vez cada causa por sistema, mesmo se duas sessões a confirmarem.

| Braço | Sessões válidas | Oportunidades acionadas | Sem ativação | Acionadas sem crédito | Confirmações | Distintas acionadas / confirmadas | Críticas confirmadas / distintas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 8 | 30 | 18 | 0 | 30 | 18 / 18 | 8 / 4 |
| B | 8 | 32 | 16 | 3 | 29 | 18 / 17 | 8 / 4 |
| C | 8 | 34 | 14 | 2 | 32 | 19 / 18 | 8 / 4 |
| Soma por sessão | 24 | 96 | 48 | 5 | 91 | | 24 |

Houve zero falso positivo, inclusive por aplicação da regra antiga, zero achado extra, zero inconclusivo e zero duplicata nos julgamentos. A falta de ativação respondeu por 48 das 53 oportunidades sem confirmação. C chegou ao efeito em quatro ocorrências a mais que A e duas a mais que B. Parte da diferença de confirmações por sessão corresponde à repetição de causas já encontradas no mesmo braço.

| Sistema | Distintas A | Distintas B | Distintas C | Saldo C−A | Saldo C−B |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 3 | 4 | 4 | +1 | 0 |
| 2 | 5 | 4 | 5 | 0 | +1 |
| 3 | 5 | 4 | 5 | 0 | +1 |
| 4 | 5 | 5 | 4 | −1 | −1 |
| Total | 18 | 17 | 18 | 0 | +1 |

C acrescentou duas causas e perdeu duas frente a A, com saldo favorável em um sistema. Frente a B, acrescentou duas e perdeu uma, com saldo favorável em dois sistemas. A dica sozinha, B frente a A, acrescentou duas causas e perdeu três, com saldo −1. As trocas preservaram as quatro críticas na união de cada braço. Havia margem de seis causas frente a A e sete frente a B. O teto inviabilizaria a meta somente a partir de 22 das 24 causas em um controle.

## Uso anterior e exploração

Após o julgamento, a reexecução literal de 240 episódios da versão anterior desde o estado inicial da versão investigada cobriu 693 operações. Treze foram recusadas segundo a execução da nova versão. Dez das 24 causas do catálogo foram acionadas por pelo menos um episódio literal. Das outras 14, seis exigiam uma operação nova conforme a revisão prévia de código e pré-condições. A classificação ficou completa, sem causas incertas.

| Braço | Distintas confirmadas | Acionáveis pelo histórico literal | Fora do histórico literal | Fora do histórico e sem exigir operação nova | Exigem operação nova |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 18 | 8 | 10 | 4 | 6 |
| B | 17 | 8 | 9 | 4 | 5 |
| C | 18 | 8 | 10 | 4 | 6 |
| Universo | 24 | 10 | 14 | 8 | 6 |

Frente a A, C ganhou e perdeu uma causa acionável pelo histórico e ganhou e perdeu outra fora dele no mesmo sistema. Frente a B, C ganhou e perdeu uma causa acionável pelo histórico e ganhou uma fora dele que exigia a operação nova. A meta de exploração exigia +2 fora da reexecução literal em relação a cada controle e saldo favorável em dois sistemas. Houve margem de quatro causas frente a A e cinco frente a B. C preservou todas as causas que exigiam a operação nova em ambos os contrastes.

O histórico literal mede quais causas podem ser acionadas por aqueles 60 episódios em cada versão investigada. A cronologia do defeito exige evidência sobre a versão anterior. Os episódios estavam saudáveis na origem e o conjunto tem cobertura finita. Uma causa fora da reexecução literal pode pertencer a uma operação que já existia. A necessidade da operação nova foi verificada separadamente.

## Janelas retrospectivas

Para as causas confirmadas no relatório final, a janela de efeito usa a ordem da operação que revelou a falha. A janela de suporte usa a última operação citada como evidência. Cada ação do lote conta separadamente. Os valores indicam quando efeito e suporte estavam disponíveis na sequência registrada. O momento em que o agente percebeu a falha ficou sem medição.

| Contagem | Braço | Até 6 | Até 12 | Até 18 | Até 24 |
| --- | --- | ---: | ---: | ---: | ---: |
| Efeito, soma por sessão | A | 11 | 19 | 21 | 30 |
| Efeito, soma por sessão | B | 9 | 17 | 26 | 29 |
| Efeito, soma por sessão | C | 11 | 18 | 26 | 32 |
| Suporte, soma por sessão | A | 5 | 8 | 16 | 30 |
| Suporte, soma por sessão | B | 1 | 8 | 17 | 29 |
| Suporte, soma por sessão | C | 5 | 7 | 15 | 32 |
| Efeito, união por sistema | A | 6 | 13 | 14 | 18 |
| Efeito, união por sistema | B | 6 | 10 | 15 | 17 |
| Efeito, união por sistema | C | 7 | 12 | 18 | 18 |
| Suporte, união por sistema | A | 4 | 7 | 12 | 18 |
| Suporte, união por sistema | B | 1 | 6 | 12 | 17 |
| Suporte, união por sistema | C | 4 | 5 | 11 | 18 |

Até a operação 18, C já tinha alcançado o efeito das 18 causas distintas que confirmaria ao final. Nesse ponto, as evidências citadas já estavam completas para 11 dessas causas, frente a 12 em cada controle.

## Exposição e associação com o lote seguinte

O braço C teve 31 exposições em oito sessões. Foram oito anexos iniciais e 23 após 31 lotes concluídos. Sete anexos após lote foram omitidos por cota esgotada e um por falta de opção. Os 31 anexos somaram 18.665 unidades UTF-16 e 83 ocorrências de episódios, todas com parâmetros. A e B tiveram zero seleção e zero exposição automática.

| Exposição em C | Anexos | Episódios apresentados | Sequência e parâmetros iguais | Mesmos nomes com parâmetros diferentes | Sequência ausente no lote seguinte | Lote seguinte sem ações aceitas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Inicial | 8 | 24 | 0 | 0 | 24 | 0 |
| Após lote | 23 | 59 | 0 | 5 | 50 | 4 |

A associação considera apenas uma sequência contígua na projeção das ações aceitas do próximo lote com passos registrados, inclusive lotes que terminaram com erro de ferramenta. As cinco coincidências de nomes permitem descrever proximidade temporal. Leitura, intenção e influência da sugestão sobre a ação ou o achado ficaram sem medição. Consultas e transações incluíram 60, 57 e 60 scripts em A, B e C. Houve 13, 14 e 17 menções textuais ao histórico, respectivamente, com 13, 13 e 16 chamadas bem-sucedidas entre elas. A menção é um sinal indireto de consulta.

## Tempo, custo e controles

Todos os braços atingiram 192 operações, com 24 operações em cada sessão. O campo levou cerca de 21 min e 52 s do primeiro início ao último fim, com três processos efetivamente concorrentes em cada um dos oito blocos. A soma dos tempos de sessão foi 3.407,228 s. O total do campo foi 5.946.128 tokens, calculado pela soma de entrada e saída informadas pela CLI, com cache de leitura incluído uma vez. O valor em USD ficou sem medição.

| Braço | Tokens | Tokens por confirmação | Soma dos tempos | Mediana por sessão | Chamadas de ferramenta |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 1.918.734 | 63.958 | 1.150,099 s | 137,193 s | 72 |
| B | 2.091.836 | 72.132 | 1.175,830 s | 134,509 s | 69 |
| C | 1.935.558 | 60.486 | 1.081,299 s | 127,111 s | 69 |

Os tokens por confirmação de C ficaram 5,4% abaixo de A e 16,1% abaixo de B. As medianas das razões de duração dos oito pares foram 0,969 para C/A, 0,977 para C/B e 1,015 para B/A. C satisfez os limites de custo e tempo da meta primária. Na meta secundária, cumpriu o limite de duração, ficou aquém dos 25% de economia e perdeu uma causa distinta no sistema 4 frente aos dois controles.

A ingestão do histórico no executor e no host teve medianas entre 3,320 e 3,449 ms por componente e braço. Em C, 32 seleções cronometradas somaram 53,280 ms, com mediana de 1,624 ms. Outras sete foram omitidas por cota esgotada. A telemetria mede as unidades de texto do anexo e o consumo da sessão completa. Os tokens atribuíveis somente a esse texto ficaram sem medição.

Fora da grade, o piloto válido usou 794.733 tokens. Duas tentativas sem entrega usaram 152.954 tokens e duas sondas de transporte usaram 48.575. O subtotal observado desses trabalhos foi 996.262 tokens. A autoria, a discussão, a conferência e a parcela de preparação anterior à contingência ficaram sem custo integral medido.

Houve 17 chamadas de produto com erro, cinco em A e seis em cada um de B e C. Nenhuma sessão teve bloqueio de permissão, chamada inesperada registrada, operação acima da cota, encerramento por teto ou entrega inválida. As 24 sessões usaram a mesma versão da CLI e a mesma configuração solicitada, com três ferramentas configuradas e referência de pré-voo válida. O catálogo efetivamente anunciado no campo ficou sem medição. A CLI deixou modelo e esforço efetivos sem atestado em todas as sessões. A leitura é descritiva para a configuração solicitada e fica restrita aos quatro sistemas sintéticos.

## Lacres e conferência

| Lacre | SHA-256 |
| --- | --- |
| Manifesto | `01212489d93c6e2c4d574dbbcd8af5c42f2d4d6f3e34af85712bb93af6362054` |
| Grade | `16b36faae61aedffb4ceb38e8442b658c9ca8d27c58ecb9cca5a221214f3d896` |
| Pacotes de julgamento | `5c36b95937088c41fd966208056398063ccc0c61e2955c8beb65a88f44c4ae0a` |
| Decisões e créditos | `b25ce209b45a164c6258391aa2c949f4576e0c66ff09692665cfd9604884f967` |

A conferência refez os hashes e os créditos das 24 sessões, com 91 créditos exatos. A rechecagem dos 16 arquivos listados no lacre dos pacotes cobriu os artefatos efetivamente criados. O script opcional de revisão ficou ausente na grade. O teste sintético de alteração desse script usa um pacote de teste já inválido, o que deixa sem prova isolada a detecção de uma alteração desse arquivo. Os dados da reserva e as evidências individuais permanecem sob custódia externa.
