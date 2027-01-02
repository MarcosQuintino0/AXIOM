# Procura de bugs

A pergunta: o que está quebrado na área pedida, novo ou antigo?

1. **Leia a área inteira de uma vez:** rotas, regras, telas, permissões e o que a documentação promete. Liste para você cada ação que uma pessoa faz ali.
2. **Varra antes de julgar.** Escreva roteiros que fazem todas as ações da área, só com `mostrar`, e leia as respostas cruas. Faça cada ação do jeito comum e dos jeitos ruins: dado vazio, repetido, muito grande ou fora do estado comum (passe bem do limite), outra ordem, duas vezes, ao mesmo tempo, voltar atrás, outra pessoa, outra permissão e os outros caminhos para a mesma ação. Passe por todas as configurações da receita.
3. **Desconfie de cada resposta.** Compare com a regra, com a tela e com as outras rotas: o que foi gravado volta igual? A conta fecha? O total bate com a lista? O erro explica o que fazer? Quem não podia, não conseguiu?
4. **Prove o que estranhou** com um teste pequeno e `ver`.
5. **Olhe o que mudou há pouco na área.** Suba a versão mais nova e a anterior. Para cada trecho alterado, ache o estado em que as duas respondem diferente, e teste nele. Se as duas responderam igual, você ainda não chegou nesse estado.
6. **Antes de fechar, volte à sua lista.** Teste as ações e as regras que nenhum teste tocou. Achar um defeito não é motivo para parar. Pare quando os testes novos só repetirem o que você já viu.

Se o pedido é o sistema inteiro, vá área por área, e diga em `nao_testado` as que faltaram.
Um defeito de outra área, que apareceu no caminho, entra no parecer sem investigação própria.
