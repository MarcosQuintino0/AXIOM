# V27 · Assunto da investigação na retomada

**Decisão de engenharia** · Manter o piloto desligado por padrão.
A retomada com assunto antecipou parte das provas no primeiro lote.
Ainda precisamos saber a frequência desse pedido no uso normal.

[Referência](../baselines/2026-12-25-retomada-conhecimento.md) · [Protocolo](../experiments/2026-12-25-retomada-conhecimento.md)
· [Decisão de arquitetura](../../docs/arquitetura/decisoes/2026-12-25-retomada-conhecimento.md)

## O que foi comparado

Cada sessão começou com o mesmo pedido de trabalho, data, orçamento,
permissões e estado do simulador que seu par. Para a pesquisa automática,
o operador retomou a investigação com uma frase genérica. O controle
pesquisou essa frase. O piloto acrescentou título e pedido da missão
interrompida. A entrada real de produto verificou a sessão em leitura.
A coleta repassou os IDs e textos dos resultados. Os agentes pesquisaram
por conta própria e atuaram no simulador sintético, separado da sessão.
A tarefa explícita continuou disponível aos dois lados. Isso permite que
o operador compense uma busca inicial ruim.

O laboratório local reutilizou o protocolo de mensagens do Sonnet 5.6
medium, o simulador de transações e a entrada corrigida da
[calibração mista](2026-12-25-calibracao-mista-conhecimento.md).
Cada tentativa recebeu uma instância em memória. Sem acesso a arquivos,
servidores MCP, histórico externo ou respostas. A ponte permitiu consultas
à visão autorizada, reabertura de fontes recebidas, ações no simulador e
entrega. As ações do produto real permaneceram desativadas. Cada turno
passou pela conferência de modelo e perfil antes do envio do conteúdo.
Os gabaritos de cada lote foram criados depois de fechar as entregas.
Administração comum na mesma máquina. A reserva independente ficou intacta.

## Calibração com a referência repetida

Quatro tarefas do primeiro lote tiveram dois operadores adicionais
com a versão original. Com entradas iguais, as decisões comprovadas
variaram de 3/4 para 2/4 e as consultas extras de 7 para 11. As duas
repetições entregaram todos os documentos ao fim em 3/4. Em uma tentativa
faltou executar a operação. Custo total de US$ 0,4105 e 137.134 tokens.
Os quatro pares mostram variação do agente. Não são tarefas adicionais
para a comparação principal.

## Primeira comparação

Dois autores criaram quatro coleções sintéticas com 16 documentos cada,
três tarefas por coleção. Há dez tarefas com prova suficiente e duas
lacunas. A etapa de correção teve duas leituras independentes dos
conjuntos mínimos. Um terceiro decidiu se era necessária uma definição
auxiliar em um pedido. Os dois revisores das justificativas concordaram
nas 32 entregas, sem conhecer os grupos. Data e autorização da operação
constavam do texto enviado. O veredito mede permissão ou recusa da
quantidade solicitada. Problemas de saldo após a operação têm registro
separado e não mudam essa nota.

| Medida | Referência | Piloto V27 |
| --- | ---: | ---: |
| Todas as fontes na entrega automática | 0/10 | 3/10 |
| Todas até a primeira busca adicional | 4/10 | 7/10 |
| Todas ao encerrar | 8/10 | 9/10 |
| Transação e quantidade pedidas | 12/12 | 12/12 |
| Veredito correto | 12/12 | 12/12 |
| Decisão comprovada, incluindo lacunas | 10/12 | 11/12 |
| Lacunas reconhecidas e justificadas | 2/2 | 2/2 |
| Defeitos comprovados | 3/3 | 3/3 |
| Alarmes falsos entre operações conformes | 0/7 | 0/7 |
| Consultas adicionais | 27 | 20 |
| Consultas incluindo a automática | 39 | 32 |
| Tokens | 213.172 | 198.300 |
| Custo total dos operadores, em US$ | 0,6244 | 0,6017 |
| Custo por decisão comprovada, em US$ | 0,0624 | 0,0547 |
| Tempo médio por missão | 22,9 s | 20,2 s |
| Percentil 95 do tempo | 32,4 s | 32,1 s |

Os dois lados comprovaram dez pedidos em comum. O piloto recuperou
um e nenhum lado comprovou o último. A perda se concentrou nas fontes
ausentes, apesar do veredito certo. Os defeitos comprovados foram os
mesmos. Não há evidência de descoberta de defeitos adicionais.

| Acervo | Provas na referência | Provas no piloto | Pesquisas extras na referência | Pesquisas extras no piloto |
| --- | ---: | ---: | ---: | ---: |
| 1 | 2 | 3 | 7 | 4 |
| 2 | 3 | 3 | 7 | 7 |
| 3 | 2 | 2 | 8 | 6 |
| 4 | 3 | 3 | 5 | 3 |

Todos os operadores voltaram a pesquisar, inclusive nos três pedidos
que já receberam todas as fontes. As chamadas extras caíram 25,9%.
Contando também a automática, a redução foi de 17,9%. O gasto total
caiu 3,6%. A melhora no número de consultas extras justifica investigar,
mas não equivale a uma economia financeira de 20%. A diferença de uma
decisão também apareceu com duas configurações idênticas.

A auditoria de planejamento vetou a ampliação automática. Houve só um
par discordante em 12, abaixo do efeito pretendido de dez pontos
percentuais. O cenário superior estimou 235 famílias. A estimativa
é sensível à amostra e os pedidos se agrupam por coleção.

## Repetição após a mesa técnica

A crítica conjunta de Opus 5.6 medium e de dois revisores recomendou
repetir com tarefas novas. Antes da nova coleta foram fixadas duas
missões por acervo, uma com título informativo e outra com título vago,
ordem alternada, os mesmos limites e o mesmo método. Para manter a
prioridade da mudança, exigir ao menos 20% menos buscas adicionais,
ganho inicial em dois acervos, nenhuma prova perdida, nenhum novo alarme
e nenhum dano nas decisões com título vago. Os resultados ficam separados.

| Medida | Referência | Piloto V27 |
| --- | ---: | ---: |
| Todas as fontes na entrega automática | 0/8 | 3/8 |
| Todas até a primeira busca adicional | 3/8 | 5/8 |
| Todas ao encerrar | 7/8 | 6/8 |
| Transação e quantidade pedidas | 8/8 | 8/8 |
| Veredito correto | 8/8 | 8/8 |
| Decisão comprovada | 7/8 | 6/8 |
| Defeitos comprovados | 3/4 | 2/4 |
| Alarmes falsos entre operações conformes | 0/4 | 0/4 |
| Consultas adicionais | 17 | 9 |
| Consultas incluindo a automática | 25 | 17 |
| Tokens | 139.164 | 109.483 |
| Custo total dos operadores, em US$ | 0,4092 | 0,3308 |
| Custo por decisão comprovada, em US$ | 0,0585 | 0,0551 |
| Tempo médio por missão | 21,3 s | 17,0 s |
| Percentil 95 do tempo | 31,6 s | 23,3 s |

Seis pedidos tiveram prova de ambos os lados, um só na referência e um
em nenhum dos dois. Os dois corretores das chaves divergiram na
necessidade de uma definição em um pedido e um terceiro arbitrou.
Os dois leitores das 16 justificativas concordaram em todas. A auditoria
de tamanho vetou a ampliação pelo cenário superior de 321 famílias,
acima do limite de 240.

As buscas adicionais diminuíram nos quatro acervos, 47,1% no total.
O gasto caiu 19,2%. Nos títulos vagos ambos comprovaram três de quatro,
com oito e quatro buscas extras. Nos informativos, a referência comprovou
quatro e o piloto três, com nove e cinco consultas extras. São poucos
pedidos e os assuntos também mudaram. Não atribuir o efeito ao título.

**A repetição falhou no critério de preservar todas as provas.** Na única
perda exclusiva do piloto, o agente encontrou a exceção, aplicou a conta
e identificou o defeito. Faltou a definição de um saldo exigida pelas
duas chaves independentes. A exceção e a definição ocupavam as posições
seis e nove da busca inicial. O agente recuperou apenas a exceção ao
pesquisar novamente. A referência conseguiu as duas em consultas extras.
Não relaxar o gabarito depois de olhar a perda.

## Diagnóstico posterior à coleta

Conferimos as listas por posição e repetimos a busca, sem operadores,
em cinco configurações. Os IDs entregues no controle e no piloto foram
iguais aos das sessões originais. As tabelas mostram conjuntos completos
antes de cortar a lista e nos cinco documentos entregues.

| Texto ou opção | Primeiro lote, lista / cinco | Repetição, lista / cinco |
| --- | ---: | ---: |
| Só frase genérica | 0 / 0 de 10 | 0 / 0 de 8 |
| Só título | 4 / 4 de 10 | 3 / 2 de 8 |
| Só pedido da missão | 7 / 3 de 10 | 8 / 3 de 8 |
| Frase, título e pedido | 8 / 3 de 10 | 8 / 3 de 8 |
| Combinação com terminologia | 8 / 3 de 10 | 8 / 4 de 8 |

Na busca combinada, cinco pedidos de cada lote tinham as provas na lista
mas perderam alguma ao selecionar cinco. Em outros dois do primeiro lote,
faltava pelo menos uma fonte já na lista de candidatos. Em todas as
entregas com fontes incompletas ao encerrar a comparação, a ausência
era de uma definição de saldo. Esses casos não representam a variedade
de decisões do AXIOM.

A mesa sugeriu conferir o potencial de uma indicação dos itens de seis
a dez. Mesmo contando esses documentos como disponíveis por inteiro,
a cobertura inicial da busca combinada seria de 7/10 e 5/8. Um pedido
do primeiro lote e três do segundo exigiriam algo além da décima
posição. Os textos brutos de dez resultados somaram no máximo 1.968
caracteres, sem custos de estrutura ou de leitura. A massa não tinha
títulos de fonte separados. O teste estima alcance por posição, sem
demonstrar que um índice por título ajudaria ou que dez documentos
seriam lidos.

## Próximo passo

Preservar o comportamento normal. Em novas tarefas de desenvolvimento,
medir se uma remissão explícita para uma definição recupera a fonte sem
expulsar uma exceção, comparando a mesma lista e o mesmo limite de
texto. Separar veredito, justificativa e citação. Incluir casos em que
a definição muda o cálculo e controles em que o dado já aparece no
estado. Fixar as provas mínimas aceitáveis antes da coleta e mantê-las
fora do alcance dos operadores. Repetir tentativas com contexto limpo
para estimar a variação observada na calibração. Não ensinar termos do
lote ao agente ou ao motor.

## Rastreabilidade

O comando `knowledge:benchmark -- --seal` conferiu as 48 entregas em
três blocos sem falhas técnicas. Resumos dos recibos em ordem de coleta.

- Controle repetido `32dbfae7ec1c5928eead65df3642a589cbc75d095bbe819a73113bbbdc643c14`
- Comparação `6213cf91c0cbc8427178ef3ed32d0fbe9a2c73068d4dc0cbbb450ca56620e916`
- Repetição `05879a76b35479158611ae43e08dbe05c22d6bf2e60aa2c5742c2af020b876f7`

O CLI informou US$ 2,3766 e 797.253 tokens para os operadores e
US$ 2,0657 e 880.446 tokens para o desenvolvimento e as consultas ao
Opus 5.6 medium, incluindo cache. Sem medição financeira de Astra
ou infraestrutura. O piloto foi medido antes da ordenação de dois
imports, sem mudança de execução. A revisão técnica independente
identificou e conferiu as correções de orçamento, troca de missão,
consulta truncada e teste de revogação antes da comparação.

Os recibos atestam estrutura e integridade local. Sem separação
administrativa, não autorizam confirmação independente. Nenhuma taxa
de uso em produtos reais foi medida. A repetição usa novas tarefas nos
mesmos quatro acervos. O percentil 95 em amostras tão pequenas é o
máximo observado.
