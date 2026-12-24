# Quando um teste falha

Descubra o motivo antes de mexer. Leia a linha do erro, as chamadas anexadas e, se preciso, a captura.

1. **A ação chegou aonde devia?** Localizador errado, dado que não foi criado, sessão vencida ou outro teste mexendo no mesmo dado são erros do teste. Corrija o teste.
2. **A tela fez o que a regra manda?** Repita à mão com `--passos` ou pela API. Se a regra diz X e o sistema faz Y nas mesmas condições, é defeito. Mantenha o teste vermelho e registre em `defeitos` o esperado, o observado e o caso.
3. **O servidor respondeu 5xx?** A prova mostra a chamada. Não é erro do teste: descubra a condição (outro dado sendo apagado, muitos acessos juntos), registre como defeito ou pergunta com a chamada e a condição, e só então prepare os dados sem provocá-la nos outros testes. Se a condição não aparecer em uma tentativa de reproduzir, registre assim mesmo e siga. Não investigue a infraestrutura nem reduza a execução paralela da suíte por causa disso.
4. **A regra diz mesmo isso?** Releia o trecho citado. Se ele não determina o valor que você exigiu, o esperado era invenção sua: apague a exigência e registre a pergunta.
5. **Falha só às vezes?** Não repita até passar. Procure espera pela condição errada e dado compartilhado. Se a própria tela age antes de carregar, é defeito dela: isole em um caso próprio.

Proibido para ficar verde: trocar o esperado pelo valor da tela, `skip`, `fixme`, `test.fail`, aumentar prazo sem causa, `force`, repetir tentativa, afrouxar para "contém qualquer coisa".

Antes de registrar um defeito, confirme três coisas: a regra citada vale para este caso, os dados do teste cumprem as condições dela e o erro se repete. Um defeito errado também é falso positivo.

**A sabotagem não foi acusada?** O teste passa mesmo com o sistema quebrado. Falta conferir aquele campo ou reler o que foi gravado. Só use `sabotagemAceita` quando a mudança não altera nada que a regra garanta, e explique.
