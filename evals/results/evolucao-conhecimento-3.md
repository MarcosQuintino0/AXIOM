# Knowledge Core · V11 a V18

**Manter a busca operacional.** Em confirmação inédita, a candidata
reuniu a prova completa em 87 das 200 perguntas respondíveis. A V10
acertou 73 no mesmo lote. Os 14 ganhos vieram de um único conjunto de
autoria. A melhora de sete pontos percentuais ficou abaixo dos 15 previstos.
A meta absoluta de 180 provas também ficou distante. O verificador mais
rigoroso da branch aceitaria apenas 69 dos 87 acertos do protótipo.

[Protocolo EXP-0069](../experiments/EXP-0069.md) ·
[Medições por tentativa](evolucao-conhecimento-3-dados.md) ·
[Resultado anterior](evolucao-conhecimento-2.md) ·
[Diagnóstico e medição](../../docs/engenharia/medicao-conhecimento.md)

## Ciclos de desenvolvimento

A referência reproduziu todas as observações do lote aberto e do anterior
com exceção dos tempos, incluindo 11/11 e 57/90. A V11 localizou 39 linhas
ausentes em 33 casos conhecidos. Só uma estava na sexta posição. As outras
38 não entraram entre candidatas ou apoios. Mesmo ampliando o teto para 100
posições e 100 mil caracteres, recuperamos só mais uma prova completa.
Essa simulação explica por que antecipamos a busca de novas linhas.

Cada ciclo incorporou 40 casos, incluindo oito sem resposta. Compare somente
colunas da mesma linha. As 12 perguntas abertas permanecem separadas.

| Marco | V10 no mesmo lote | Candidata | O que se aprendeu |
| --- | ---: | ---: | --- |
| V11 · diagnóstico | 57/90 | 57/90 | O medidor confirmou a pontuação. |
| V12 · aquisição | 84/122 | 91/122 | Mais quatro por ligação de expressões e três por variação de palavras. Modificadores isolados não ganharam casos. |
| V13 · seleção | 109/154 | 117/154 | A V12 sem modificadores também fez 117/154. Os três ordenadores não melhoraram a pontuação sozinhos nem em conjunto. |
| V14 · cautela | 134/186 | 143/186 | Sinalizou 19/34 lacunas e também 74/186 perguntas respondíveis. Descartada como critério de recusa. |
| V15 · semântica | — | Sem medição | Não houve teste vetorial. As nove hipóteses foram usadas em seleção, aquisição e entrega. |
| V16 · consulta complementar | 134/186 | 153/186 | Mais dez acertos sobre os 143 da dupla anterior. Reservar uma posição não trouxe ganho. |
| V17 · operadores | Ver pilotos | Ver pilotos | Escolha da política de entrega antes da confirmação. |
| V18 · confirmação | 73/200 | 87/200 | Quatorze ganhos, nenhuma perda observada de prova completa. |

A V16 escolheu termos distintos de um trecho direto para buscar uma única
vez mais se sobrassem posições e caracteres. As duas consultas somadas
respeitaram os mesmos cinco lugares e 6.000 caracteres. Esse complemento
ocorreu em 91/220 casos de desenvolvimento e 24/240 da confirmação.
No subconjunto antigo de 90 respondíveis a candidata fez 65/90. O resultado
de 153/186 mistura vários lotes já usados para tomar decisões de projeto.
Os resultados vêm de protótipos locais. A branch contém medidores
e documentação, sem ativar as regras de busca estudadas.

## Confirmação da busca

| Grupo | V10 completa | V18 completa | V18 com ao menos uma linha |
| --- | ---: | ---: | ---: |
| Exceções | 22/40 | 23/40 | 31/40 |
| Definições | 3/40 | 11/40 | 30/40 |
| Duas fontes | 0/40 | 3/40 | 21/40 |
| Vocabulário | 22/40 | 22/40 | 22/40 |
| Mistos | 26/40 | 28/40 | 29/40 |
| Total | 73/200 | 87/200 | 133/200 |

Nos mistos, a candidata obteve 7/10 em cada categoria. A V10 obteve 6/10
em regra simples, 6/10 em isolamento, 7/10 em conflito e 7/10 em versão.
Nenhum grupo alcançou o piso de 32/40. Em 46 das 113 falhas houve parte
da prova e em 67 não veio linha útil. Das 40 lacunas, todas receberam
trechos nos dois perfis. Isso não revela se o agente concluiu que faltava
uma regra. O sinal de insuficiência foi recusado no desenvolvimento.
A meta de 38 abstenções da busca fica sem demonstração.

Por autoria, 56/100 passaram a 70/100 e 17/100 permaneceram 17/100.
O limite inferior de 95% para a diferença por reamostragem pareada foi
de 4,5 pontos, abaixo dos dez exigidos. É uma estimativa condicional à
independência dos casos, que as estruturas recorrentes não asseguram.
Não se pode atribuir a diferença ao autor em si.

O total de linhas fora da prova mínima passou de 731 para 783, podendo
incluir trechos úteis e repetições. Os pacotes passaram de 591.634 para
636.656 bytes. O percentil 95 da consulta instrumentada passou de 4,347
para 17,175 ms. Houve processos simultâneos e trabalho adicional de
classificação no adaptador experimental. A medição não isola o custo
de cada algoritmo e excedeu o limite operacional proposto.

### O que mudou com a revisão técnica

O revisor demonstrou que uma citação com o papel errado ou um apoio
sem vínculo legítimo podia passar na verificação. Também identificou
o risco de revelar posições do gabarito. Corrigimos o diagnóstico na
branch em `3ceab6a`. Preservamos o protótipo e o avaliador originais
da confirmação, inclusive suas limitações.

Na reprodução para conferir a compatibilidade, a nota, o tamanho e a
presença de segunda consulta coincidiram nas 240 perguntas de cada grupo.
A V10 passou nos 240 pacotes. Dos 264 pacotes da candidata, 21 indicaram
uma citação relacionada por meio de um campo experimental de apoio à
leitura que o contrato da V10 não reconhece. O novo verificador recusou
os 21. Dezoito atingiram perguntas distintas com prova completa.
Só a primeira entrega usa essa relação experimental. Se exigirmos
também esse contrato, restam **69/200**, abaixo dos 73/200 da V10.
O problema é de representação do vínculo. As linhas foram conferidas
contra o texto original. Manter as duas leituras e bloquear a promoção.
As sessões dos operadores usaram a representação experimental congelada.

## Dois pilotos de operadores

| Condição | Piloto 1 com prova | Tokens | Piloto 2 com prova | Tokens |
| --- | ---: | ---: | ---: | ---: |
| A · apenas manual | 5/12 | 223.483 | 6/12 | 244.068 |
| B · padrão | 4/12 | 266.279 | 3/12 | 288.271 |
| C · V10 | 4/12 | 236.079 | 4/12 | 236.715 |
| D · automática | 4/12 | 233.407 | 5/12 | 229.367 |
| E · sob demanda | 4/12 | 243.542 | 4/12 | 233.189 |

A política automática D e a sob demanda E usaram a dupla da V12 no
primeiro piloto. No segundo, acrescentaram a consulta complementar da V16.
D completou uma missão a mais e consumiu menos tokens que E no segundo
piloto. Escolhemos D para a confirmação. Todos os controles ficaram abaixo
do teto de acertos. Aplicamos a via de qualidade com 80 missões.
A análise independente concordou com as decisões e provas das 43 respostas
concluídas dos pilotos. Houve 77 interrupções por tokens. Nenhuma foi repetida.

Na política E, houve consulta em 23 das 24 missões dos dois pilotos.
Os operadores pediram o manual nas 120 sessões. Repetimos em laboratório
a pergunta inicial de cada missão com saldo integral pela rota automática
e pela ferramenta sob demanda. Nas 24 comparações o pacote serializado
e o saldo de caracteres, chamadas e posições coincidiram. No uso livre,
o agente pode escolher outros termos ou dispensar a consulta.

## Confirmação dos operadores

Oitenta situações inéditas passaram pelos mesmos quatro grupos. Eram 32
defeitos, 24 comportamentos corretos, 16 lacunas e oito conflitos. Quarenta
manuais tinham ao menos 20 mil caracteres. Os comprimentos variaram de
1.438 a 35.629 caracteres. Os quatro grupos tinham acesso aos originais.
O grupo B recebeu a busca padrão, C a V10 e D a candidata automática.

| Acesso | Decisões com prova | Interrompidas | Tokens por prova | Provas em manuais longos |
| --- | ---: | ---: | ---: | ---: |
| A · manual | 43/80 | 37 | 32.590 | 13/40 |
| B · padrão | 30/80 | 50 | 53.962 | 9/40 |
| C · V10 | 38/80 | 42 | 39.499 | 10/40 |
| D · candidata | 30/80 | 50 | 53.212 | 7/40 |

**A candidata ficou 42 decisões abaixo da meta de 72.** Frente ao padrão
houve sete ganhos e sete perdas. O limite inferior ajustado da diferença
foi de menos dez pontos percentuais. A redução observada de 1,4% em tokens
por acerto também é incerta. A candidata perdeu oito decisões líquidas
frente à V10 e 13 frente ao manual. O uso do manual sozinho foi o mais
eficiente neste ensaio. Os grupos podem se comportar de outra forma com
outros agentes, acervos e orçamentos.

Os agentes pediram o manual nas 320 sessões.
Das 240 sessões com entrega automática, dez tiveram pedido de nova busca.
Seis receberam novo pacote, nenhum vazio. Quatro ficaram sem pacote
adicional. O saldo pode impedir outra entrega. A contagem não confirma
que cada leitura solicitada foi recebida e usada, nem mede a frequência
de consulta dos agentes do AXIOM em trabalho real.

Quatro juízes independentes examinaram as 141 respostas concluídas dentro
do orçamento sem saber o grupo. Concordaram com as decisões e as provas.
Em cinco respostas apontaram detalhes de busca ou metadados não verificáveis
somente pelo manual. Não eram necessários para a conclusão. Não houve
falso alarme observado entre as respostas aceitas. Houve 179 sessões sem
decisão válida por orçamento, incluindo oito com resposta já fora da regra.
Em todas as 179 o agente pediu o manual. Não houve nova tentativa, chamada
a ferramenta externa ao conjunto autorizado ou erro de ferramenta registrado.

## Limites e custo da campanha

O programa observa o consumo quando chega uma mensagem. Na confirmação,
178 sessões ultrapassaram 20 mil tokens e uma atingiu exatamente o limite.
O maior consumo chegou a 32.292. O excedente de 718.109 entrou na conta de
6.117.580 tokens. **O teto por sessão não foi garantido.** As interrupções
mostram o efeito conjunto da janela de consumo, conhecimento, instruções
e ferramentas. Não isolamos a parcela de cada um. Os tempos de sessões
interrompidas não significam respostas mais rápidas.

Os 120 pilotos e as 320 sessões de confirmação usaram 8.551.980 tokens
medidos pela CLI do Claude Sonnet 5.6 medium. Oito execuções de
desenvolvimento no Opus 5.6 medium somaram 2.537.510 tokens e estimativa
de US$ 8,03. A estimativa com provisão dos operadores ficou em US$ 127,90,
incluindo US$ 0,50 para cada uma das 247 sessões sem preço final.
Não são valores faturados. A coordenação e os subagentes Astra não
disponibilizaram medição equivalente. Não é possível certificar o limite
global de preparação e revisão.

Os manuais sintéticos e as perguntas são distintos dentro de cada lote
final. Não demonstramos independência dos modelos de redação, cobertura
de domínios inéditos nem representatividade do trabalho real. Os conjuntos
dos dois autores produziram resultados diferentes nos dois testes. Os gabaritos de
agentes usam uma lista mínima de linhas por caso. A revisão cega foi o
controle adicional para interpretações equivalentes. Essa campanha não
mede descoberta de defeitos por exploração livre.

## Decisão e próxima hipótese

Preservar a busca atual e o piloto opcional da V10. Manter as experiências
fora do uso operacional. A próxima hipótese é devolver primeiro um índice
curto com a regra e o endereço exato do anexo. Entregar a definição ou
exceção original ao pedir o trecho, com vínculo validado e saldo visível.
Por exemplo, uma regra autoriza a devolução e o anexo exclui personalizados.
A prova só está completa se a definição ligar o item ao tipo excluído.
Hoje o protótipo pode trazer só a regra. Em duas fontes, apenas três
das quarenta perguntas receberam todas as linhas.

Antes de nova confirmação, testar a compatibilidade dos apoios, a leitura
por endereço e a previsão de custo antes da próxima chamada em casos de
desenvolvimento. Preservar o manual como controle. Separar custo do
pacote, consulta e releitura. Repetir a avaliação final com famílias
inéditas e orçamento verificável. A V18 já é conhecida.
