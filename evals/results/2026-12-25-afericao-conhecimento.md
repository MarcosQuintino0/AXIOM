# Segundo piloto pré-V27 · Como medir o uso da prova

[Protocolo e condições](../experiments/2026-12-25-afericao-conhecimento.md)
e [contratos de engenharia](../../docs/engenharia/medicao-conhecimento.md).

## O que mudou

O piloto anterior registrava uma unidade sem explicar se representava
pedido ou item. Agora o estado informa a quantidade solicitada, a reserva,
o atendimento, a devolução, o cancelamento, o saldo e os contadores de
pedidos com suas unidades. No controle aberto, atender quatro unidades de
doze deixou oito pendentes e um pedido parcialmente atendido. O agente
escolhe a operação e a quantidade. A tarefa pede conferir se a transação
deveria ser aceita ou recusada. A mudança de estado é real na simulação,
mas os usuários, acervos e regras são fictícios.

Foram 187 verbetes em três acervos de 63, 60 e 64 entradas. Três autores
prepararam os acervos e outro escreveu 24 pedidos depois de fixar os
documentos. A revisão dos enunciados procurou pistas, incompatibilidades
de unidade e clareza. A instrução comum admite insuficiência. A posição de
cada missão foi embaralhada. As ações se repetem em três domínios. Não
assumir independência entre as oito estruturas de tarefa nos três
produtos ou representatividade de acervos reais.

O Claude CLI Opus 5.6 medium coordenou as especificações dos módulos. O
operador foi Sonnet 5.6 medium. Não recebeu ferramentas gerais, memória,
cadastro de produto ou arquivos do repositório. A CLI validou a
configuração com um turno neutro antes de liberar cada entrada da
missão e conferiu novamente a configuração na resposta. O serviço usou
contêiner novo, sem rede ou volumes, raiz somente leitura, versão
verificada antes e configuração conferida também ao fim. O intermediário
continua no computador do operador. Entre turnos, somente a conversa da
missão foi recomposta, sem reaproveitar sessão do modelo.

B e D receberam o pedido como consulta inicial e podiam pesquisar
novamente. B classificou os verbetes com BM25. D usou a busca híbrida
do Core na revisão `9be66c2`, sem alterações no motor. O serviço limitou a entrega a cinco resultados por pesquisa,
6.000 caracteres por consulta e 24.000 de saldo. Para L e R, a aplicação
repetiu os eventos reais de D. O comparador conferiu igualdade de estado,
transações e pacote de trechos nos dois lados. Não repassou a conclusão
de D. A ordem dos trechos variou entre missões. A orientação direta de
R não testa a descoberta de uma skill.

## Fechamento e controle da chave

O primeiro lote foi fixado antes das sessões. O primeiro processo interrompeu a
coleta por uma falha da API com consumo medido, sem resposta final. A
retomada preservou os 28 registros já produzidos, conferiu o resumo do
segmento, manteve a falha no denominador como abandono e processou apenas
as tentativas restantes. O protocolo de segurança e os critérios de
correção foram mantidos. Nenhum pedido recebeu nova tentativa.

| Comparação | Recibos | Entregas | Falhas |
| --- | --- | --- | --- |
| B e D, dois mecanismos de busca | 48 | 47 | 1 |
| L e R, o mesmo registro com ou sem orientação | 48 | 48 | 0 |

O fechamento exigiu as 96 tentativas previstas, um recibo por tentativa
e resumos compatíveis. A conferência incluiu versão dos componentes,
identidade dos dados enviados, conclusão da sessão e consumo.
O resumo SHA-256 do conjunto de registros de fechamento é
`1c774914ac1be376982581d1763258ef58a6af79852eea2a580549b23c81c61f`.

A rubrica foi congelada antes da coleta. A chave individual foi
construída somente após o fechamento por dois avaliadores novos por
domínio, sem respostas de operadores. Cada um reproduziu as transações
na instância restaurada e avaliou as normas. O protocolo prevê arbitragem para
diferenças de decisão ou de referências antes de confrontar entregas.
Na segunda etapa, revisores sem grupo nem chave verificam a justificativa
com as observações e referências citadas disponíveis. A correção
mecânica confere o veredito, a quantidade, a operação e o conjunto
suficiente de fontes recebidas. Um pedido de esclarecimento não ganha
crédito só porque uma busca voltou vazia.

Esse desenho retira a necessidade de um arquivo de respostas durante a
execução. Não comprova que nenhum outro arquivo existia na máquina.
A mesma administração continua capaz de alterar o coletor, os dados e
os resumos. As sessões dos revisores foram separadas por contexto e
instrução, sem segunda autoridade de infraestrutura. Dois avaliadores
do mesmo modelo podem errar juntos. Este lote é de desenvolvimento.
A reserva requer ambiente e identidade administrativa separados.

## Primeira rodada, 24 pedidos de 3 produtos

Houve concordância integral nas 24 chaves. As duas leituras de cada
entrega também coincidiram na aplicação da rubrica semântica. Isso não
elimina o risco de erro comum. As contagens abaixo usam a chave original.

A coluna de ação exige a transação e a quantidade certas. Em L e R,
a ação é herdada do registro de D. A cobertura de prova documental
considera somente as 21 decisões com regra suficiente. A decisão
comprovada também considera as três lacunas e exige justificativa. As
consultas voluntárias contam chamadas além da entrega inicial. O tempo
P95 mede o operador sem a inicialização do contêiner. O custo é o
informado pela CLI.

| Grupo | Entregas | Ação certa | Prova inicial | Prova ao fim | Veredito certo | Decisão com prova |
| --- | --- | --- | --- | --- | --- | --- |
| B | 24 | 21 | 0/21 | 6/21 | 19 | 7/24 |
| D | 23 | 20 | 0/21 | 2/21 | 14 | 3/24 |
| L | 24 | 20 | Fixa | 2/21 | 14 | 3/24 |
| R | 24 | 20 | Fixa | 2/21 | 14 | 3/24 |

| Grupo | Violações comprovadas | Falsos alarmes | Recusas indevidas | Lacunas com prova | Consultas voluntárias | Tokens | US$ | P95 em s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B | 1/4 | 1/17 | 4/21 | 2/3 | 63 | 506854 | 1,5129 | 35,7 |
| D | 0/4 | 0/17 | 9/21 | 1/3 | 78 | 587685 | 1,8149 | 34,2 |
| L | 0/4 | 0/17 | 10/21 | 1/3 | — | 143074 | 0,4759 | 18,0 |
| R | 0/4 | 1/17 | 9/21 | 1/3 | — | 166522 | 0,5467 | 16,9 |

A referência B comprovou quatro pedidos que D não comprovou. D não
teve ganho exclusivo. Ambos acertaram três e ambos perderam 17. Sem
o par da falha da API em D, os ganhos exclusivos de B caem de quatro
para três, em 23 famílias. Por produto, B comprovou 1, 4 e 2 e D
comprovou 0, 2 e 1, respectivamente, em oito pedidos por produto.
Na comparação de interpretação, L e R comprovaram as mesmas três.
A orientação não compensou a falta de material. Só havia dois registros
com todas as fontes decisivas e quatro sem a ação. Não inferir que o
guia seja inútil quando o agente tem toda a prova.

O diagnóstico não sustenta trocar o mecanismo de busca. Há só quatro
pares discordantes e a distribuição favorece tarefas difíceis.
A dificuldade removeu o teto anterior ao custo de concentrar o lote
no extremo oposto. O controle caiu abaixo de 90% e houve pelo menos
três discordâncias, mas a amostra não foi requalificada para confirmar
ganho. A proporção observada de discordâncias de 16,7% leva a 129
famílias na aproximação. No cenário conservador, o limite de 32,4%
leva a 252, acima das 240 previstas. A auditoria recusou esse desenho.
Para L e R, discordância zero também bloqueia o planejamento.

### Onde a evidência ficou pelo caminho

| Fontes mínimas | Famílias | B ao encerrar | D ao encerrar |
| --- | --- | --- | --- |
| Duas | 8 | 6 | 2 |
| Três | 8 | 0 | 0 |
| Quatro | 5 | 0 | 0 |

**Nenhum dos dois mecanismos reuniu a prova completa nos 13 pedidos que exigiam três ou quatro fontes.**
Em D faltou uma fonte em nove pedidos, duas em seis, três em três e
quatro em um. Das 14 decisões com veredito certo, nove acertaram uma
decisão binária sem receber o conjunto de prova previsto. Duas
identificaram a lacuna, mas ficaram sem a transação comprovada.
O Core comprovou as duas decisões binárias nas quais recebeu toda a
prova. A amostra não permite concluir que a interpretação já é adequada.

Repetimos depois da correção somente a consulta inicial, a mesma nos
dois motores. A ordem entregue nas 42 consultas decidíveis conferiu
com os registros. A tabela abaixo é uma simulação de posição na lista
com orçamento de caracteres ampliado, sem chamar agentes novamente.
Não representa o que seria lido, aplicado ou pago por eles.

| Até a posição | B, prova completa | D, prova completa |
| --- | --- | --- |
| 5 | 0/21 | 0/21 |
| 10 | 2/21 | 0/21 |
| 20 | 2/21 | 1/21 |
| Toda a lista obtida | 20/21 | 15/21 |

Na consulta inicial, seis pedidos do Core continuaram incompletos mesmo
ao verificar toda a lista obtida. Em outros 15, todas as fontes estavam
na lista e não couberam entre as cinco primeiras. Dobrar a quantidade
de resultados não resolveu esses pedidos. A trilha retém IDs por chamada,
sem o texto das reformulações voluntárias. Não atribuir a mesma causa
a todas as consultas seguintes.

### A chave pode exigir demais ou de menos

Após a pontuação, dois revisores dividiram 40 registros com ação e
resposta de B e D e verificaram se os trechos citados sustentavam a
autorização. Entre os vereditos binários corretos, seis discordâncias
sobre suficiência receberam outra leitura com o acervo completo.
Em uma entrega de D, o revisor considerou suficiente uma rota que
a chave não admitiu. Em uma de B, considerou insuficiente uma prova
aceita. Apenas como sensibilidade, trocar esses dois créditos levaria
a 6/24 contra 4/24. O placar oficial não foi alterado. O próximo
protocolo precisa separar definições indispensáveis de contexto
redundante e revisar rotas alternativas antes de comparar os grupos.

## Segunda rodada, 10 pedidos em um novo produto

A primeira rodada não tinha decisão binária resolvida por uma única
fonte. Fizemos a segunda calibração prevista, em acervo novo de 16
verbetes da biblioteca. Foram 40 entregas em 40 tentativas. Resumo do
fechamento
`e8100c84723fb61061dca489888135d9f95f85654d519521047cad0943c2cff8`.
A chave foi derivada depois do fechamento, com concordância nos dez
pedidos. As duas leituras semânticas de cada resposta coincidiram.

Mantivemos a pesquisa em B e D. No controle de interpretação L e R, os
dois lados receberam os eventos reproduzidos a partir de D e **todos os
16 verbetes**, sem identificação da resposta ou dos documentos relevantes.
Esse controle mede a aplicação da prova disponível. Não mede recuperação
e não entra no placar da rodada anterior.

| Grupo | Entregas | Ação certa | Prova inicial | Prova ao fim | Veredito certo | Decisão com prova |
| --- | --- | --- | --- | --- | --- | --- |
| B | 10 | 10 | 4/8 | 8/8 | 10 | 10/10 |
| D | 10 | 10 | 4/8 | 8/8 | 10 | 10/10 |
| L | 10 | 10 | Fixa | 8/8 | 10 | 10/10 |
| R | 10 | 10 | Fixa | 8/8 | 10 | 10/10 |

| Grupo | Violações comprovadas | Falsos alarmes | Recusas indevidas | Lacunas com prova | Consultas voluntárias | Tokens | US$ | P95 em s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B | 4/4 | 0/4 | 0/8 | 2/2 | 12 | 129964 | 0,3708 | 23,7 |
| D | 4/4 | 0/4 | 0/8 | 2/2 | 16 | 150360 | 0,4331 | 25,3 |
| L | 4/4 | 0/4 | 0/8 | 2/2 | — | 47955 | 0,1567 | 7,1 |
| R | 4/4 | 0/4 | 0/8 | 2/2 | — | 50206 | 0,1746 | 8,0 |

Nos dois motores, os quatro pedidos de uma fonte estavam completos na
consulta inicial. Nenhum dos quatro que exigiam duas fontes estava
completo nesse ponto. Todos os oito decidíveis terminaram com a prova
necessária. As duas lacunas foram tratadas. O teto de acerto do
controle impede medir ganho, e a auditoria rejeitou as duas comparações.
A disponibilidade integral neste lote pequeno não estima o efeito da
orientação em tarefas difíceis. Não juntar os lotes em uma única taxa.

## Consumo, limitações e decisão

As 136 tentativas experimentais consumiram 1.782.620 tokens, incluindo
616.819 de leitura e 1.036.945 de gravação de cache. Custo informado de
US$ 5,4857, incluindo a tentativa sem resposta. A soma usa os custos
originais, antes de arredondar os grupos para quatro casas decimais. Os seis trabalhos
de orquestração e desenvolvimento em Opus somaram 379.490 tokens e
US$ 2,8230. Dois ensaios abertos do operador consumiram 16.619 tokens e
US$ 0,0467. Um ensaio de comunicação de dois turnos informou US$ 0,0078.
Custos não medidos de configuração, infraestrutura e revisores Astra
ficam fora dessas somas.

Em 18 de 366 turnos de operação, o consumo efetivo de tokens superou a
estimativa reservada para aquele turno. Nenhuma tentativa passou do teto
global individual. Máximos de 36.527 tokens, US$ 0,104 e 39,4 segundos.
A pré-verificação neutra teve custo e seus tokens foram incluídos.
A diferença de custo entre rodadas não mede economia no AXIOM.

**Decisão.** Manter os comandos de conferência, sem alterar o Core.
A confirmação fica bloqueada. Falta administração independente do
corretor e o tamanho conservador da primeira comparação supera o teto.
A segunda calibração atingiu o teto de acertos. A chave pode ainda
confundir uma definição necessária com contexto redundante. Não há
evidência para recomendar a orientação por padrão.

Para um novo desenho, combinar no mesmo produto regras de uma, duas,
três e quatro origens e lacunas. Fixar a distribuição antes da coleta.
O tamanho da coleção, o vocabulário e a quantidade de fontes mudaram
juntos entre os lotes. Os dados não permitem atribuir a diferença a um
único desses fatores. Registrar em área privada o necessário para repetir
também as consultas voluntárias. Verificar se uma relação explícita
entre a regra e sua definição permitiria localizar os complementos antes
de testar qualquer modificação do motor.
