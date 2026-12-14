# Auditoria de entrega e relatórios

[Voltar ao índice](README.md) · [Skills](skills.md)

> A equipe concluiu a tarefa de desconto progressivo. O que já está comprovado e o que precisa de ajuste antes de aprovar?

A ideia é permitir que o usuário faça uma pergunta e receba uma recomendação única, com a justificativa de cada conclusão. A pessoa responsável pela entrega mantém a decisão final.

- [ ] **AUD-01 · Avaliação por tarefa.** A proposta de `qa-auditar` relacionaria o chamado e os critérios de aceite à versão, mudanças, jornadas e riscos. Selecionaria os especialistas relevantes à tarefa, respeitando o orçamento e preservando uma revisão independente dos achados.
- [ ] **AUD-02 · Rastreabilidade do aceite.** Para cada critério, mostrar a fonte, o comportamento esperado, a observação, a execução associada e a situação. Distinguir divergência confirmada, dúvida de negócio, falha de preparação e ausência de teste.
- [ ] **AUD-03 · Relatório consolidado.** Um HTML sempre em tema escuro, utilizável no celular e no computador, com resumo da decisão, diagramas, comparações, evidências e links para os [guias manuais já existentes](../guia-reproducao.md). Exportação em PDF seria outra forma de leitura.
- [ ] **AUD-04 · Visão por produto.** Um painel por módulo poderia cruzar regras elegíveis, verificações, defeitos confirmados e atualização das fontes. Contagens precisam de período e denominador. Mais achados podem indicar maior esforço de investigação.

## Exemplo fictício de uma decisão

A tarefa pede desconto de 10% acima de R$ 500. O usuário precisa saber se a entrega recalcula corretamente o desconto após uma edição e o que acontece na devolução parcial.

| Critério ou dimensão | Evidência | Leitura de QA |
|---|---|---|
| Aplicar desconto acima do limite | E01 comparou R$ 500,00 e R$ 500,01 | Comportamento esperado observado nessa fronteira |
| Recalcular depois da edição | E02 preservou o desconto anterior. F1 foi reproduzido pelo revisor | Defeito confirmado, com guia de reprodução |
| Tratar a devolução parcial | O chamado e o manual divergem sobre o rateio | Decisão de negócio pendente |
| Desempenho | Sem comparação em condições equivalentes | Não avaliado |

Neste exemplo a recomendação seria solicitar ajuste em F1 e esclarecer o rateio. O relatório permitiria abrir o guia de F1, entender onde clicar, comparar esperado e observado, consultar a origem da regra e registrar uma validação manual. O desenho da tela orienta a pessoa. A execução sustenta a evidência.

Em outros casos a conclusão poderia ser aprovar, aprovar com ressalvas ou declarar evidência insuficiente. Uma nota média pode esconder um erro financeiro grave. A justificativa deve deixar visíveis impacto, alcance, incerteza e o que não foi testado.

O relatório de uma tarefa do produto investigado é distinto do [modelo de release do próprio QA Intelligence](../releases/modelo.html). Nenhuma recomendação de QA autoriza publicação.
