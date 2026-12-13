# Como escolher o próximo teste

Um risco descreve o que pode dar errado. Uma operação descreve a ação do usuário. Uma asserção compara o efeito dessa ação com uma regra. A mesma ação pode exigir mais de uma verificação.

## Como escolher as primeiras hipóteses

Em exploração aberta, escolha duas ou três regras que possam produzir efeitos diferentes. Para cada uma, indique um controle, a condição que pode mudar a decisão e onde o efeito aparece. Em chamado, comece pelo sintoma relatado e por um caso vizinho em que a regra prevê outro resultado.

Com fontes autorizadas e um catálogo de operações, `plan` pode devolver até seis pistas em `leads`. A busca favorece a prioridade da operação, arquivos de mesmo nome e condições combinadas. Para `Carrinho.buscar`, por exemplo, procura a declaração de `buscar` no módulo `carrinho`. A análise é textual e limitada a 32 arquivos, dos quais até oito são testes. Confira o contexto da linha sugerida. Nomes próximos ou funções auxiliares podem induzir a erro.

- `definition` aponta uma possível declaração. O número de parâmetros só aparece quando a lista é simples.
- `other` sugere uma decisão de outro tipo. Se ambas afetarem o resultado, varie cada uma sozinha e depois combine as duas.
- `testRef` aponta uma menção em um teste. Leia qual condição e qual efeito ele cobre. A falta de referência não prova ausência de testes.

## Procure um exemplo que derrube uma explicação

Pergunte se uma versão incorreta e mais simples da regra passaria em todos os exemplos. Em uma soma, testar 2 + 3 e 1 + 4 deixa a saída constante 5 plausível. Testar 2 + 0 e 3 + 0 deixa plausível devolver a primeira entrada. O caso 2 + 4 exige 6 e distingue as duas explicações. Justifique o resultado pelo contrato antes de executar.

Se a decisão depender de três fatores, todos os pares podem passar sem que a combinação dos três tenha sido exercitada. Considere um desconto que depende do estado, do tipo de entrega e de um limite. Peça uma matriz com foco nessa relação.

```json
{
  "matrix": {
    "factors": {
      "estado": ["novo", "retomado"],
      "entrega": ["normal", "expressa"],
      "valor": ["abaixo", "limite"]
    },
    "focus": ["estado", "entrega", "valor"],
    "tried": [{"estado":"novo","entrega":"normal","valor":"abaixo"}],
    "limit": 3
  }
}
```

Envie o objeto a `map`. Use `exclude` para condições incompatíveis. Confira se cada sugestão separa as previsões. A matriz trabalha com rótulos declarados, sem executar testes ou alterar a cobertura. Sem `focus`, continua selecionando pares.

### Quando várias entradas exercitam a mesma regra

Antes de repetir um teste com novos dados, identifique qual opção do contrato mudaria a decisão. Dois pedidos com números diferentes podem seguir exatamente o mesmo cálculo. Se o objetivo é isolar o efeito da entrega, mantenha o estado e o valor constantes e varie a entrega. Se o objetivo é descobrir se a regra continua válida em outro estado, repita o contraste nesse estado.

Com pouco tempo, confira quais opções aparecem nas primeiras sugestões. Uma lista com vários pares pode repetir o mesmo estado em todos eles. Preserve o controle que permite explicar uma diferença. Quando faltar uma lista confiável de opções ou uma regra para prever o resultado, descreva a lacuna e a fonte que permitiria resolvê-la.

## Um pedido, dois riscos

Imagine um pedido que custa 10 e deixa três unidades disponíveis. Se o teste comparar apenas o preço, o estoque continua sem verificação. O exemplo é ilustrativo. Adapte nomes, dados e origem da regra ao produto.

```json
{
  "auto": false,
  "operations": ["Consultar pedido"],
  "risks": [
    {"title":"Preço final","reason":"Desconto calculado sobre a base incorreta","priority":"high"},
    {"title":"Estoque disponível","reason":"Saldo incorreto no pedido seguinte","priority":"high"}
  ]
}
```

Use o retorno de `plan` para obter os IDs. Antes do primeiro ensaio, `plan.runLinks` explica como registrar as operações e os efeitos de fluxo declarados. Numere os passos a partir de 1. Vincule a operação à ação ou leitura e a regra à asserção que comprova o efeito. No exemplo abaixo, a consulta acontece no passo 1 e as verificações de preço e saldo acontecem nos passos 2 e 3.

Ao investigar um fluxo com `probes`, use execuções diferentes para o controle e o desafio do mesmo risco e efeito. Se o controle alterar o estado, prepare outro registro equivalente para o desafio. Confirme a equivalência dos dados relevantes antes de comparar os resultados.

Leia a entrada e a asserção do teste localizado. Se ele já compara o preço depois de uma edição, procure uma situação em que duas edições produziriam um resultado diferente, ou confira o saldo em outro consumidor. Confirme a expectativa no contrato. Priorize a suspeita que separa explicações com poucos passos e guarde outra para retomar quando a primeira estiver esclarecida.

```json
{
  "risks":["R1","R2"],
  "operations":[{"name":"Consultar pedido","steps":[1]}],
  "riskChecks":[{"risk":"R1","step":2},{"risk":"R2","step":3}],
  "hypothesis":"O pedido conserva o total e o saldo previstos",
  "source":"Regra de desconto e saldo da massa controlada",
  "expected":"Total 10 e saldo 3",
  "alternative":"A tela pode exibir um saldo anterior",
  "steps":[
    {"action":"api","url":"/pedido/1","saveAs":"p"},
    {"action":"assert","actual":{"ref":"p","path":["body","total"]},"operator":"equals","expected":10},
    {"action":"assert","actual":{"ref":"p","path":["body","saldo"]},"operator":"equals","expected":3}
  ]
}
```

Se o passo 2 falhar, o passo 3 fica pendente. Os dados já lidos podem conter uma pista sobre estoque. Consulte `digest E1` e faça outra verificação isolada. Com vários riscos, um rótulo em `risks` sozinho não dá cobertura. Em um risco único sem vínculos explícitos, a CLI atribui as asserções funcionais a ele. Para [fluxos](fluxos.md), cada `probe` já indica o risco do passo.

## Quando uma ação mantém o mesmo estado

O nome do estado pode ocultar informações que mudam a decisão seguinte. Antes de testar, escolha um efeito que precisa acompanhar a mudança e outro que precisa permanecer igual. Se a regra não definir algum deles, registre a dúvida.

Considere um serviço fictício que cobra por volume despachado e permite editar a quantidade até o despacho. A edição mantém o prazo e não cria uma segunda remessa. Prepare três pedidos sintéticos independentes, com o mesmo preço por unidade e o mesmo prazo.

| Caminho | Quantidade ao despachar | Cobrança a R$ 4 por unidade | Remessas |
|---|---:|---:|---:|
| Criar com duas unidades | 2 | R$ 8 | 1 |
| Criar com duas e editar para cinco | 5 | R$ 20 | 1 |
| Criar com cinco desde o início | 5 | R$ 20 | 1 |

Os três pedidos continuam “agendados” até o despacho. Confira a quantidade em nova leitura e observe a cobrança após o despacho. Se a edição mostra cinco e a cobrança continua em R$ 8, o último caminho ajuda a separar o efeito do histórico de um erro geral no cálculo de cinco unidades. Confira o prazo e a quantidade de remessas separadamente. Um registro de alteração a mais no histórico pode ser legítimo.

Faça essa comparação apenas se o contrato permitir os caminhos e houver dados independentes. Se a alteração recalcular o prazo ou gerar uma taxa, ajuste a previsão antes de executar. Evite exigir igualdade de todos os campos. A ausência de uma sugestão automática não informa quais caminhos já foram testados.

## Quando o total depende do histórico

Separe o que pertence ao último evento do que deve sobreviver a ele. Escolha uma ação válida que mude uma medida e deixe outra intacta. Confira as duas. Se a primeira medida não mudar, a ação pode nem ter sido aplicada.

Imagine um curso em que concluir uma aula aumenta o total de aulas concluídas. Só algumas aulas rendem pontos. Cada caminho abaixo começa com um aluno novo, sem pontos. O contrato permite concluir aulas diferentes em qualquer ordem.

| Pontos por aula, na ordem de conclusão | Aulas concluídas | Pontos da última aula | Pontos acumulados |
|---|---:|---:|---:|
| 0, depois 3 | 2 | 3 | 3 |
| 3, depois 0 | 2 | 0 | 3 |
| 3, depois 2 | 2 | 2 | 5 |

No primeiro caminho, mostrar apenas os pontos da última aula daria o total esperado por coincidência. O segundo distingue as duas regras. O terceiro verifica se o produto soma valores diferentes de zero. Leia o progresso após cada conclusão. Se uma recompensa exigir três pontos, confira também a decisão de concedê-la. Isso ajuda a distinguir um erro na exibição de um erro que afeta o uso do saldo.

Antes de inverter a ordem, confira pré-requisitos, vencimentos e limites. Se a ordem mudar o resultado previsto, calcule cada caminho segundo o contrato. Não presuma que omitir um valor, informar zero e deixar um campo em branco tenham o mesmo significado.

## Como saber se houve aumento ou redução

Confira o valor em vigor imediatamente antes da ação. Em processos com rascunho ou aprovação, o último valor digitado pode ser diferente do que o sistema deve usar.

Imagine um calendário em que um encontro dura 40 minutos. Alguém propõe 70 minutos, mas a nova duração só vale após aprovação. Em seguida a proposta é revisada para 55 minutos e aprovada. O encontro ficou **15 minutos mais longo**. A comparação entre os dois rascunhos indicaria uma redução de 15 minutos.

Para testar uma redução real, comece em outro encontro equivalente de 40 minutos e aprove 25. Confira a duração e a próxima tarefa que depende dela, como a abertura de um horário livre. Para separar o efeito da revisão, compare também com a aprovação direta do mesmo valor final. Só use esse controle se o contrato não exigir tratamento diferente para propostas revisadas.

## Como retomar uma tabela interrompida

Em `samples` com cálculos independentes, a ferramenta pode comparar respostas já coletadas depois que a primeira falha interrompe as asserções. Se uma comparação pendente divergir, `run` mostra até cinco pistas em `pendingCases`. Use `digest E1` para ver a lista dessa execução.

Por exemplo, em uma tabela com cinco entradas, a comparação do passo 10 corresponde à leitura do passo 5 (`source`). Se `reference` for 2, a leitura do passo 2 teve uma verificação aprovada na mesma operação. Confira se ela serve de controle para a regra. Refaça o contraste em um plano curto antes de relatar a divergência. A pista não concede cobertura.

## Como usar o resultado

- `guidance.review` é a revisão automática feita pela CLI após `run` ou `replay` em uma missão planejada. Ela prioriza falhas, verificações interrompidas e riscos sem evidência. Uma recomendação repetida perde prioridade, sem apagar a pendência. Consulte `critic` para rever depois de atualizar o [mapa](cobertura.md).
- `guidance.strategy` considera a missão e o orçamento. A estimativa de quantidade de casos só se aplica a cálculos independentes, sem efeitos colaterais. Em tarefas com escrita, não repita uma ação irreversível. Preserve a preparação.
- `guidance.operations` ajuda a identificar classes intocadas. Uma operação verificada tem pelo menos uma asserção ligada a um valor real. Uma regra inteira ainda pode estar ausente. Diferentes formatos de entrada não provam que o código seguiu ramos distintos.
- `guidance.interaction` procura um controle e duas variações aprovadas que mudam campos diferentes. Uma opção pode ter sido omitida em uma das entradas. Use o contrato para decidir se as mudanças podem coexistir. Compare apenas cálculos independentes. O agrupamento diferencia operação, requisição, caminho de resposta, sessão e preparação registrada, mas não prova que o servidor manteve o mesmo estado.
- `guidance.challenge` identifica resultados compatíveis com uma resposta constante ou uma cópia. A sugestão aponta duas leituras da API verificadas por igualdade. Não conclua que o cálculo está errado. Escolha uma nova entrada para distinguir as explicações.
- `journey` aponta dois eventos ligados pelos nomes dos estados de `flow`. Confira se a entidade, a unidade, o histórico permitido e as demais precondições são comparáveis. Procure o efeito na próxima ação relevante. Um pagamento desfeito pode repor o saldo e ainda assim exigir histórico diferente.
- Em `choice`, informe o risco da próxima execução, uma alternativa realmente considerada e o motivo de preferir o teste. O sistema distingue recomendação emitida de decisão registrada. A ligação não prova que o julgamento foi correto.

```json
{"choice":{"review":"V1","subject":"R2","considered":["R1"],"reason":"O preço já tem um contraste. A primeira falha interrompeu a asserção do estoque."}}
```

Inclua o fragmento na próxima `run` com o ID da revisão mais recente. Consulte o [protocolo](../skills/qa-investigar/references/protocolo.md) para os campos obrigatórios e as tabelas de casos. Em `relations`, use uma transformação exata apenas quando a regra garantir esse cálculo. Dê o valor esperado literal quando houver arredondamento.

Ao fechar, revise o passo e os valores do replay. Outra falha no mesmo plano pode ser um sintoma diferente. Se os valores mudaram, separe a divergência original da tentativa de confirmação e documente a diferença. O relatório conserva os passos por risco, as recomendações e as escolhas.
