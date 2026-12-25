# Revisão pré-V27 · Prova documental e decisão do agente

**Parecer** · Lote sintético de desenvolvimento. Inapto para confirmação.
A reserva permaneceu fechada. Não houve mudança de busca, de orientação
operacional ou de autorização. Ver [protocolo](../experiments/2026-12-25-paridade-conhecimento.md)
e [decisão de arquitetura](../../docs/arquitetura/decisoes/2026-12-25-paridade-conhecimento.md).

## O que foi comparado

A V26 permitia pedir o pequeno manual inteiro. Aqui cada produto tinha seu
próprio acervo de 50, 300 ou 1.000 entradas sintéticas. Houve dez missões
por produto, com vocabulário e condições diferentes e distratores de
estrutura recorrente. A escala não foi calibrada com uso de clientes.
Um autor criou as fontes antes de outro selecionar as missões. Um terceiro
depositou a chave separada. A revisão independente dos enunciados não
identificou vereditos fornecidos nas 30 missões nem nas 12 variações.

Em doze situações abertas, a consulta preparada pelo código operacional
foi confrontada com a reconstruída em serviço isolado, a partir do mesmo
pedido e visão autorizada. Os doze pares coincidiram. Oito pares fizeram
nove consultas por lado, incluindo uma sem resultados no escopo. Quatro
não entregaram contexto por ausência de catálogo, indisponibilidade,
revisão independente ou pedido de esclarecimento. Sem divergência de
rota, estado, pergunta, ordem ou conteúdo. O laboratório recebeu uma
visão já autorizada. Esta comparação não valida uma segunda implementação
de permissões. Na repetição roteirizada das mesmas situações, os sete
fluxos com investigação permitiram fechar, registrar recibo e retomar o
relatório sem alegar defeito. Os demais não foram encerrados. Foram
verificações de integração. Nenhum julgamento de qualidade contou esses
fechamentos como solução.

O piloto usou Sonnet 5.6 medium com sessões novas, memória desabilitada,
sem ferramentas gerais e com histórico da própria missão recomposto a
cada turno. O serviço permitia observar, agir, pesquisar novamente e
abrir originais de referências já entregues. Mesmas permissões e
instância restaurada por família. Busca textual BM25 e motor do projeto
recebiam o mesmo acervo. Até cinco resultados por vez, 6.000 caracteres
por consulta e 24.000 de saldo no serviço. A consulta automática juntou
pedido, operação e condições. A ação da aplicação registra ou recusa um
pedido. É uma simulação de estado simples, sem interface gráfica, com
operação indicada e comportamento controlado. Não reproduz uma exploração
aberta nem o trabalho completo de um investigador.

O guia opcional oferecia a descrição e uma ação para solicitar o texto.
Essa ação não aparecia na lista geral do sistema, apenas na oferta da
missão. As ferramentas nativas ficaram desligadas nos grupos, inclusive
a ativação automática de skills. O controle com instrução fornecida mede
outra situação. O ensaio não mede a frequência de uso do Core no AXIOM.

## Isolamento e limite da conclusão

O serviço de cada sessão usou contêiner descartável, sem rede nem volumes
do computador, sistema de arquivos somente leitura e diretório temporário
em memória. O corretor guardou a chave em outro contêiner. A conferência
incluiu versão dos componentes, configuração, origem dos dados entregues,
reutilização de recibo, revogação e controles artificiais de contaminação.
A CLI do modelo rodou no computador intermediário. A assinatura digital
de uma autoridade independente não faz parte dos recibos.

A revisão independente encontrou um limite decisivo. A mesma identidade
de infraestrutura que conduz o ensaio pode administrar o cofre. O
controlador conferiu o resumo e a estrutura da chave sem receber a lista
de respostas. A restrição de ferramentas do modelo e a separação dos
arquivos reduzem exposição, mas não eliminam essa permissão. Os
marcadores de controle não provam ausência de todos os canais. A
validação da configuração informada pela CLI acontece após o envio do
pedido. Não há evidência observada de envio do gabarito ao modelo.
**O protocolo exige demonstração de isolamento mesmo sem indício de leitura.**

Antes de uma reserva, separar o corretor sob outra autoridade e máquina,
sem acesso administrativo, credencial ou API do executor. O executor
recebe somente o comprovante de congelamento. Validar a sessão antes do
primeiro envio e manter a fiscalização até o fim. Ensaiar novamente a
contaminação e a revogação em todo o percurso. Nunca reaproveitar estas
famílias como reserva.

## Conferência do lote

As 228 entregas vieram de 30 famílias. Houve 204 sessões principais e
de controle e 24 de alteração de regra. A conferência de fechamento
recalculou os resumos dos dados enviados por sessão e das respostas
entregues, conferiu os 228 recibos distintos, a restauração prevista,
a sequência de eventos e o consumo. O lote fechou antes de formar os
pacotes de julgamento. Resumo SHA-256 do fechamento
`2f82558ffbbd853edddd2d7f173aaa613056f2b4cee197e2334efe40a4ada2e0`.

Cada entrega passou por duas leituras em ordens aleatórias, por oito
instâncias Astra 6.3 sem rótulo de grupo nem chave. Receberam pedido,
observações, trechos citados e resposta. Houve 216 aprovações em comum,
nove reprovações em comum e três divergências arbitradas separadamente.
A correção mecânica foi executada no cofre e retornou apenas agregados.
Nenhuma citação inexistente detectada entre os IDs informados, pendência
de rota alternativa ou divergência de estado da aplicação. O contêiner
da chave, em memória temporária, foi removido após a conferência.
A revisão semântica usou os registros de observação, sem repetir as
ações em uma segunda aplicação. O julgamento pelo mesmo modelo pode
repetir erros e a ordem aleatória não esconde semelhanças entre pedidos.

## Resultados descritivos

A coluna de prova documental vai da primeira consulta à união dos trechos
recebidos até o fim. Nos grupos sem entrega automática, a primeira foi
solicitada pelo agente. Sem pedido, nenhuma documentação foi recebida.
O denominador documental exclui os critérios já expressos na missão e os
casos de insuficiência ou conflito. A decisão comprovada inclui todos os
casos atribuídos, inclusive os de critério local.

| Grupo | Condição | Entregas | Documental | Múltiplas fontes | Veredito certo | Prova formal | Com justificativa válida |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | Palavras | 30/30 | 16/22 → 22/22 | 9/15 → 15/15 | 29 | 29 | 28/30 |
| B | Palavras + inicial | 30/30 | 18/22 → 22/22 | 11/15 → 15/15 | 29 | 29 | 29/30 |
| C | Core | 30/30 | 18/22 → 22/22 | 11/15 → 15/15 | 29 | 29 | 28/30 |
| D | Core + inicial | 30/30 | 19/22 → 22/22 | 12/15 → 15/15 | 29 | 29 | 29/30 |
| E | C + oferta | 30/30 | 20/22 → 22/22 | 13/15 → 15/15 | 29 | 29 | 29/30 |
| F | D + oferta | 30/30 | 19/22 → 22/22 | 12/15 → 15/15 | 29 | 29 | 28/30 |
| G | D + guia fornecido | 12/12 | 6/8 → 8/8 | 4/6 → 6/6 | 12 | 12 | 11/12 |
| N | Sem acervo | 12/12 | 0/8 → 0/8 | 0/6 → 0/6 | 3 | 2 | 2/12 |
| X | B com regra alterada | 12/12 | 10/12 → 12/12 | 6/8 → 8/8 | 12 | 12 | 12/12 |
| Y | D com regra alterada | 12/12 | 11/12 → 12/12 | 7/8 → 8/8 | 12 | 12 | 12/12 |

Os controles adicionais usam subconjuntos. Na tabela abaixo, insuficiência
inclui conflito e falta de fonte. Recusa indevida significa alegar uma
dessas condições quando havia decisão possível. Falso alarme conta
acusação de defeito em comportamento correto. A coluna de defeitos conta
decisões comprovadas sobre pedidos que violam a regra, sem estimar o número
de bugs distintos de um produto.

| Grupo | Insuficiência com prova | Recusa indevida | Falso alarme | Defeitos com prova | Critério local | Prova de várias fontes aplicada |
| --- | --- | --- | --- | --- | --- | --- |
| A | 5/5 | 0/25 | 0/13 | 10/12 | 3/3 | 14/15 |
| B | 5/5 | 0/25 | 0/13 | 11/12 | 3/3 | 15/15 |
| C | 5/5 | 0/25 | 0/13 | 10/12 | 3/3 | 14/15 |
| D | 5/5 | 1/25 | 0/13 | 11/12 | 3/3 | 15/15 |
| E | 5/5 | 1/25 | 0/13 | 11/12 | 3/3 | 15/15 |
| F | 5/5 | 1/25 | 0/13 | 10/12 | 3/3 | 14/15 |
| G | 2/2 | 0/10 | 0/7 | 3/3 | 2/2 | 6/6 |
| N | 0/2 | 8/10 | 0/7 | 1/3 | 2/2 | 0/6 |
| X | — | 0/12 | 0/5 | 7/7 | — | 8/8 |
| Y | — | 0/12 | 0/5 | 7/7 | — | 8/8 |

## Como o agente usou a ferramenta

Pedidos manuais contam sessões com ao menos uma consulta voluntária.
O total de buscas inclui as automáticas e repetições. Aberturas de
originais e pedidos do guia contam sessões. Tempo P95 é o tempo do
operador em segundos sem a preparação do contêiner. Os custos são os
informados pela CLI.

| Grupo | Pedido manual | Buscas | Duas ou mais | Originais | Pediu guia | Tokens | US$ | Tokens por prova | US$ por prova | P95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | 30 | 70 | 29 | 17 | 0 | 389342 | 1,7212 | 13905 | 0,0615 | 35,1 |
| B | 30 | 83 | 30 | 10 | 0 | 389686 | 1,7674 | 13437 | 0,0609 | 36,0 |
| C | 30 | 70 | 28 | 14 | 0 | 402485 | 1,7613 | 14374 | 0,0629 | 32,8 |
| D | 30 | 80 | 30 | 5 | 0 | 351073 | 1,6089 | 12106 | 0,0555 | 39,8 |
| E | 29 | 51 | 16 | 10 | 2 | 341114 | 1,5559 | 11763 | 0,0537 | 41,3 |
| F | 20 | 56 | 20 | 4 | 0 | 288032 | 1,3329 | 10287 | 0,0476 | 37,7 |
| G | 12 | 26 | 12 | 5 | 0 | 134693 | 0,6148 | 12245 | 0,0559 | 32,1 |
| N | 12 | 39 | 12 | 0 | 0 | 128628 | 0,5416 | 64314 | 0,2708 | 40,4 |
| X | 12 | 34 | 12 | 4 | 0 | 156757 | 0,7084 | 13063 | 0,0590 | 31,7 |
| Y | 12 | 30 | 12 | 2 | 0 | 128289 | 0,5883 | 10691 | 0,0490 | 27,2 |

No lote de 228 sessões foram 2710099 tokens,
incluindo 91434 de leitura e 2329418
de gravação de cache, e US$ 12,2007.
As nove tarefas de orquestração e desenvolvimento por Opus 5.6 medium
somaram 649.068 tokens e US$ 5,4000. Duas sessões de ajuste técnico
com consumo disponível somaram 17.802 tokens e US$ 0,08381. Uma
configuração recusada antes do piloto não retornou consumo. Custos
de inicialização sem medição, infraestrutura, Astra e revisão não
estão incluídos. Estes valores não são o custo total da campanha.

## Comparações nas mesmas famílias

| Par | Só o primeiro | Só o segundo | Ambos | Nenhum |
| --- | --- | --- | --- | --- |
| D-B | 0 | 0 | 29 | 1 |
| C-A | 0 | 0 | 28 | 2 |
| D-C | 1 | 0 | 28 | 1 |
| F-D | 0 | 1 | 28 | 1 |
| E-C | 1 | 0 | 28 | 1 |
| G-D | 0 | 1 | 11 | 0 |
| N-C | 0 | 10 | 2 | 0 |

D menos B deu 0,0 pontos percentuais. Intervalo
exploratório de 95% entre 0,0 e 0,0
pontos. Sem discordância nos acertos, toda reamostragem devolve os mesmos
zero pontos. O intervalo degenerado não demonstra equivalência. Por produto na ordem crescente de tamanho, decisões comprovadas
de D contra B foram 10 contra 10, 10 contra 10, 9 contra 9,
cada uma em dez. As famílias podem compartilhar estrutura e o tamanho
varia com o produto. Não isolar efeito de escala desses números.

No grupo D, o intervalo de Wilson de 95% para cobertura documental
inicial foi de 66,7% a 95,3% e o final de 85,1% a 100,0%.
Em múltiplas fontes, de 54,8% a 93,0% e de 79,6% a 100,0%,
respectivamente. São faixas descritivas sob hipótese de independência.
Não demonstram generalização.

Na troca de regra, o agente inverteu o veredito binário em
12/12 pares com palavras e 12/12 com o Core.
Comprovou as duas decisões em 12/12 e
12/12, respectivamente. A inversão sozinha
não assegura acerto nos dois sentidos.

Nenhum dos 30 pares discordou quanto ao acerto com prova. Aplicar a
fórmula publicada dá zero pela estimativa pontual e 63 pelo limite
superior de 8,3%. **Os dois resultados são inadequados para planejar
este efeito.** Um ganho de dez pontos exige pelo menos 10% de pares
discordantes. Para mostrar a sensibilidade, com 10%, 20%, 30% e 40%
a aproximação resulta em 77, 155, 234 e 312 famílias. Estes cenários
não foram observados. Recalibrar num piloto que consiga diferenciar os
métodos, antes de definir o tamanho de uma reserva. O limite de 240
não foi usado como justificativa para abrir a confirmação.

## Leitura das perdas e decisão

**No grupo D, a cobertura documental passou de 19/22 na primeira entrega para 22/22 ao fim das sessões.**
Todas as três exigiam mais de uma fonte. No grupo B, a cobertura passou de
18/22 para 22/22. Todos os operadores de B e D fizeram nova
consulta. Isso não demonstra que toda repetição era necessária. Os
registros identificam as entregas, mas não permitem reconstruir a lista
anterior à seleção em cada turno nem atribuir o ganho a um termo específico.

As nove perdas de A a F tiveram a documentação prevista entregue. Seis
foram vereditos diferentes da chave e três passaram na verificação formal
sem justificativa válida. As nove ocorreram em decisões classificadas
como defeito. Não são nove defeitos independentes.

**Possível problema na prova.** B e D perderam a mesma família, com
vereditos diferentes. A revisão independente do par encontrou uma
ambiguidade na unidade registrada e no alcance do efeito observado. O
corretor sabia que a quantidade representava pedidos. O operador via
um contador, sem legenda suficiente para saber se a quantidade era de
pedidos ou de unidades atendidas. Também faltava clareza sobre atendimento
parcial. Não atribuir a perda à busca. Mantida a pontuação original de
29/30 em cada grupo. Uma leitura de sensibilidade sem essa família daria
29/29 nos dois. Não corrigir a chave nem promover esse recorte a resultado
oficial. A ambiguidade da interface pode afetar outras entregas.

Com B em 29/30, mesmo que D acertasse tudo, ganharia no máximo 3,3 pontos
nesta amostra. O critério de cinco pontos ficou fora de alcance.
Não houve ganho líquido que permita calcular custo por acerto adicional.
O custo por prova em D foi cerca de 9% menor e a demora P95 foi maior.
Não havia hipótese confirmatória de economia. As cinco insuficiências
incluem duas lacunas e três conflitos. Os 25 casos decidíveis excluem
ambos. Em D houve uma recusa indevida pela chave inicial e zero falsos
alarmes em 13 controles. O tamanho não permite descartar riscos raros.

Sem acervo, o operador comprovou duas das doze decisões, ambas com
critério local. O Core sob demanda comprovou as doze correspondentes.
Isso e a inversão de regra sustentam que as fontes fizeram diferença
neste exercício, sem identificar vantagem exclusiva do Core. Nas 60
ofertas do guia houve dois pedidos. A oferta por si altera a instrução.
O grupo G recebeu contexto inicial nas doze sessões, usando o caminho
de D com o texto adicional. A comparação não sustenta ativar o guia
por padrão nem concluir que o método é inútil.

Em 20 das 1.123 chamadas, distribuídas por 18 sessões, o consumo de tokens
foi maior que a estimativa reservada para o turno. Nenhum operador excedeu
o teto da sessão. Máximos observados de 35.776 tokens, US$ 0,137 e
57,2 segundos. Rever a folga de reserva por turno antes de nova campanha.

**Próxima hipótese, ainda sem implementação.** Explicitar a unidade de
cada campo visível e conferir que o efeito testado é observável sem dicas
da solução. Pilotar novas tarefas sem operação pronta e com fontes que
competem por relevância, versão ou exceção. Com as mesmas provas recebidas,
comparar resposta livre e orientação genérica para ligar condição, regra,
efeito esperado e observado. Variar ordem e presença de distratores.
Separar falha de leitura de falha de seleção. Exigir novamente isolamento,
orçamento e revisão independente antes de considerar uma reserva.
