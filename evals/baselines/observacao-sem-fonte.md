# Referência · observação de estados sem acesso à fonte

O [EXP-0029](../experiments/EXP-0029.md) partiu da revisão `ed7968e5bb56c23c38b8138887e3980d8e194d4d` de `origin/develop` em Windows, com Node 24.11.1 e Claude Code 2.1.351. A CLI identificou `claude-sonnet-5-5`. O esforço solicitado foi `high` e ficou sem atestado. Os [resultados e lacres](../results/observacao-sem-fonte.md) registram a grade interrompida e os limites das contagens.

## Condições de acesso e entrega

| Braço | Pedido e resposta de transação |
| --- | --- |
| A | Pedido profissional do [EXP-0028](observacao-estados.md#braços-e-pedido-comuns), com regras, interface e estado inicial. |
| B | Mesmo pedido de A com a dica do EXP-0028 de observar o estado imediatamente antes e depois da ação e conferir efeitos laterais. |
| C | Mesmo pedido de B com apresentação automática das mudanças estruturais. A visão padrão sem script devolveu o delta completo. Respostas com script ou visão curta ou integral receberam um anexo compacto, preservando integralmente a saída pedida. |

Os três braços usaram a mesma interface MCP local em JavaScript, com `transacionar`, `consultar` e `relatar`, sem fonte de negócio. Todos tinham acesso ao histórico integral, às regras, ao estado inicial e à mesma capacidade de processar as leituras com scripts JavaScript isolados. O cliente de C compôs o anexo a partir das mesmas leituras, sem consultas extras, campos privados ou seleção por domínio, risco ou causa prevista. O resumo manteve a ordem do delta, com até seis mudanças e 800 caracteres JSON por operação, indicação de omissões e distinção entre ausência e nulo.

## Preparação e execução

- Quatro sistemas funcionais novos, cada um com seis causas previstas, uma crítica e ao menos quatro controles saudáveis planejados. As causas e os critérios permaneceram fora do contexto dos investigadores. As etiquetas de criticidade foram fixadas antes do campo e valem para esta grade.
- O piloto descartável teve uma sessão por braço e confirmou 5, 4 e 5 de 6 causas, na ordem A, B e C, sem falsos positivos ou inconclusivos. Testes de transporte também exercitaram saída com script. O protocolo registrou 69.774 passos na revisão prévia, incluindo prefixos de testemunhas, sem divergência não atribuída após os ajustes. A cobertura de todas as recusas ficou sem garantia. O piloto e os testes prévios ficaram fora dos totais de campo.
- Oito blocos planejados com três sessões limpas concorrentes em cada um, duas repetições por sistema e ordens contrabalançadas. Limites por tentativa de 360 s incluindo preparo, 40 turnos, 24 operações contando cada ação em lote ou recusada pelo produto, 1,2 milhão de tokens com cache e USD 1,50 de tabela.
- A avaliação cega por sistema usou replay do estado inicial e conferência de regra, observação e passo citado. A preparação contrastou a intervenção sobre cada causa com o mesmo prefixo e contemplou controles, cascatas e divergências independentes. As decisões foram lacradas antes da junção com o mapa dos braços.

## Reprodução e custódia

1. Congele antes do campo os produtos, as causas previstas, a comparação, as metas e os limites. Use um piloto separado para medir a margem até o teto.
2. Verifique a equivalência das leituras, a preservação do resultado de scripts e a entrega do anexo por operação. Registre delta padrão, anexo completo, parcial e ausente. A entrega mede exposição. Leitura e utilidade exigem outra evidência.
3. Retenha a tentativa interrompida, seus zeros de ativação e crédito, e discrimine o uso parcial e o custo ausente. Registre as sessões planejadas que ficaram sem início e calcule separadamente os blocos completos e entregas para diagnóstico.
4. Confira os lacres antes de juntar os créditos à grade. Use conjuntos por sistema para calcular causas distintas. Mantenha chaves, registros, prompts, produtos e juízes em custódia restrita fora do Git. Compartilhe apenas agregados e hashes de integridade.
