# Referência · Trajetórias anteriores na descoberta funcional

O [EXP-0030](../experiments/EXP-0030.md) tomou `ed7968e5bb56c23c38b8138887e3980d8e194d4d` como revisão de referência do projeto. A grade mediu um protótipo externo de laboratório em Windows, com Codex CLI 0.169.0, GPT-6.2 Sol e esforço `high` solicitados. O código e as skills do produto ficaram fora da intervenção. [Resultados e lacres](../results/trajetorias-anteriores.md).

## Condições de acesso e entrega

| Braço | Pedido e apresentação de trajetórias |
| --- | --- |
| A | Pedido profissional comum com regras vigentes, estado inicial, índice das sequências de ações anteriores, frequências e referências aos episódios. |
| B | Mesmo pedido de A com dica curta de comparar preparos para uma mesma finalidade, variar as sequências e investigar a versão vigente, incluindo caminhos novos. |
| C | Mesmo pedido de B mais anexo automático com até três episódios anteriores na entrada e após cada transação concluída com sucesso e cota restante. |

A interface pública do simulador ofereceu `consultar`, `transacionar` e `relatar`. Todos os braços tinham a mesma descrição e acesso de leitura ao histórico completo por script JavaScript isolado, com operações, parâmetros e respostas da versão anterior. Toda ação executada custava uma operação, incluindo recusas de negócio e cada ação de um lote. Os investigadores trabalharam sem fonte, shell, navegador ou delegação.

O seletor de C foi congelado antes do piloto. Ele considera nomes e chaves de parâmetros de operações, transições aceitas na sessão e episódios já expostos. Escolhe trajetórias que acrescentam cobertura estrutural. No início favorece caminhos pouco visitados. Depois pode sugerir uma sequência com o mesmo final, um preparo alternativo e um caminho pouco visitado. A ordenação considera ganho marginal, frequência e identificador. Cada anexo tem até 1.500 unidades UTF-16. O formato compacto pode omitir parâmetros, indicar consulta por identificador e reduzir a lista. A saída principal da ferramenta, inclusive a saída de scripts, segue integral. O contrato vigente governa os resultados esperados.

## Preparação e custódia

1. Produzir os históricos antes da autoria da nova versão. Cada um dos cinco sistemas tem 60 episódios saudáveis de 2 a 6 ações aceitas a partir do estado inicial. O inventário anterior à versão investigada totalizou 300 episódios e 872 passos. A verificação incluiu 64.648 entradas malformadas. Seu SHA-256 é `4bbf882d45b9f5c6b074f28578d075ab3d285b858cd258ebd4c50575fbe111fd`.
2. Preservar a interface e o estado inicial na nova versão, alterar intencionalmente uma regra vigente e adicionar pelo menos uma operação. Fixar seis causas por sistema, ao menos uma que exige a nova operação, e marcar uma crítica. Cinco históricos em formato estrito e 25 hashes de autoria foram conferidos. A revisão prévia cobriu 3.600 sequências, 44.055 passos e 3.107 intervenções. Registrou 47 passos com causas simultâneas e zero acionamento indevido no controle saudável após correções. Um controle do piloto e dois sistemas reservados voltaram à autoria antes do campo. A checagem tem cobertura limitada às sequências revisadas.
3. Fixar oito blocos contrabalançados de três processos, com duas repetições por sistema. Preservar as tentativas interrompidas com seu custo e zero crédito. O encerramento normal na última operação é válido. O pré-voo em simulação local confirmou a trava de chamada fora do conjunto de três ferramentas. A configuração e o pré-voo deixam sem medição o catálogo anunciado em cada sessão de campo. O protocolo admite funções intrínsecas na configuração simulada, sem recursos de outros servidores. Chamadas fora do escopo interrompem a coleta.
4. Julgar às cegas com reexecução e intervenção por causa. Comparar cada relato com a regra vigente e evidências da sequência. Lacrar a grade, os pacotes e as decisões, recompor os créditos e só então agregar por braço. Após o julgamento, reexecutar também os 60 episódios de cada sistema desde o estado inicial da nova versão. Os gabaritos, históricos e artefatos de laboratório ficam em custódia externa.

## Piloto

O plano inicial usava Sonnet 5.5 com esforço `high` solicitado. A cota de Claude terminou durante a preparação. A contingência anterior ao piloto fixou Codex nos três braços, manteve os limites físicos e trocou o custo de tabela por tokens por confirmação. O cronômetro de cinco horas do estudo tinha referência local às 14h18.

Duas tentativas descartáveis de A ficaram sem ferramenta ou entrega. Duas sondas de conectividade isolaram o problema de roteamento. A correção habilitou o host de código com o modo de código desligado, execução somente leitura e permissão efêmera para as três ferramentas. Após a correção, o piloto limpo confirmou 4, 4 e 3 causas de seis em A, B e C, com quatro distintas na união dos braços. Cada sessão confirmou uma crítica, executou 24 operações e entregou com zero falso positivo. C apresentou 13 episódios em cinco anexos. O seletor e os pedidos permaneceram congelados após o piloto. A revisão de fechamento acrescentou conferências dos lacres e créditos e ajustes de instrumentação para despacho, fechamento e igualdade no teto de tokens.
