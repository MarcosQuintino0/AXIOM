# Knowledge Core da V19 à V26

Estudo de desenvolvimento de 24/12/2026. [EXP-0070](../experiments/EXP-0070.md)
e [referência V18](evolucao-conhecimento-3.md). Mantivemos a busca operacional.
O que fica disponível é a [medição por etapa](../../docs/engenharia/medicao-conhecimento.md).
O guia e as alternativas de busca permanecem fora da distribuição.

## Decisão por etapa

| Etapa | Comparação | Decisão |
| --- | --- | --- |
| V19 | No histórico, 123/200 com prova na lista e 73/200 no pacote da V10 | Separar os dois indicadores |
| V19 · guia | 16/16 com e sem guia, aumentando de 46.940 para 57.269 tokens com busca | Encerrar a triagem sem instalar |
| V20 | Conferir consulta, origem, relações e saldo de uma ou duas entregas | Manter o recibo de engenharia |
| V21 | Expressão da fonte levou de 115/150 para 119/150 provas nos lotes novos | Ganho pequeno, abaixo do corte de viabilidade |
| V22 | Com lista fixa, remover repetições trouxe zero ganho nos três lotes | Manter a ordem anterior |
| V23 | Uma de 20 perguntas de vocabulário sem prova na lista nos dois primeiros lotes | Sem 20 paráfrases isoladas, não abrir vetores |
| V24 | 43/50 no terceiro lote, apenas 6/10 em duas fontes | Interromper antes de novas sessões de decisão |
| V25 | Auditoria das duas rotas automáticas e testes do observador | Sem nova coleta ou histórico persistente |
| V26 | Filtro de progressão reprovado, inclusive por medições ausentes | Confirmação cega preservada, sem promoção |

## Guia de consulta

Quatro pares de calibração A/A deram as mesmas respostas dentro de cada
par. Isso verifica repetibilidade local, sem demonstrar correção. No ensaio
separado de ativação, o projeto restrito não anunciou o guia. Com o diretório
temporário de plugin, houve invocação em dois de dois pedidos positivos,
um deles incentivado, e zero de dois controles. Os positivos pararam no
limite intencional de um turno. Isso prova a chamada, não a aplicação.

No comparativo de efeito, a instrução foi fornecida explicitamente.
O guia ensina a identificar uma lacuna, buscar a partir da observação,
conferir a fonte e indicar insuficiência. Foi congelado antes da autoria.
Sonnet 5.6 com esforço médio escolheu o que consultar e depois decidiu.
Cada sessão usou dois processos isolados de um turno. Sem terceira
oportunidade para reformular. Os quatro perfis foram lançados em ordem
balanceada por família, com possível reutilização de cache.

| Perfil | Decisões com prova | Tokens | Tokens por prova | US$ da CLI |
| --- | --- | ---: | ---: | ---: |
| A · manual | 16/16 | 41.785 | 2.612 | 0,196046 |
| B · manual e guia | 16/16 | 52.599 | 3.287 | 0,241960 |
| C · manual e V10 opcional | 16/16 | 46.940 | 2.934 | 0,224322 |
| D · manual, V10 opcional e guia | 16/16 | 57.269 | 3.579 | 0,265218 |

Todos os 64 operadores solicitaram o manual inteiro. Os 32 com busca
opcional também a pediram. Zero interrupções ou alarmes incorretos.
A correção automática e a revisão cega concordaram nas decisões e
citações decisivas. Duas dúvidas passaram por arbitragem independente.
Uma data estava no enunciado. Em D, um número auxiliar estava errado.
Exigir precisão de cada detalhe reduziria D a 15/16. O resultado principal
usa o critério original. O controle já acertou tudo com manuais curtos.
O consumo aumentou 22,0% de C para D e o custo estimado 18,2%.
De A para B os aumentos foram 25,9% e 23,4%. A ausência de economia
encerrou a tentativa. Não sabemos o efeito em manuais longos.

O maior consumo por sessão foi 3.686 tokens, US$ 0,017486 e 13,983 s.
A reserva anterior à chamada foi estimada e conferida depois, sem garantia
de teto rígido. As 64 sessões somaram 198.593 tokens e US$ 0,927546.
Calibração e ativação somaram 43.666 tokens e US$ 0,157597.
Sete execuções de desenvolvimento na CLI Opus 5.6 com esforço médio
reportaram 1.713.078 tokens e US$ 6,014571, incluindo leitura de cache
uma vez. Custos de coordenação e revisão Astra 6.3 não disponíveis.

## Busca antes e depois

Um acerto exige todas as linhas necessárias no pacote compacto conferido
por identidade da fonte. O denominador exclui dez lacunas por lote.
No primeiro lote, referência explícita ficou em 39/50, sem novas entradas.
A expressão distintiva e a combinação deram 40/50. A expressão venceu
o empate pela simplicidade. No segundo, tanto remover cópias quanto agrupar
complementos mantiveram 35/50 sem a expressão e 36/50 com ela. A margem
de seleção era só uma pergunta em cem. Congelamos a expressão sozinha
como candidata e a remoção simples como controle de interação antes do
terceiro lote. Nenhum ajuste com esse lote.

| Lote | V10 | Expressão | Remoção | Expressão e remoção | Duas fontes V10 → expressão |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 39 | 40 | 39 | 40 | 3 → 4 |
| 2 | 35 | 36 | 35 | 36 | 4 → 5 |
| 3 | 41 | 43 | 41 | 43 | 4 → 6 |
| Total | 115 | 119 | 115 | 119 | 11 → 15 |

Os quatro ganhos ocorreram em perguntas que exigiam duas fontes.
Foram dois por autor, de 53 a 55 e de 62 a 64 em 75 perguntas cada,
sem perda observada. A expressão acrescentou nove candidatas ao todo.
Exceções ficaram em 24/30, vocabulário em 29/30, definições em 21/30
e a classe mista em 30/30. Na terceira rodada foram 8, 10, 9 e 10 em
dez por classe. As quatro variantes reproduziram as mesmas contagens
e dimensões dos pacotes em nova execução, descontado o tempo.

A lista classificada cobria 117/150 na V10 e 121/150 com a expressão.
Para estimar a viabilidade, depois de gravar a seleção em memória, um
verificador separado tentou empacotar só as linhas necessárias que já
estavam na lista. Essa simulação usa o gabarito apenas para diagnóstico.
É um limite inferior da viabilidade, sem explorar todos os agrupamentos.
Em duas fontes, 12/30 passaram para 16/30 nessa medida. O ganho de
13,3 pontos superou os dez exigidos na entrega mas ficou aquém dos
15 na viabilidade. Entre as 31 falhas de entrega da candidata, em 29
a lista classificada já estava incompleta. Ampliar de cinco para seis
vagas recuperou uma pergunta. Dobrar apenas os caracteres não recuperou
nenhuma. Esses dois controles ficam fora da pontuação oficial.

Os trechos adicionais são originais independentes, com palavras literais
da consulta complementar. A prova do vínculo com a primeira pergunta
é limitada. O ensaio combina as listas antes de ocupar vagas. Não simula
duas respostas já pagas pelo agente. O verificador de série cobre essa
situação em testes separados. Não foi feita comparação isolada com o
protótipo V16. A medição de busca não pontua decisões funcionais.

## Por que o histórico parece diferente

Reaplicamos o medidor aos 240 casos conhecidos do EXP-0069, agora de
desenvolvimento. Em 200 respondíveis, 71 tinham a prova tanto na lista
quanto no pacote, 52 só na lista, duas só no pacote graças aos complementos
e 75 em nenhum deles. Em 96 das 127 falhas o pacote usava as cinco vagas.
As 40 lacunas continuaram separadas. Não misturar com os novos lotes.

| Perfil histórico | Lista sem apoios | Entrega | Ganhos / perdas contra V10 |
| --- | ---: | ---: | ---: |
| V10 | 123 | 73 | 0 / 0 |
| Expressão | 134 | 77 | 4 / 0 |
| Remoção | 123 | 73 | 0 / 0 |
| Agrupamento | 123 | 97 | 25 / 1 |
| Expressão e agrupamento | 134 | 101 | 29 / 1 |

A combinação passou de 34 a 41 em 85 perguntas de até 35 linhas e
de 39 a 60 nas outras 115. O agrupamento deslocou uma exceção necessária.
Esta comparação histórica é exploratória e posterior ao congelamento.
Não substitui a candidata escolhida. Os novos casos tinham de 19 a 35
linhas. O benefício histórico pode depender do tamanho e da composição.
Não atribuir a diferença entre conjuntos a uma evolução do motor.

## Escala e entrega

Laboratório local com distratores sintéticos e ordem alternada.
Trinta amostras por célula. P95 em milissegundos. Visão nova recria
os itens em memória no mesmo processo, sem reiniciar o sistema.
A preparação é separada da consulta. Sem índice persistente adicional.

| Itens | Preparar V10 | Nova V10 | Nova expressão | Reuso V10 | Reuso expressão | Serializar compacta com reuso e expressão |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0,054 | 0,296 | 1,267 | 0,203 | 0,255 | 0,015 |
| 10 | 0,188 | 1,425 | 1,606 | 0,667 | 1,539 | 0,025 |
| 100 | 1,098 | 3,700 | 8,893 | 3,445 | 6,713 | 0,046 |
| 1.000 | 5,353 | 26,234 | 53,031 | 24,996 | 47,996 | 0,034 |
| 10.000 | 37,674 | 251,449 | 939,796 | 280,787 | 433,770 | 0,034 |

As 600 respostas compactas reconstruíram o contexto original. Pico do
processo conjunto de cerca de 389 MiB. Não há estimativa isolada de
memória por perfil. Sem leitura de disco, rede ou agente nessa medida.
Pode haver interferência de validações locais simultâneas. Nos lotes
novos o P95 da consulta com serialização foi 2,27 ms e 4,05 ms,
e o pacote compacto médio passou de 1.774 para 1.797 bytes.

## Limites e próxima decisão

O observador voluntário mede entrega nas rotas de preparação e retomada.
Indica tentativas, erros, vazios, conflitos, lacunas e alertas.
A leitura e a consulta manual ficam fora do alcance desse observador.
Ele não fornece uma taxa de uso dos agentes em produção. Não criamos
histórico permanente. Na terceira rodada houve algum conteúdo nas dez
lacunas. Um pacote preenchido não demonstra suficiência. Faltam medidas
validadas de sinalização de insuficiência e recusas indevidas.

Na revisão independente, os agentes Astra 6.3 destacaram o teto de
acertos do guia, a possibilidade de trocar uma exceção por outro trecho
e o risco de confundir a entrega com leitura. Reforçamos a conferência
da consulta e de pontes ambíguas de termos, registramos a análise
conservadora do guia e mantivemos os controles. O filtro em laboratório
reprovou a progressão pela viabilidade, pelo mínimo da classe e pelas
duas medidas ausentes. Não houve campanha confirmatória de agentes.
A próxima investigação útil é localizar a segunda fonte e sinalizar
qual parte da prova ainda falta, com documentos mais extensos e inéditos.
