# 2026-12-25-paridade-conhecimento · Comparar a consulta operacional com a de laboratório

Estado · Aceita · 2026-12-25

## Contexto

Comparar taxas de acerto pressupõe que as duas rotas apresentem o mesmo problema.
Uma negativa de acesso ou uma consulta diferente pode mudar a prova antes de o
agente começar. A igualdade de dois relatórios finais esconderia essa diferença.

## Decisão

O comando de engenharia `knowledge:benchmark -- --parity` recebe pares
sintéticos pela entrada padrão e compara rota, estado, sequência de tarefas e
consultas, além das respostas completas. Aceitar o modo apenas isoladamente.
O contrato `knowledge-parity/1` devolve contagens, inclusive a quantidade de
pares em que ambos consultaram. Erros de formato não incluem dados de entrada.

Separar o ensaio da missão operacional. O comando não carrega produto nem
consulta banco, gabarito ou sessão. O laboratório externo precisa verificar
se as entradas vieram de execuções independentes, com a mesma versão e
as mesmas permissões. Ver [medição](../../engenharia/medicao-conhecimento.md).

## Consequências

É possível localizar uma divergência sem publicar os casos. O formato é
limitado ao contexto estudado. Uma alteração do contrato de entrega exige
revisar o comparador. Dois pacotes iguais ainda podem estar errados. Nenhuma
contagem atesta isolamento, correção da resposta ou qualidade do agente.
A avaliação confirmatória precisa de uma autoridade de correção separada
do executor, inclusive no controle de infraestrutura.
