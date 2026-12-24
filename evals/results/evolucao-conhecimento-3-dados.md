# Medições auxiliares do EXP-0069

[Interpretação e decisão](evolucao-conhecimento-3.md) ·
[Protocolo](../experiments/EXP-0069.md)

## Busca no desenvolvimento e na confirmação

Os lotes de desenvolvimento 1, 2 e 3 contêm respectivamente 18, 26 e 34
lacunas além dos casos respondíveis. O lote 4 é a confirmação com 40
lacunas. Ganhos e perdas comparam a prova completa com a primeira linha
do mesmo lote, inclusive quando a V10 aparece ao final. A dupla usa
expressões e variação. As duas últimas colunas são tempos em milissegundos.
Os extras incluem linhas fora da prova mínima, contando as repetições.
Extras, bytes dos pacotes e tempos incluem também perguntas sem resposta.
Uma segunda entrega soma o tamanho dos dois pacotes antes do envelope.

| Lote | Política | Completas | Ganhos/perdas | Extras | Bytes | Mediana | P95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | V10 | 84/122 | 0/0 | 147 | 208406 | 0,411 | 0,891 |
| 1 | Expressões | 88/122 | 4/0 | 149 | 211689 | 1,005 | 1,722 |
| 1 | Modificadores | 84/122 | 0/0 | 147 | 208406 | 0,813 | 1,365 |
| 1 | Variação | 87/122 | 3/0 | 153 | 213141 | 0,907 | 1,697 |
| 1 | Três juntas | 91/122 | 7/0 | 155 | 216424 | 1,297 | 2,169 |
| 2 | Dupla | 117/154 | 0/0 | 208 | 282742 | 1,300 | 2,178 |
| 2 | Dupla + especificidade | 117/154 | 0/0 | 208 | 282742 | 1,443 | 2,353 |
| 2 | Dupla + diversidade | 117/154 | 0/0 | 208 | 282742 | 1,353 | 2,521 |
| 2 | Dupla + vínculo | 117/154 | 0/0 | 208 | 282742 | 1,357 | 2,433 |
| 2 | Dupla + três ordenadores | 117/154 | 0/0 | 208 | 282742 | 1,453 | 2,271 |
| 2 | V10 | 109/154 | 0/8 | 198 | 273292 | 0,443 | 0,849 |
| 3 | Dupla | 143/186 | 0/0 | 265 | 350095 | 1,541 | 3,495 |
| 3 | Dupla + cautela | 143/186 | 0/0 | 265 | 354622 | 1,822 | 4,282 |
| 3 | Dupla + reserva | 143/186 | 0/0 | 265 | 350188 | 1,578 | 3,694 |
| 3 | Dupla + complemento | 153/186 | 10/0 | 393 | 452272 | 1,867 | 4,636 |
| 3 | Dupla + três alterações | 153/186 | 10/0 | 393 | 456892 | 2,203 | 5,323 |
| 3 | V10 | 134/186 | 0/9 | 255 | 340166 | 0,514 | 1,201 |
| 4 | V10 | 73/200 | 0/0 | 731 | 591634 | 2,408 | 4,347 |
| 4 | Finalista | 87/200 | 14/0 | 783 | 636656 | 9,487 | 17,175 |

A consulta complementar ocorreu em 91 de 220 casos sem a reserva de
posição no lote 3 e em 24 de 240 no lote 4. O registro original guarda a prova
conjunta. Uma reprodução de compatibilidade identificou 83 acertos já na
primeira entrega da finalista e quatro adicionais com o complemento.
O consumo de tokens disponível é o da sessão. Não isolamos a parte do pacote.

Na confirmação, as linhas mínimas apareceram em 145 de 200 casos quando
incluímos todas as candidatas consideradas pelo protótipo, sugestões ainda
sem validação e o que de fato foi entregue na segunda consulta. Só 87
chegaram completas ao pacote. As 58 diferenças são pistas para estudo.
Essa união ignora ordem, espaço disponível e exigência de vínculo com
um trecho entregue. Não demonstra que as 58 caberiam ou seriam elegíveis.

## Operadores

Os pilotos 1 e 2 têm 12 missões por política. A confirmação 3 tem 80.
Em todos os braços a fonte original é pesquisável. A só tem o manual,
B recebe o padrão, C a V10, D a candidata automática e E a candidata
sob demanda. A coluna de consultas mostra pedidos do agente e pacotes
devolvidos, excluídas entregas automáticas e consultas internas.
As leituras são pedidos de acesso ao manual. Os tempos são em ms.
A coluna em dólares agrega estimativas da CLI e a provisão de US$ 0,50
para cada preço ausente, cuja quantidade está na última coluna.
Os tokens por prova incluem o consumo das interrupções.

| Lote | Grupo | Prova | Interrupções | Consultas | Leituras | Tokens/prova | Mediana | P95 | US$ | Sem preço |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | A | 5 | 7 | 0/0 | 64 | 44697 | 10214 | 12466 | 3,634 | 7 |
| 1 | B | 4 | 8 | 0/0 | 37 | 66570 | 8599 | 10547 | 4,100 | 8 |
| 1 | C | 4 | 8 | 0/0 | 44 | 59020 | 9207 | 11735 | 4,097 | 8 |
| 1 | D | 4 | 8 | 0/0 | 39 | 58352 | 9216 | 11637 | 4,068 | 8 |
| 1 | E | 4 | 8 | 12/12 | 43 | 60886 | 9817 | 11466 | 4,101 | 8 |
| 2 | A | 6 | 6 | 0/0 | 65 | 40678 | 10650 | 14362 | 2,684 | 5 |
| 2 | B | 3 | 9 | 1/0 | 41 | 96090 | 8838 | 10851 | 4,585 | 9 |
| 2 | C | 4 | 8 | 2/0 | 39 | 59179 | 8874 | 11975 | 4,099 | 8 |
| 2 | D | 5 | 7 | 1/0 | 38 | 45873 | 8831 | 10248 | 3,601 | 7 |
| 2 | E | 4 | 8 | 11/11 | 44 | 58297 | 9595 | 13260 | 4,094 | 8 |
| 3 | A | 43 | 37 | 0/0 | 411 | 32590 | 10546 | 13979 | 18,551 | 35 |
| 3 | B | 30 | 50 | 4/2 | 256 | 53962 | 8750 | 11956 | 25,259 | 49 |
| 3 | C | 38 | 42 | 5/3 | 279 | 39499 | 9698 | 12986 | 20,854 | 40 |
| 3 | D | 30 | 50 | 1/1 | 290 | 53212 | 9682 | 12437 | 24,176 | 47 |

### Distribuição das provas na confirmação

Manuais curtos têm menos de seis mil caracteres. Intermediários têm de
seis mil até menos de 20 mil. Um caso a mais ficou na faixa curta em
relação aos 20 previstos. Os conjuntos I e II são de autores diferentes.

| Grupo | Curtos | Intermediários | Longos | Defeito | Correto | Lacuna | Conflito | I | II |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 20/21 | 10/19 | 13/40 | 17/32 | 11/24 | 12/16 | 3/8 | 25/40 | 18/40 |
| B | 17/21 | 4/19 | 9/40 | 14/32 | 6/24 | 8/16 | 2/8 | 21/40 | 9/40 |
| C | 21/21 | 7/19 | 10/40 | 14/32 | 11/24 | 9/16 | 4/8 | 24/40 | 14/40 |
| D | 20/21 | 3/19 | 7/40 | 13/32 | 7/24 | 7/16 | 3/8 | 19/40 | 11/40 |

| Grupo | Entrada | Saída | Leitura de cache | Gravação de cache | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 686 | 32400 | 911729 | 456570 | 1401385 |
| B | 574 | 18849 | 1076407 | 523043 | 1618873 |
| C | 610 | 22962 | 1035799 | 441586 | 1500957 |
| D | 612 | 20245 | 1145722 | 429786 | 1596365 |

### Ganhos da candidata D nas mesmas missões

Os limites inferiores são unilaterais, ajustados para três comparações
por medida. A economia compara tokens por decisão com prova. Valores
negativos indicam aumento de consumo. Os limites dependem da independência
dos casos. Os modelos de redação se repetem e podem reduzir a precisão.

| Controle | Ganhos | Perdas | Diferença em pontos | Limite em pontos | Economia | Limite de economia |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 6 | 19 | −16,25 | −28,75 | −63,3% | −134,1% |
| B | 7 | 7 | 0 | −10 | 1,4% | −33,5% |
| C | 4 | 12 | −10 | −20 | −34,7% | −84,9% |

Em 24 das 80 missões, pelo menos um controle obteve prova e D ficou sem
decisão válida. Os grupos terminaram juntos em 21 e todos interromperam
em 26. Não se aplica o cálculo para zero perdas da via de eficiência.
