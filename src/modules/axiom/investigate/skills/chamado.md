# Chamado ou entrega

A pergunta: o que foi pedido funciona, e a entrega quebrou alguma coisa?

1. **Entenda o pedido e ache a entrega no Git.** Se ninguém reclamou e é só para liberar, o pedido é o que a entrega promete. Parta de tudo o que ela mudou, mesmo o que parece limpeza. Se não há entrega, teste a versão atual.
2. **Reproduza o relato nas duas versões.** Falhou nas duas: não atendeu. Funcionou nas duas: você ainda não reproduziu, então reveja a condição e a entrega.
3. **Teste o que foi pedido.** Primeiro o uso comum, do começo ao fim. Depois o que pode dar errado ali: dado vazio, repetido, muito grande ou fora do estado comum, outra ordem, duas vezes, ao mesmo tempo, voltar atrás, outra pessoa, outra permissão e os outros caminhos para a mesma ação.
4. **Ache o caso em que cada mudança age.** Para cada trecho alterado, descubra o estado em que o código antigo e o novo respondem diferente, e teste nele. Se as duas versões responderam igual, você ainda não chegou nesse estado.
5. **Siga o dado que mudou.** Procure quem grava, quem lê, quem refaz a conta e quem lê e devolve ao salvar, no servidor e nas telas. Abra o código de cada um: a linha da busca não basta. Depois teste o uso dele com a mudança no meio. Uma tela que não roda aqui também se testa: leia o que ela guarda e envia, e repita os mesmos pedidos no servidor, na mesma ordem.
6. **Teste com dado antigo** quando a entrega muda o que é gravado ou como é lido: crie na versão anterior e abra na entregue.
7. **Pare quando cada lugar de `alcance` tiver um teste ou um motivo lido no código.** Um lugar que depende da mudança e que você não conseguiu nem testar nem ler impede a aprovação.

Fique no assunto. Não percorra o resto do sistema. Um defeito antigo que o pedido não cita, e que apareceu no caminho, entra no parecer sem investigação própria.

Um caso que funcionava e parou é defeito novo, mesmo que um caso parecido já falhasse antes.
Se um botão mudou de nome ou de lugar, ache o novo caminho e termine a tarefa.
