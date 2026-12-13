# Categorias de defeitos funcionais

Comece pelo efeito que importa para o usuário. Escolha as categorias pertinentes à missão e procure uma condição capaz de mudar o resultado. A tabela serve para levantar hipóteses. Os exemplos são fictícios e o comportamento esperado depende do contrato da versão investigada.

| Categoria | Exemplo de suspeita | Como verificar |
|---|---|---|
| Regra de negócio | O cupom continua válido abaixo do valor mínimo. | Compare o total no limite e um centavo abaixo, antes e depois de remover um item. |
| Cálculo | O desconto arredonda cada parcela de forma indevida. | Calcule o total pela regra documentada e use frações que diferenciem as formas de arredondar. |
| Persistência | A edição aparece na tela e some ao reabrir. | Salve, consulte de novo pelo mesmo identificador e confira também um campo preservado. |
| Estado | O pedido cancelado continua reservando estoque. | Confira o estado do pedido e tente reutilizar a quantidade liberada. |
| Integração | A tela exibe o valor anterior ao retornado pela API. | Aguarde a conclusão e compare o mesmo registro nas duas interfaces autorizadas. |
| Concorrência | Duas ações simultâneas criam uma cobrança duplicada no simulador. | Compare a ação isolada com duas ações sobrepostas em massa descartável. Confira identificadores e total. |
| Datas e horários | Um agendamento muda de dia ao ser reaberto. | Compare o instante e a data local nos fusos previstos pelo contrato, perto da meia-noite. |
| Consistência | O relatório diverge dos registros detalhados. | Fixe período e filtros. Compare os identificadores incluídos e a soma dos itens. |
| Interface e usabilidade | O botão de confirmação fica inacessível em tela estreita. | Repita a tarefa em duas larguras suportadas e confira se é possível concluí-la. |
| Regressão | Um fluxo que funcionava deixou de preservar um campo. | Repita o fluxo em duas versões com a mesma massa e confira se a regra continua vigente. |
| Sequência de ações | Cancelar uma edição altera a próxima tentativa. | Chegue ao mesmo estado por dois caminhos e compare a próxima operação. |
| Tratamento de erros | Uma falha simulada deixa o formulário preso. | Compare a conclusão normal com a falha prevista no laboratório. Verifique recuperação e estado final. |

## Exemplo de investigação aberta

**Regra ilustrativa.** Cancelar uma reserva devolve as unidades ao saldo disponível para o próximo pedido.

1. **Controle.** Com cinco unidades livres, confira que um pedido de cinco é aceito.
2. **Variação.** Em uma massa equivalente, reserve duas unidades, confirme que restam três e cancele a reserva. Confira o saldo por nova leitura e tente pedir cinco.
3. **Interpretação.** Se a tela mostrar cinco e o pedido for recusado, confira o item, a conclusão do cancelamento e o motivo da recusa. Se o controle também falhar, revise primeiro a preparação e a regra.

O efeito decisivo é conseguir reutilizar o saldo. Repetir a mesma consulta com outro nome ou declarar explicitamente o método padrão `GET` não exercita uma nova condição de negócio.

## Como registrar

Descreva a regra em `plan.risks` e associe a comparação ao risco com `riskChecks` ou aos [efeitos do fluxo](fluxos.md) com `probes`. Use a [revisão de cada resultado](investigacao-adaptativa.md) para escolher a próxima tentativa.

Um mesmo sintoma pode envolver estado, sequência e regressão. Conte cada defeito confirmado uma vez quando houver evidência de causa comum. Se a relação entre sintomas for incerta, mantenha os relatos identificados e registre a dúvida. As categorias acima descrevem o produto. As [categorias de learn](equipe.md) descrevem onde a investigação falhou.
