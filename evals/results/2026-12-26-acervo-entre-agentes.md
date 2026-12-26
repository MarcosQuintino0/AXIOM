# Acervo V41 · Trabalho entre áreas e leitura de uma segunda fonte

## Decisão e recorte

Manter a leitura usual. Oferecer a consulta por assunto como índice de trabalho e as pistas entre documentos como experiência opcional. O ganho de recuperação em duas fontes passou para o lote de transferência. A decisão com agentes empatou com uma ficha simples. A experiência da API ajudou na escolha do que testar com o recurso existente na V40.1.

Protocolos registrados antes da implementação de [consulta](../experiments/2026-12-26-acervo-entre-agentes.md) e [pistas](../experiments/2026-12-26-acervo-pistas.md). Referência e2d4bc22. Node 24.11.1 em Windows. Dados artificiais em laboratório local, desenvolvimento sem reserva confirmatória. O AI Memory local em 6e63c512 serviu de referência conceitual para leitura seletiva. O mapa e a base revisada continuam donos dos fatos. Não há captura automática de conversas.

## O que chega ao agente

Um autor independente preparou 36 tarefas em seis domínios com 16 critérios por catálogo. Cada metade tem 15 pedidos respondíveis, 36 critérios necessários e três lacunas. Os pedidos não contêm identificadores. A primeira busca recuperou tudo em 12 de 15 no piloto e perdeu dois acertos da comparação literal. A segunda conserva a ordem das linhas relevantes e permite completar as vagas com sugestões rotuladas. Congelamos o método antes da transferência.

| Até dez linhas | Piloto | Transferência | Critérios necessários | Linhas adicionais | Lacunas vazias |
| --- | ---: | ---: | ---: | ---: | ---: |
| Palavras nos campos do mapa | 14/15 | 15/15 | 71/72 | 114 | 5/6 |
| Consulta com expansão | 15/15 | 15/15 | 72/72 | 125 | 6/6 |

Com cinco linhas, respectivamente 12 e 14 no piloto, 15 para ambos na transferência. Nenhuma troca de camada, cobertura ou resultado no material entregue. A forma resumida exclui o enunciado e exige conferência da fonte. A consulta resolve o inventário do mapa e pode levar mais tempo. Em uma passagem, a mediana por lote ficou perto de 10 ms contra 5 ms para produzir o relatório. Ordem fixa e computador compartilhado impedem alegar ganho de tempo.

## Decisão dos operadores

Três entradas separadas por tarefa, seis ordens alternadas. Exigimos a lista exata de critérios, a camada, a cobertura e o estado da execução, sem omissão ou inclusão indevida. Na ficha simples o enunciado é uma coluna. A consulta usou a tabela compacta com expansão. Os agentes receberam o material já selecionado pelo executor. Não escolheram comandos ou escreveram o pedido.

| Material | Exatas | Tokens com cache | US$ da CLI | Soma das durações da CLI | Soma com inicialização |
| --- | ---: | ---: | ---: | ---: | ---: |
| Relatório integral | 36/36 | 452.031 | 3,471 | 46,0 s | 147,6 s |
| Ficha textual simples | 36/36 | 176.157 | 1,264 | 57,8 s | 160,2 s |
| Consulta por assunto | 36/36 | 174.641 | 1,264 | 61,1 s | 162,5 s |

A economia foi de 61,4% dos tokens frente ao relatório e de 0,9% frente à ficha. A tabela compacta levou mais tempo. Nas 18 decisões iniciais separadas, todos escolheram consultar entre três opções oferecidas. Isso não estima adoção espontânea das skills. O limite de dificuldade desse lote impede medir melhora de decisão. As correções de autorização, origem manual e ordenação posteriores conservaram as linhas e os resultados nas 36 entradas. A legenda passou a explicitar a regra nula. Não houve nova rodada de operadores sobre a legenda.

## Da automação de API à tela

Ensaio separado com quatro domínios, 12 tarefas pareadas, 48 requisições HTTP locais e 48 contextos Chromium isolados. A experiência de API foi registrada e recuperada por funções do Acervo já disponíveis na referência. Um operador escolheu uma ação e outro turno recebeu apenas a observação correspondente do navegador pré-executado. O executor preservou 88 arquivos antes de corrigir. A tarefa exige acertar a ação, o veredito, a citação e apresentar justificativa.

| Medida | Documentos | Documentos com experiência da API |
| --- | ---: | ---: |
| Tarefas completas | 8/12 | 12/12 |
| Defeitos identificados | 4/5 | 5/5 |
| Funcionamento correto confirmado | 2/4 | 4/4 |
| Lacunas reconhecidas no alvo | 2/3 | 3/3 |
| Falsos alarmes ou falsas aprovações | 0 | 0 |
| Tokens com cache | 102.216 | 106.262 |
| US$ da CLI | 0,749 | 0,770 |

Quatro ganhos sem perdas. Os dois grupos julgaram corretamente as observações que receberam. A mudança foi escolher melhor a ação. Com documentos apenas, quatro abstenções decorreram de ações fora do alvo. O estudo mede o valor da informação oferecida. Não separa sua redação do meio de entrega nem mede navegação autônoma. É uma adaptação do braço de experiência para uma tarefa diferente, sem comparação direta com as três entradas do mapa.

## Evidência espalhada

Contar apenas pedidos respondíveis em que todos os trechos necessários chegaram. Comparar posições disponíveis sob 6.000 caracteres, incluindo a lista de pistas, sem o envelope externo. As continuações ficam no resultado original. Os lotes e perfis vêm da [repetição V40.1](2026-12-26-acervo-regressao.md). A V21 ficou reservada para transferência desta hipótese, mas já era conhecida como lote histórico.

| Lote | Cinco | Dez | Quinze | Quinze com pistas nas vagas livres | Dois documentos antes e depois, com quinze |
| --- | ---: | ---: | ---: | ---: | ---: |
| V10 | 57/90 | 58/90 | 58/90 | 62/90 | 8 → 12 de 15 |
| V18 | 73/200 | 114/200 | 118/200 | 133/200 | 3 → 18 de 40 |
| V21 | 115/150 | 117/150 | 117/150 | 128/150 | 12 → 23 de 30 |

As três tentativas usaram termos compartilhados entre fontes. Na V18, limitar a cinco e completar até dez trouxe 90 acertos, mas perdeu 40 frente à busca comum de dez. Limitar a dez e completar até quinze chegou a 130 com quatro perdas frente à busca de quinze. Descartamos ambas. A terceira preserva as quinze posições primárias e utiliza só a sobra. Duas execuções nos lotes de desenvolvimento deram os mesmos totais. No total, 23 para 53 de 85 pedidos distribuídos e 293 para 323 de 440 perguntas respondíveis. Zero perda anterior e nenhuma pista nas 80 lacunas. Das 72 pistas, 42 ficaram fora das referências esperadas, sendo 7 de 11 na V10, 33 de 48 na V18 e 2 de 13 na V21. Não sabemos quantas seriam úteis. Falta medir sua influência nas decisões humanas e de agentes.

## Validade e regressões

- V40.1 e V41 completaram 45/45 etapas em três domínios sintéticos, três situações e cinco datas simuladas, com 360 consultas por versão. Início, dias 7, 14, 30 e 60 deram 9/9 em cada data. Verificamos continuidade, alterações, bloqueio de revisões antigas, escopo e revogações. O primeiro ensaio do avaliador de troca errou a interpretação de uma interrupção. A segunda versão do protocolo foi aplicada a ambas as revisões. Os dados adaptam um exemplo público. Não houve dois meses de operação.
- Repetição histórica com adaptador da V40.1 e saídas congeladas da V40. Os 26 controles passaram. Mesmos acertos do perfil V10 nos 11 casos iniciais, 57/90, 77/96, 73/200 e 115/150 nos lotes seguintes. As 344 entregas da V27 à V30 mantiveram as listas ordenadas. Os 14 testes do conjunto cruzado de autoridade e comparação de respostas passaram com quatro saídas idênticas às da V40. O catálogo da V37 à V40 conservou 32/72 e 39/72 antes do enriquecimento e 36/72 e 46/72 depois, com cinco e dez posições. Repetição de entregas não equivale a reexecutar agentes anteriores.
- A preparação recusa diretórios de avaliação conhecidos, inclusive por raiz ou caminho interno. Foram removidas ligações operacionais para resultados de avaliação. Uma sessão usada só por critério sem referência deixou de ser aberta. Dois testes falharam em f6bd5b72 e passaram após correção. Um terceiro reproduziu em 439d9ec0 uma linha associada que tirava seu próprio fundamento da resposta. A ordem foi corrigida em 4aaebd90. O filtro de diretórios não detecta gabaritos disfarçados.

## Custo, isolamento e repetição

174 sessões de Opus 5.6 medium, CLI sem ferramentas, MCP, histórico persistido ou registro de produto, em diretórios temporários novos. Foram 108 decisões de mapa, 18 escolhas e 48 turnos de tela, 1.078.357 tokens com cache e US$ 7,98 na CLI. Desenvolvimento e mesa de Opus em sete chamadas separadas, 2.521.284 tokens com cache e US$ 6,88. Estimativas reportadas pela CLI, excluindo outros agentes, infraestrutura e manutenção. A primeira leitura do lacre do mapa procurou uma extensão extra. Corrigido apenas o caminho, conferido o resumo e pontuadas as mesmas respostas.

Uma máquina administra o laboratório. Gabaritos, tarefas, registros e arquivos de correção ficam fora do repositório e do material enviado ao operador. As chaves de integridade do lote de mapa e do corpus temporal começam em `66c614479b0a` e `b5d7f9f5e58d`. Os testes públicos de contrato ficam em `tests/unit/product-map-work.test.ts`, `acervo-limits.test.ts` e `acervo-trails*.test.ts`. Para outra comparação, separar autores, trocar domínios e nomes, congelar entradas e ordem, usar sessões novas nos braços, lacrar saídas antes de corrigir e divulgar também as perdas. A prova que falta compara a mesma experiência entregue por ficha e por Acervo em tarefas novas com navegador operado pelo agente e decisão de consultar livre.
