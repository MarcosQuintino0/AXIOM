# Validação V3 de 12 de dezembro de 2026

A investigação encontrou 5 de 10 defeitos distintos da amostra. O desempenho nas correções históricas ainda exige revisão humana. A suíte de engenharia passou por completo.

## O que foi exercitado

| Capacidade | Validação e limites |
| --- | --- |
| Grafo, previsão e diagnóstico | Testes com Git local, documentos, histórico e vínculos entre repositórios. A previsão ordena riscos por heurística e o diagnóstico sugere causas para investigar. Não medimos acurácia preditiva em produção. |
| Coordenação e exploração | Propostas concorrentes com modelos simulados, cotas, falhas, duplicatas e retomada. A investigação cega usou agentes reais em sessões independentes. O cliente fornece o adaptador de modelos. |
| Propriedades, tempo, rede e sessões | Testes locais exercitaram relações entre entradas, redução de falhas, tempo controlado, falhas de rede e múltiplas sessões. Cada campanha depende das regras fornecidas. |
| Comparação e interface | Chromium local, comparação de versões, dados, estrutura acessível, pixels, foco, contraste e dimensões. O ambiente não cobre todos os navegadores e dispositivos. |
| Ciclo de qualidade | Exemplo executável em Git com divergência, revisão, reteste, regressão e painel. A central e os painéis foram conferidos a 375 e 1280 px. |
| Aprendizado e custos | Rascunho registrado com base em uma missão encerrada. Critérios de avaliação exercitados com dados controlados. Nenhuma estratégia foi promovida automaticamente. Sem tarifa, o custo monetário permanece desconhecido. |

A suíte final passou em 63 de 63 testes do produto e 8 de 8 do laboratório. Use `npm test` na raiz de cada repositório. Para rodar o exemplo integrado no checkout atual, use `npm run example` na raiz do produto.

## Campanha cega

Os investigadores GPT-6.2 Sol com esforço alto receberam sessões novas e um cliente local restrito. O operador reservou o catálogo, lacrou os relatórios e repetiu os planos nas duas versões. A separação foi por protocolo e interface. Não há isolamento por máquina virtual individual. Um segundo avaliador revisou dez relatos, confirmando nove e refutando um. A coordenação avaliou os demais.

O catálogo contém 70 casos históricos de bibliotecas em aplicações locais, 60 de cálculo, 20 de concorrência, 20 visuais e 30 controles sintéticos elegíveis. Existe reutilização de mecanismos nos simuladores. A verificação da montagem do catálogo e a investigação cega são medições separadas.

| Grupo | Alvos identificados por tentativa | Famílias encontradas | Referências |
| --- | --- | --- | --- |
| Histórico | 3 de 8 | 2 de 7 | 3 |
| Sintético | 3 de 3 | 3 de 3 | 1 |
| Total | 6 de 11 | 5 de 10 | 4 |

Uma família histórica foi repetida para comparar os guias. Os quatro controles representam versões sem a falha escolhida e podem ter outras divergências. Um controle gerou um falso positivo.

Entre 43 relatos, houve 6 correspondências com o alvo, 32 confirmações adicionais segundo os contratos locais, 1 falso positivo e 4 resultados inconclusivos. Há repetições entre missões. Os adicionais incluem integrações e casos extremos. A precisão entre os 39 decididos foi 97,4%. A fração de confirmados entre todos foi 88,4%. A quantidade de falhas adicionais existentes é desconhecida. Por isso não combinamos essa precisão com a taxa de detecção dos alvos em uma pontuação F1.

## Eficiência e ajustes

As missões envolveram 187 experimentos, 23 repetições explícitas e 10 erros técnicos. A janela entre o início e o fim das investigações foi de 23 min 11 s, com 64 min 29 s somados. Os investigadores usaram 10.115.956 tokens, incluindo 9.361.408 em cache, 602.090 de entrada nova e 152.458 de saída. Desenvolvimento, coordenação e revisão ficam fora dessa soma.

Nos dois pares comparáveis, o guia compacto usou 1.422.081 tokens contra 1.532.782 do completo. Excluindo cache, os valores foram 126.337 e 107.118. A amostra não demonstra economia de custo. As missões seguintes receberam orientações de amostragem, independência de regras e consulta sob demanda. Mudaram também os alvos, impedindo atribuir ganhos à alteração do guia.

A checagem posterior encontrou 178 das 1.158 asserções planejadas sem resultado no experimento de origem, em 55 experimentos. A contagem inclui repetições e não representa 178 requisitos distintos. A saída passou a indicar os passos pendentes e o fechamento passou a desconsiderar observações planejadas para depois da interrupção. A mudança foi verificada na suíte e aplicada retrospectivamente aos registros. A melhoria na detecção ainda precisa de nova avaliação pareada com alvos reservados.

A documentação do adaptador de laboratório foi ajustada após a identificação de operações ambíguas. Os resultados anteriores foram preservados. O gabarito e os relatórios detalhados ficam fora do produto.

O registro desta rodada identifica o comando de orientação utilizado e a revisão da skill principal. As revisões dos guias auxiliares e o hash da resposta entregue são registrados somente nas novas sessões. A avaliação anterior permanece sem esses campos de integridade.
