# Investigação funcional cega · V6

Em 12 de dezembro de 2026, a campanha avaliou a investigação aberta de defeitos funcionais. Os resultados apoiam o uso assistido por QA. Nenhuma revisão atingiu os critérios para autonomia.

## Plano e decisões

1. Congelar a skill inicial e separar os agentes dos gabaritos. Executar a mesma missão com o mesmo orçamento para cada versão comparada.
2. Reduzir falhas de sincronização e localizar fontes pertinentes mesmo em listas extensas. Conferir observações, asserções e passos interrompidos.
3. Comparar verificações diretas com fluxos longos. Amostrar cálculos independentes, com todas as chamadas registradas e contabilizadas.
4. Testar em novos cenários, controles e três casos com orçamento ampliado. Lacrar cada relato antes de reexecutar a sequência nas duas variantes e solicitar revisão independente.
5. Manter a pontuação estrita. Recusar promoção enquanto faltarem dados suficientes, severidades e validação em sistemas independentes.

## Comparações pareadas

| Rodada | Pares | Acertos antes e depois | Asserções previstas | Sem resultado | Variação de tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| Estabilidade e pesquisa nos fontes | 5 | 2 → 2 | 169 → 129 | 29 → 4 | +303.286 |
| Amostragem e seleção da evidência | 3 | 0 → 0 | 78 → 56 | 16 → 6 | +282.324 |

Cada par recebeu o mesmo acesso a código, documentação, modelo GPT-6.2 Sol High e até cinco experimentos com 80 passos. Cada braço executou 40 experimentos. As revisões reduziram a proporção de verificações sem resultado de 18,2% para 5,4%. O total concluído também caiu, de 202 para 175. As oito comparações ficaram empatadas no alvo exato. Não há ganho de descoberta demonstrado e o consumo total subiu 12,3%. As duas rodadas usaram casos diferentes.

## Testes adicionais e resultado geral

Quatro missões adicionais testaram dois defeitos inseridos e dois controles. A revisão com amostragem detectou os dois defeitos. Um controle teve uma divergência adicional que não alcançou a comparação na variante oposta. Mantivemos o resultado inconclusivo. Três sessões adicionais receberam nove experimentos e até 135 passos. Como os problemas e as instruções também mudaram, a avaliação não isola o efeito do orçamento.

- 23 sessões, 127 experimentos e 254 reexecuções. Nove experimentos e 22 reexecuções tiveram erro técnico.
- Quatro dos 13 alvos únicos foram encontrados. Houve seis acertos em 21 oportunidades, excluindo controles. Todos os acertos foram nos casos inseridos.
- Os nove defeitos históricos ficaram sem confirmação em 15 oportunidades. Em oito das 15 sessões, a telemetria mostrou chamadas relacionadas à operação esperada. Esse indicador não mede se a condição decisiva foi exercitada.
- Em 11 dessas 15 sessões, os revisores aceitaram pelo menos um achado adicional. Os 19 relatos adicionais formam 16 grupos de sintomas por operação e efeito. Esse agrupamento não estabelece causas distintas nem confirmação pelos mantenedores.
- Nos 36 relatos, houve seis correspondências exatas, 19 adicionais aceitos, quatro duplicatas, sete inconclusivos e zero falsos positivos demonstrados. A ausência de refutação não resolve as dúvidas. A avaliação teve segunda opinião de agentes em todas as sessões, sem validação humana.
- O tempo somado dos investigadores foi de 61 min 19 s. Foram 15.175.031 tokens, incluindo 14.460.032 em cache. Entrada nova mais saída totalizou 714.999 tokens.

O diagnóstico identificou divergências entre o manual e as operações disponíveis em algumas revisões. O laboratório passou a sinalizar tabelas simples de exportações incompatíveis. Outras estruturas e extensões exigem validação própria. Os limites de acesso dependem de cliente restrito, instruções e auditoria. A campanha não usou isolamento de sistema operacional.

## Critério de continuidade

O próximo comparativo deve usar relatos funcionais autênticos, escritos antes da correção e sem informação da solução, com versões reproduzíveis. Compare a investigação aberta com a investigação do sintoma informado pelo usuário. Mantenha um conjunto intocado, faça triagem de compatibilidade do adaptador e registre a gravidade antes de abrir as sessões. A diferença de desempenho entre os dois pedidos pode revelar se a limitação está na escolha do fluxo ou em reproduzir a falha.

A seleção do laboratório contém 107 alvos candidatos e dez controles independentes após agrupar variantes e excluir grupos usados nas campanhas V5 e V6. As 351 execuções previstas não foram realizadas. A independência em relação a campanhas mais antigas, a representatividade dos sistemas e a gravidade dos casos continuam pendentes. O relatório e as evidências individuais permanecem fora do produto para preservar o isolamento dos próximos investigadores.
