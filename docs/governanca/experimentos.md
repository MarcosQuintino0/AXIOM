# Experimentos com a ferramenta

Use a [qa-evoluir](../../engineering-skills/qa-evoluir/SKILL.md) para investigar lacunas de estratégia e a [qa-desenvolver](../../engineering-skills/qa-desenvolver/SKILL.md) para conduzir a alteração do projeto.

1. Antes de editar, congele a versão de referência e registre uma hipótese refutável com critério de parada, métrica principal, limites de custo e perdas aceitáveis. Defina o orçamento máximo de tempo, rodadas e tokens para o pedido. Não rode campanhas sem esse limite.
2. Use uma branch experimental. Isole desenvolvimento e reserva cega. Em cada par mantenha massa, orçamento, modelo, esforço e pedido equivalentes. Alterne a ordem e limpe o contexto. Preserve a referência até interpretar os resultados.
3. Registre acertos distintos, perdas, falsos positivos, custo, tempo, tentativas inválidas e motivo da decisão. Use “sem medição” quando faltar telemetria. Preserve o gabarito fora do material acessível aos investigadores.
4. Se o ganho for comprovado nos critérios definidos, proponha integração. Se houver piora ou incerteza, mantenha o comportamento anterior e registre o aprendizado em PR separado, sem o código experimental. Para uma nova rodada, explique o que mudou na hipótese ou na evidência.

Use os [critérios de excelência](../criterios-excelencia.md) antes de generalizar resultados. Indexe a [referência](../../evals/baselines/README.md), a [hipótese](../../evals/experiments/README.md) e o [resultado](../../evals/results/README.md). Publique apenas resumos revisados. Bases, gravações, logs de sessão e dados de clientes ficam fora do Git.
