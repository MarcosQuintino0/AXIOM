# Chamado ou entrega

A pergunta: o que foi pedido funciona, e a entrega quebrou alguma coisa?

1. **Entenda o pedido e ache a entrega no Git.** Se ninguém reclamou e é só para liberar, o pedido é o que a entrega promete. Parta de tudo o que ela mudou, mesmo o que parece limpeza. Se não há entrega, teste a versão atual.
2. **Siga o que mudou e decida onde aprofundar.** Leia o diff e abra o código de quem grava, lê, refaz a conta ou devolve ao salvar o dado que mudou, no servidor e nas telas: a linha da busca não basta. Antes do primeiro teste, escreva em `trabalho/onde.md`, uma linha por lugar, se ele é raso ou fundo e por quê:
   - **raso:** o uso comum e o caso em que a mudança age já respondem;
   - **fundo:** outro dado, outro estado, outra pessoa, outra ordem ou outro caminho pode dar outro resultado ali.

   Um chamado pode ser raso em quase tudo e fundo em um lugar só. Decida pelo que o código faz, porque um pedido simples ou um diff curto também mexe em algo sério. Isto não é um plano nem uma lista para acabar: quando uma resposta estranhar, aprofunde ali também.

3. **Reproduza o relato nas duas versões.** Falhou nas duas: não atendeu. Funcionou nas duas: você ainda não reproduziu, então reveja a condição e a entrega.
4. **Teste o uso comum do que foi pedido,** do começo ao fim, e o caso em que cada mudança age. Para cada trecho alterado, descubra o estado em que o código antigo e o novo respondem diferente, e teste nele. Se as duas versões responderam igual, você ainda não chegou nesse estado.
5. **Onde é fundo, procure o que quebra.** Escolha os jeitos que podem mudar o resultado ali: dado vazio, repetido, no limite ou gravado antes da entrega, registro em outro estado, outra ordem, duas vezes, ao mesmo tempo, voltar atrás, outra pessoa, outra permissão e os outros caminhos para a mesma ação. Um roteiro só passa por muitos deles com `mostrar`. Depois prove com `ver` o que estranhou.
   Exemplos, sem esgotar o assunto:
   - a entrega grava algo novo ou diferente: o registro criado antes dela e cada caminho antigo que grava o mesmo registro;
   - ela muda uma regra usada em mais de um lugar: o mesmo caso, no limite, em cada lugar;
   - ela cria ou muda uma permissão: entrar só com ela e ver tudo o que aparece;
   - ela apaga ou cancela em cadeia, ou reserva algo disputado: uma parte já naquele estado, e duas pessoas na tela ao mesmo tempo.
6. **Teste quem usa o que mudou, com a mudança no meio.** Uma tela que não roda aqui também se testa: leia o que ela guarda e envia, e repita os mesmos pedidos no servidor, na mesma ordem. Se a entrega muda o que é gravado ou como é lido, crie o dado na versão anterior e abra na entregue.
7. **Pare quando** cada lugar raso tiver um teste ou um motivo lido no código e, em cada lugar fundo, você já tiver testado todo jeito que acha que pode dar errado. Um lugar que depende da mudança e que você não conseguiu nem testar nem ler impede a aprovação.

Fique no assunto. Não percorra o resto do sistema. Um defeito antigo que o pedido não cita, e que apareceu no caminho, entra no parecer sem investigação própria.

Um caso que funcionava e parou é defeito novo, mesmo que um caso parecido já falhasse antes.
Se um botão mudou de nome ou de lugar, ache o novo caminho e termine a tarefa.
