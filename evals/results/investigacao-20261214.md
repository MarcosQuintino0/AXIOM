# Congelamento da investigação funcional em 14/12/2026

A [referência](../baselines/README.md) é a versão B da primeira comparação e a versão A do piloto de transferência. A escolha prioriza defeitos distintos confirmados e, em empate, menos falhas de execução. Os resultados pertencem à referência histórica e aos protocolos de desenvolvimento abaixo.

| Comparação | Versão | Alvos encontrados | Controles com alerta refutado | Ensaios com erro técnico | Tokens com cache | Segundos de investigação |
| --- | --- | --- | --- | --- | --- | --- |
| Primeira | Anterior | 5/6 | 0/3 | 4 de 34 | 266.448 | 668,9 |
| Primeira | **Referência** | **5/6** | 0/3 | 1 de 33 | 264.296 | 669,2 |
| Transferência | **Referência** | **5/6** | 1/3 | 1 de 57 | 468.107 | 1.069,6 |
| Transferência | Posterior | 4/6 | 0/3 | 3 de 49 | 448.462 | 1.056,2 |

## O que os dados permitem concluir

Na primeira comparação, as duas versões encontraram quatro dos cinco defeitos históricos e o único inserido. O desempate foi operacional. O custo variou entre projetos. Na transferência, todos os alvos eram históricos. A referência encontrou um caso a mais em um único projeto e consumiu mais tokens. Também apresentou uma exigência refutada por interpretação do contrato em um controle e um relato inconclusivo. Retirando o projeto que decidiu a comparação, ambas ficam em 3/4. A variação entre repetições da própria referência desaconselha atribuir a diferença a uma mudança específica.

As duas comparações usaram Opus 5.5 com esforço médio, sessões separadas e ordem alternada. Cada versão enfrentou seis oportunidades e três controles em cada comparação, com 64 passos e dez minutos por missão. A primeira permitia até quatro ensaios em duas decisões. A transferência permitia oito em quatro decisões. A apuração exigia efeito reproduzível na versão afetada e ausente na corrigida. Um mecanismo recebeu crédito uma vez. Os totais de investigação excluem revisão e repetição pelo avaliador. Erros de preparo e correções do mediador não contam como acertos. A primeira calibração de transferência falhou ao reutilizar uma conexão e foi refeita com portas distintas.

## O que entrou na develop

O operador dos pilotos recebia o roteiro de `orient`, declarava riscos simples em `plan`, executava `run` e usava `digest` e `close`. As instruções de cada piloto também delimitavam as ações disponíveis. O fluxo ativo em TypeScript incorpora os contrastes entre previsões, a conferência dos passos antes da reserva, as verificações de exclusão, os caminhos por amostra, os indícios de recusa e o limite de consumo informado. A consulta opcional `preflight` usa a mesma validação de plano. Foram preservados os contratos atuais da sessão, a governança e os guias de reprodução manual.

A [cópia histórica](../baselines/investigacao-20261214.patch) preserva ainda os recursos opcionais de modelagem e seleção de hipóteses. O mediador não os exercitou e eles ficam fora da execução ativa. As tentativas posteriores de repetir históricos em `relations` e sinalizar comparações adicionais após recusas também ficaram de fora. A avaliação posterior de geração de ideias isoladas não mediu descobertas confirmadas.

Não houve nova campanha com modelos na adaptação TypeScript. Os testes automatizados verificam o comportamento dos recursos. A taxa de descoberta dessa adaptação permanece sem medição. Estas amostras de desenvolvimento não atendem aos [critérios de excelência](../../docs/criterios-excelencia.md) nem estimam a probabilidade de encontrar qualquer defeito em outro projeto.
