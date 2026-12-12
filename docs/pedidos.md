# Avaliação cega em pedidos · 12 de dezembro de 2026

O laboratório local Cedro usa Vue 3, Java 17, Spring Boot e H2. A avaliação combinou missões de exploração e chamados simulados. Cada investigador recebeu uma instância descartável com dados sintéticos, documentação, fontes entregues e um cliente mediado. Não houve acesso real ao Zoho ou a histórico de mudanças. O laboratório, as receitas privadas e as execuções ficam fora deste projeto.

## Resultados

| Recorte | Acertos | Planos | Tokens totais |
| --- | ---: | ---: | ---: |
| Primeira rodada | 12 de 12 | 53 | 4.027.050 |
| Validação | 12 de 12 | 55 | 4.030.741 |
| Prova final reservada | 15 de 16 | 57 | 3.384.678 |
| Controle sem falhas adicionadas | Não se aplica | 52 | 4.520.801 |
| Tudo junto, um agente | 38 de 40 | 20 | 1.759.258 |
| Tudo junto, quatro agentes | 39 de 40 | 80 | 3.081.748 |

As primeiras três rodadas dividiram os defeitos em grupos de três ou quatro por missão e encontraram 39 de 40. Nos controles e nessas rodadas, 49 relatos produziram 44 achados distintos confirmados, cinco deles externos ao conjunto planejado. Três repetições foram agrupadas. Dois relatos tiveram regra ambígua. Nenhum falso positivo foi confirmado. A precisão seria 95,7% se as duas pendências fossem indevidas.

Os ensaios com tudo ativo usaram novas sessões e as mesmas falhas. Não constituem novos casos inéditos. Falhas podem se mascarar. Uma verificação técnica de referência só distinguiu 39 das 40 na composição integral. Os testes de cada defeito isolado e nos respectivos grupos detectaram todos os 40. Um relato pode documentar mais de um defeito com evidências independentes. Contabilizamos cada defeito uma vez por recorte.

Foram 21 investigadores GPT-6.2 Sol em esforço alto, 317 planos e 317 execuções de comparação. Os investigadores consumiram 20.804.276 tokens incluindo cache, ou 1.370.292 descontada a entrada já em cache. A equipe com tudo ativo teve um acerto a mais, usou quatro vezes o número de planos e cerca de 75% mais tokens totais que o agente solo. Também recebeu orientação adicional para separar responsabilidades. Um ensaio por estratégia não estabelece superioridade geral.

## Limitações e continuidade

As sessões não receberam o gabarito nem o histórico dos autores. A auditoria conferiu os arquivos de entrada, os registros selados e a telemetria de uso das ferramentas. O isolamento foi por instrução, contexto separado e cliente mediado na mesma máquina, sem uma barreira de máquina virtual. Não extrapole a taxa de acerto para projetos externos. Na próxima avaliação, reserve outro produto e casos históricos não vistos, com o mesmo orçamento global para as estratégias avaliadas.

O relatório visual e as evidências estão no diretório de execuções do operador. Os procedimentos de revisão ampla estão em [cobertura](../skills/qa-investigar/references/cobertura.md).
