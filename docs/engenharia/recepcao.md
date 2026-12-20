# Recepção de instruções e fluxo por produto

A [ADR 0051](../arquitetura/decisoes/0051-recepcao.md) complementa o [diagnóstico funcional](diagnostico-funcional.md). Os verificadores são funções de engenharia. Não instalam skills, não iniciam missões e não oferecem acesso ao laboratório.

## Conferir recebimento

1. Congele o pacote e a revisão antes do pedido. Use o vínculo da missão e audite os [eventos](eventos.md). Conserve conteúdo bruto em área restrita. No anexo, use identificadores opacos e resumos criptográficos.
2. Para cada solicitação grave via, identificador, evento e hash esperado. Compare no receptor o arquivo inteiro do manual ou o corpo integral da skill conforme o formato verificado do cliente. Registre a resposta com a mesma chave e revisão. Uma resposta textual do assistente ou uma listagem de nomes não serve como comprovante. Se a associação for ambígua, deixe a entrega sem crédito.
3. Em scripts/observatory/missions/reception.ts, passe a receive o envelope auditado e os fatos em ordem. Confira issues, vias e observations. Some uma entrega por missão, ainda que o operador acesse o mesmo conteúdo por dois meios. Preserve os dois custos. Uma citação observada apenas no fim fica em evento filho próprio.
4. Use as observações no diagnóstico. Confira o primeiro desvio, lacunas e passos individualmente. Sem prova de aplicação, mantenha o uso desconhecido. Descrição disponível, catálogo e seleção são perguntas separadas.

## Conferir o fluxo

Na [entrada por produto](../produto.md), registre uma preparação, a lista de manuais e o recebimento de cada origem. Passe o histórico para verifyWorkflow em scripts/observatory/missions/workflow.ts. Em análise não crie sessão de teste. Em execução registre orientação inicial, lote aceito, orientação devolvida e leitura comprovada, transições e fechamento selado.

Use insideRun apenas para passos já submetidos no lote, cuja orientação chega após a execução. Uma nova decisão requer a revisão do lote anterior. Vincule controle e releitura ao identificador da ação. A versão de estado é monotônica por entidade e distinta da versão do produto. Não atribua uma releitura a ações diferentes. Conserve fatos de retomada com o mesmo identificador quando a entrega for idêntica. Não atribua crédito funcional pelo estado do fluxo.

## Adicionar um caso e conferir regressões

Em checkout limpo com Node 24, instale as dependências e execute os testes sintéticos.

~~~sh
npm ci
node --import tsx --test tests/unit/mission-closure.test.ts tests/unit/mission-reception.test.ts tests/unit/mission-workflow.test.ts tests/unit/mission-diagnosis.test.ts tests/unit/mission-transition.test.ts tests/unit/mission-events.test.ts tests/unit/mission-reconcile.test.ts
~~~

Para outro cliente, fixe um exemplo sintético de resposta íntegra e um com o mesmo texto apenas ecoado. Inverta a ordem de dois retornos, troque um byte, remova o resultado e repita um evento. Verifique o diagnóstico e o custo. Para outro fluxo, defina o contrato antes de injetar defeitos, restaure duas vezes o caso e o controle, varie uma dependência por vez e confira a leitura após cada transição. Um teste independente deve falhar se outra entidade receber o crédito. Registre uma nova referência quando mudar a interface do cliente.

Antes de repassar um fechamento pela ponte de laboratório de dois campos, confira a forma e o tamanho com checkClosure em scripts/observatory/missions/closure.ts. O teto vem da ponte. A função distingue excesso de comprimento de entrada inválida sem devolver o texto. Ela não concede autorização, não fecha a sessão e não muda a CLI.
