# Consulta híbrida em laboratório sintético

A busca híbrida recuperou cinco referências adicionais nas oito perguntas de
desenvolvimento. O texto de contexto cresceu de 2.852 para 5.420 caracteres.
Em dois desafios formulados depois, a precisão dos itens devolvidos caiu.
Esses resultados medem recuperação de referências, sem avaliar descoberta de
defeitos ou compreensão pelo agente.

## Método

Rodada local de 14/12/2026, com os [dados e rótulos
versionados](../../tests/unit/hybrid-benchmark.test.ts) e o armazenamento SQLite
do projeto. Os dois modos recebem a mesma visão de 14 registros sintéticos
iniciais, incluindo dois fora da vigência e dois de vocabulário. O produto
fictício é gestao na organização aurora, versão 2. A data de vigência é
14/12/2026. Cada pergunta tem até dois resultados e orçamento de 6.000
caracteres UTF-16, incluindo citações. Uma consulta por método e pergunta
basta para reproduzir o cálculo determinístico. Não houve execução por
agente, chamadas externas ou consulta à reserva cega.

`hybrid-v1` é uma amostra de desenvolvimento desenhada para exercitar
mecanismos conhecidos. `challenge-v1` foi acrescentada após a primeira medição
para observar possíveis falhas. As duas amostras são pequenas e públicas.

| Amostra | Modo | Acertos | Relevantes | Devolvidos | Caracteres de contexto |
| --- | --- | ---: | ---: | ---: | ---: |
| hybrid-v1 | lexical | 6 | 11 | 8 | 2852 |
| hybrid-v1 | hybrid | 11 | 11 | 13 | 5420 |
| challenge-v1 | lexical | 1 | 2 | 1 | 359 |
| challenge-v1 | hybrid | 1 | 2 | 2 | 797 |

Cada par pergunta e referência conta uma vez. A recuperação até a segunda
posição, ou Recall@2, divide acertos pelas referências relevantes. A precisão
dos itens entregues divide acertos pelo número efetivamente devolvido. A
precisão nas duas posições, ou Precision@2, usa duas vagas por pergunta,
mesmo que alguma fique vazia.

| Amostra | Modo | Recall@2 | Precisão dos itens entregues | Precision@2 |
| --- | --- | ---: | ---: | ---: |
| hybrid-v1 | lexical | 54,55% | 75,00% | 37,50% |
| hybrid-v1 | hybrid | 100,00% | 84,62% | 68,75% |
| challenge-v1 | lexical | 50,00% | 100,00% | 25,00% |
| challenge-v1 | hybrid | 50,00% | 50,00% | 25,00% |

## O que mudou por pergunta

Os identificadores abaixo remetem ao conjunto sintético. Um travessão indica
lista vazia.

| Pergunta de hybrid-v1 | Referências esperadas | Busca lexical | Busca híbrida |
| --- | --- | --- | --- |
| desfazer pagamento | refund | installments | refund, installments |
| bloqueio do cupom | coupon, credit | coupon | coupon, credit |
| crédito retido | credit, coupon | credit | credit, coupon |
| repasse do vendedor | commission, memo | commission | commission, memo |
| estoque mínimo | stock | stock, inventory | stock, inventory |
| mudança de faixa | category | — | category |
| parcelamento mensal | installments | installments | installments |
| juros compostos | interest | interest | interest |

Duas equivalências explícitas recuperaram refund e category. A relação entre
cupom e crédito foi útil nas duas direções. A taxa divergente em memo continuou
ao lado de commission para revisão. O vocabulário parcial também trouxe
installments e inventory em perguntas que não precisavam deles.

| Pergunta de challenge-v1 | Referências esperadas | Busca lexical | Busca híbrida |
| --- | --- | --- | --- |
| cancelar recebimento | refund | — | — |
| segunda compra | coupon | coupon | coupon, credit |

A paráfrase ausente do glossário falhou nos dois modos. A relação comprovada
com credit era verdadeira e desnecessária na pergunta sobre a segunda compra.
Esse caso mostra por que aumentar a quantidade de contexto pode piorar a
seleção.

## Controles negativos e reprodução

Nove controles por modo retornaram listas e contextos vazios. Eles verificam
vocabulário de outro produto, outra organização com o mesmo nome de produto,
texto exclusivo de outro escopo, outra versão, glossário sem permissão,
dependência não autorizada, vigência passada, vigência futura e termo ausente.
A leitura cega foi rejeitada. Uma fonte indisponível deixou de sustentar
seu derivado e uma revogação retirou o registro afetado da consulta.

Execute `node --import tsx --test "tests/unit/hybrid-*.test.ts"` na raiz do
checkout com as dependências instaladas. Os testes conferem as tabelas das
duas amostras e exibem as observações do ensaio. Consulte o
[guia de consulta](../../docs/engenharia/consulta-hibrida.md) para interpretar
os diagnósticos.
