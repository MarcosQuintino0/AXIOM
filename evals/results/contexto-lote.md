# Consulta de regras, diagnóstico e custo acumulado

**Decisão.** Oferecer a [busca em lote](../../docs/investigation-intelligence.md) como opção para quem conhece várias chaves e usaria consultas individuais. Manter a busca exploratória e o uso das demais ferramentas sob demanda. A meta geral de 80% continua aberta.

[Controles e desenho](../baselines/contexto-lote.md) · [EXP-0037](../experiments/EXP-0037.md) · [EXP-0038](../experiments/EXP-0038.md) · [EXP-0039](../experiments/EXP-0039.md)

## Quanto custa localizar as referências?

Seis produtos, dez termos por missão, três repetições em ordem rotativa. As ocorrências, processos e bytes abaixo contam a primeira passagem pelos seis produtos. Medianas por missão em milissegundos. A primeira usa uma nova pasta de sessão, as repetições reaproveitam a pasta. O cache do sistema operacional não foi limpo.

| Método | Linhas localizadas | Processos | Bytes | Primeira | Repetições | Mediana geral |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Leitura direta pelo avaliador | 108/108 | 0 | 26.595 | 3,2 | 3,1 | 3,1 |
| Filtro simples | 108/108 | 6 | 5.963 | 72,8 | 72,5 | 72,6 |
| Anterior individual | 102/108 | 60 | 300.849 | 2.949,0 | 2.904,2 | 2.924,2 |
| Anterior conjunta | 101/108 | 6 | 32.536 | 296,8 | 290,8 | 292,6 |
| Lote | 108/108 | 6 | 7.853 | 267,4 | 264,2 | 265,6 |

O lote reduziu processos em 90%, bytes em 97,4% e a mediana em 90,9% frente às consultas individuais. Contra a conjunta, empatou em processos e poupou 75,9% dos bytes e 9,2% do tempo. O filtro simples também encontrou todas as linhas e foi mais rápido. O lote sinaliza lacunas e integra as permissões e o registro da missão. A comparação com o script pressupõe que o operador já tem um filtro adequado para fontes seguras.

Todas as 18 consultas em lote terminaram completas e sem atribuição indevida. O teste de localização inclui referências antigas. Deixar uma delas de fora não implica perder um defeito. Uma busca classificada por relevância não promete exaustividade.

## O que chegou ao diagnóstico?

Trinta sessões, uma por condição e produto. A primeira consulta de cada condição forneceu o material. Tempos somam a preparação medida e o processo do modelo em cada missão. Execuções simultâneas contam individualmente.

| IA com pedido profissional | Regras citadas corretamente | Desvios | Críticos | Falsos positivos | Tokens | US$ estimados | Segundos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Arquivos completos | 54/54 | 10/10 | 5/5 | 0 | 41.855 | 0,1208 | 41,71 |
| Script simples | 54/54 | 10/10 | 5/5 | 0 | 32.052 | 0,0816 | 41,22 |
| Anterior individual | 54/54 | 10/10 | 5/5 | 0 | 170.532 | 0,6254 | 58,90 |
| Anterior conjunta | 54/54 | 10/10 | 5/5 | 0 | 44.296 | 0,1217 | 43,75 |
| Lote | 54/54 | 10/10 | 5/5 | 0 | 32.787 | 0,0743 | 41,39 |

O lote poupou 80,8% dos tokens, 88,1% do preço estimado e 29,7% do tempo frente às consultas individuais. Contra os arquivos completos, as reduções foram 21,7%, 38,5% e 0,8%. Contra o filtro, consumiu 2,3% mais tokens e 0,4% mais tempo. O preço estimado caiu 8,9%, influenciado pelo cache. O lote teve 18.912 tokens lidos de cache e o script teve 16.409. A economia de bytes não permite prever a de tokens da sessão.

O filtro simples e o lote preservaram os mesmos dez desvios. Os caminhos já estavam escolhidos. O resultado não demonstra descoberta adicional. Também não mede o trabalho para achar as chaves ou o risco de perder uma exceção em texto vizinho. A próxima comparação trata essa limitação com leitura completa do manual.

## O que mudou em dez entregas por produto?

Quatro produtos, quarenta entregas ao todo. Cada comparação leu novamente os valores de seis parâmetros em dois processos por entrega. Uma causa conta uma vez por produto e chave. Uma ocorrência corresponde à presença do desvio naquela entrega. As três condições acertaram 240 referências de regra e valor, incluindo situações conformes.

| Procedimento | Causas | Ocorrências | Alarmes falsos | Chamadas de IA | Tokens | US$ estimados | Segundos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| IA a cada entrega | 12/12 | 20/20 | 0 | 40 | 183.147 | 0,2220 | 238,58 |
| Script e reuso | 12/12 | 20/20 | 0 | 8 | 37.513 | 0,0651 | 53,42 |
| Lote e reuso experimental | 12/12 | 20/20 | 0 | 8 | 38.331 | 0,0711 | 55,83 |

| Tempo acumulado nos quatro produtos | Primeira entrega | Até a quinta | Até a décima |
| --- | ---: | ---: | ---: |
| IA a cada entrega | 24,33 s | 125,96 s | 238,58 s |
| Script e reuso | 25,36 s | 32,78 s | 53,42 s |
| Lote e reuso experimental | 27,21 s | 34,63 s | 55,83 s |

A rotina com lote poupou 80% das chamadas, 79,1% dos tokens, 68,0% do preço estimado e 76,6% do tempo frente ao diagnóstico repetido. Com o mesmo reuso disponível, o filtro simples gastou menos. O lote acrescentou 2,2% em tokens, 9,2% em preço e 4,5% em tempo frente ao filtro. As oito extrações de cada método foram aceitas pelo verificador. O ganho acumulado veio de voltar ao modelo somente quando o manual mudou. Essa rotina depende da gramática restrita do simulador e permaneceu fora do produto.

### O risco de uma regra vencida

A simulação adicional manteve a regra inicial mesmo depois da mudança do manual. Em 20 ocorrências reais da simulação, detectou 12, deixou oito passar e gerou dez alarmes sobre valores conformes. Duas das doze detecções apontavam para uma linha antiga. Pelo critério estrito que exige também a citação correta, restaram dez créditos em seis causas e doze relatos sem crédito. Esse contraste reaproveitou as primeiras respostas do filtro e as leituras registradas. Não entrou no orçamento como um quarto participante independente.

## Limites e rastreabilidade

As 86 sessões de campo usaram Sonnet 5.6 com esforço médio solicitado, sem ferramentas, com uma resposta válida por pedido e classificação automática depois do lacre. Tokens incluem entrada, saída, criação e leitura de cache. Preços de tabela reportados pela CLI variam com o cache. Durações incluem espera e podem variar com concorrência. A autoria dos controles, a preparação dos produtos e a programação do filtro ficaram fora do cronômetro. A revisão de código e verificações locais ocorreram na mesma máquina. Não há inferência estatística de pequenas diferenças.

Os produtos foram gerados para estes ensaios. O primeiro desenho usa a mesma estrutura nos seis domínios, o segundo inclui exceções adjacentes e alterações entre versões. O avaliador definiu os geradores e implementou os critérios. As respostas foram separadas das referências usadas na correção. Não houve avaliação humana, exploração aberta, investigação de produto real ou demonstração dos [critérios de excelência](../../docs/criterios-excelencia.md). Para medir trabalho humano, usar o [protocolo separado](../../docs/investigation-intelligence.md).

Uma sessão Opus 5.6 coordenou implementação, testes e crítica com Sonnet. O levantamento local somou 1.187.840 tokens e US$ 2,8547 estimados em Claude, incluindo orquestração, autoria, simulação da skill e campo. Essa conta exclui o trabalho do Codex, a CI e os profissionais. O orçamento de pesquisa não foi esgotado. O empate com o script encerra a hipótese conforme o critério registrado.

O teste de uma lista nula falhou no desenvolvimento e foi corrigido antes do campo. Na revisão posterior, dois testes reproduziram problemas com aspas escapadas, remoção de controles e abertura de caminhos normalizados. A proteção passou a reconhecer aspas escapadas e o lote omite linhas transformadas. A revisão de caminhos foi aplicada a `read`.

Depois dessas correções, uma repetição técnica do EXP-0037 conferiu igualdade byte a byte das 90 saídas. As oito consultas em lote das entregas sucessivas também reproduziram o mesmo material dos pedidos. A mediana da consulta individual passou a 2.895,9 ms e a do lote a 262,8 ms. As medições da IA são as originais. Essa repetição não constitui nova amostra cega.

Identificadores SHA-256 abreviados dos manifestos privados. O material sintético, os roteiros de avaliação, as respostas e os gabaritos permanecem fora do Git.

| Etapa | Manifesto |
| --- | --- |
| Localização e diagnóstico | `503b1eab3afb25bb` |
| Respostas de diagnóstico | `f0e8486452a6e131` |
| Entregas sucessivas | `bb1284df3dcb884c` |
| Respostas e leituras das entregas | `01a0b33b6a0489f8` |
| Repetição após revisão | `5b6faea1a60db4d9` |
