# Investigar: objetivos e o que foi decidido

Este texto guarda o que foi combinado em 2027-01-01 e 2027-01-02 entre o dono do projeto e quem constrói. Ele vale como régua: uma mudança que não serve a um destes objetivos fica de fora. O uso do botão está no [guia](axiom-investigar.md). O desenho técnico está na [decisão](arquitetura/decisoes/2027-01-01-investigacao-livre.md).

## Objetivo

Com um clique no chamado, ou com uma frase curta como "analise esse chamado", a AXIOM diz com prova se o que foi pedido funciona e se algo quebrou. Ninguém precisa escrever um pedido estruturado nem responder nada no meio.

## Três situações, três skills

| Skill              | Pergunta que responde               | Como investiga                                                                                                                       |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Chamado ou entrega | O pedido funciona? Algo quebrou?    | Reproduz o relato antes e depois, testa o que mudou no caminho feliz e no infeliz, e testa as telas e cálculos que usam o mesmo dado |
| Procura de bugs    | O que está quebrado na área pedida? | Lista as ações da área, usa todas de vários jeitos e prova o que estranhou                                                           |
| Pergunta           | É regra ou defeito?                 | Acha a regra escrita, faz o caso no sistema e compara                                                                                |

O clique em um chamado já escolhe a primeira. No texto livre, a IA escolhe. As três usam a mesma base: subir o sistema, Acervo, memória, conferência e parecer. Outras situações entram em uma das três enquanto não mostrarem que precisam de uma própria.

## O que conta

Estes números servem para medir a AXIOM no laboratório, onde existe gabarito. No uso real não existe gabarito.

| Skill              | Acerto                                                                          | Perda                                          | Não entra na conta                       |
| ------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------- |
| Chamado ou entrega | Dizer se o pedido foi atendido e achar o que a entrega quebrou em qualquer tela | Deixar um dos dois passar                      | Defeito antigo, que a entrega não causou |
| Procura de bugs    | Defeito com prova na área pedida                                                | Defeito importante da área que ninguém apontou | Defeito de outra área                    |
| Pergunta           | Resposta certa: é regra, é defeito ou não há regra escrita                      | Resposta errada                                | Defeito ao lado                          |

Em todas, acusar algo que não é defeito é ruído e conta contra. Uma suspeita certa, sem prova, é uma perda com pista. Três números resumem uma rodada: casos em que passou algo grave, pareceres que acusaram ou reprovaram à toa e investigações que terminaram sozinhas.

## Quando está bom

Só casos que ninguém viu antes valem. Entram também casos sem defeito, para mostrar se a AXIOM acusa à toa, e a IA sozinha faz os mesmos casos.

| Nível                          | Chamados com problema grave              |
| ------------------------------ | ---------------------------------------- |
| Pode usar, com o QA conferindo | 10 seguidos sem deixar passar nada grave |
| Muito bom                      | 29 seguidos sem deixar passar nada grave |
| Parar e repensar               | 2 perdas em 10                           |

Dez sem perda ainda permitem uma perda real de até um em cada quatro. Vinte e nove permitem até um em cada dez. Os números valem para os produtos do laboratório, e só o uso em um produto real mostra o resto.

## Regras combinadas

- **O chamado é focado.** Ele olha o que foi pedido, o que pode dar errado ali, quem depende da mudança e o que ela quebrou. Não percorre o sistema inteiro. Um erro antigo de outra tela fica de fora.
- **Nada que depende da mudança fica em silêncio.** Um dependente que ninguém olhou impede a aprovação.
- **Quebra pequena não reprova sozinha.** Ela vira "aprovado com ressalva". Reprova o pedido não atendido e o defeito novo e grave, como definido abaixo.
- **Quem decide onde aprofundar é a IA.** Ela lê o chamado, acha os commits, vê quem usa o que mudou e só então escolhe. O resto da regra está em [Onde aprofundar](#onde-aprofundar).
- **O Acervo é consultado quando a IA precisa.** Há um índice curto, e ela abre só o que interessa. Regra vencida aparece marcada, sem valor. Todo defeito cita a regra ou diz que não há regra escrita. O próprio pedido também vale como regra.
- **A memória só acrescenta teste.** Ela guarda passos, nunca "testado, sem defeito", e entra depois da investigação própria da IA. Os defeitos já provados em outras investigações ficam junto dos chamados antigos, para a IA consultar quando quiser. O que passou não aparece.
- **O programa não sabe a resposta certa.** Ele roda os testes nas duas versões, grava o que aconteceu e recusa o que o parecer diz sem ter testado. A IA decide o que é certo, com o chamado, o Acervo e o código, e uma pessoa lê o parecer.
- **Nenhum teto de tempo, ações ou custo, e nenhuma pergunta no meio.** Dúvida vira a melhor escolha e um registro no parecer.
- **Nada de regra nova para cada defeito perdido.** Corrige-se a causa geral.
- **Dados antigos.** Uma entrega pode funcionar com registro novo e quebrar os que já existiam. O teste precisa poder criar na versão anterior e abrir na entregue.

## Onde aprofundar

Decidido em 2027-01-02. A versão medida chegava aos lugares certos e testava cada um de poucos jeitos. Nos cinco chamados com mudança pequena ela não perdeu nada. As oito perdas estavam nos onze chamados com mudança maior. Um chamado simples não precisa de mais teste, e mais teste em tudo só custaria tempo.

- **A decisão vale por lugar, e não pelo chamado inteiro.** Um chamado pode ser raso em quase tudo e fundo em uma parte só.
- **Raso:** o uso comum e o caso em que a mudança age já respondem. **Fundo:** outro dado, outro estado, outra pessoa ou outra ordem pode dar outro resultado, e a IA testa esses jeitos.
- **A IA escreve a escolha e o motivo, e o parecer mostra.** Assim o QA vê onde ela passou rápido. Se um defeito escapar, dá para saber se ela escolheu errado ou se escolheu certo e testou mal.
- **Não é um plano.** A escolha pode aumentar no meio da investigação. Uma versão antiga exigia uma lista antes dos testes, e a IA parava quando a lista acabava.
- **O tamanho da mudança e o texto do chamado não decidem.** Uma mudança de nove linhas já escondeu um defeito grave.
- **Suspeita que dá para testar não fica sem teste.** A que fica no parecer diz por que ficou sem prova.
- **A skill dá quatro exemplos, e não uma lista fechada:** registro antigo quando a entrega grava algo novo, o mesmo caso em cada lugar quando uma regra vale em vários, entrar só com a permissão criada, e duas pessoas ao mesmo tempo quando algo é disputado.

O que a medição de 2027-01-02 mostrou, em nove entregas novas de três produtos de laboratório. Cinco delas rodaram mais de uma vez, o que dá 15 corridas por versão. Os totais somam as repetições: o mesmo defeito conta uma vez em cada corrida.

| Versão                                          | Graves achados | Leves achados | Acusações falsas | Tempo médio |
| ----------------------------------------------- | -------------- | ------------- | ---------------- | ----------- |
| Sem a escolha de onde aprofundar                | 22 de 26       | 19 de 33      | 5                | 5,2 min     |
| Com a escolha, sem exemplos                     | 21 de 26       | 20 de 33      | 4                | 5,0 min     |
| Com a escolha e os quatro exemplos, a que ficou | 24 de 26       | 20 de 33      | 3                | 5,1 min     |

- **Escolher, sozinho, não achou mais defeitos.** O que a escolha dá é mostrar ao QA onde a IA foi a fundo, sem custar tempo.
- **Com os exemplos, o ganho foi pequeno.** Nos graves, ele vem de um caso só: duas pessoas disputando o mesmo horário, achado em três de três corridas, contra uma de três sem a escolha. Os exemplos foram escritos e congelados antes de alguém ver essas entregas, mas um caso só não prova muito.
- **Nos onze chamados já conhecidos, nenhum grave se perdeu.** Os leves achados foram de cinco para oito, de 15.
- **Os dois graves que ela não acusou são o mesmo defeito, em duas corridas:** um banco MySQL já em uso não ganhava a coluna nova. Não há MySQL no laboratório, e o parecer trouxe o problema como suspeita, com esse motivo.
- **A meta foi atingida só em parte.** Achou um pouco mais, não perdeu nenhum grave que a versão sem a escolha achava e não ficou mais lenta. Mas fez três acusações falsas em 15 corridas e pôs ressalva em uma entrega boa. A regra escrita manda desfazer quando não funciona, e este é um meio-termo. Em 2027-01-02 o dono decidiu que fica, por ser a melhor versão até aqui.
- **O que ainda passa é quase todo leve,** com valor fora do comum, como zero dias, ano acima de 9999 ou período ao contrário.
- **A IA sozinha ainda acha mais.** Na primeira corrida de cada uma das nove, ela achou 12 de 12 graves e 15 de 16 leves, contra 11 de 12 e 11 de 16. Levou 7,4 min, contra 5,1. O juiz contou seis acusações falsas dela e nenhuma da versão que ficou, mas uma auditoria posterior viu que a maior parte das acusações da IA sozinha era discutível, e não falsa.
- **Estas nove entregas não servem mais como reserva cega,** porque os defeitos delas estão descritos aqui. Uma nova confirmação precisa de casos novos.

## Grave e leve

- **Grave:** no uso normal, a tarefa não termina. Ou a pessoa informou tudo certo, e o sistema perde, altera, calcula ou mostra errado um dado. Ou alguém vê ou faz o que não pode.
- **Leve:** o resto. Entra aqui o sistema aceitar um valor errado que a pessoa digitou e pode corrigir.

A IA classifica e uma pessoa tem a palavra final. O dono ainda vai confirmar esta definição em casos reais, começando por este: depois de registrar a morte de um animal, o sistema aceita mudar o nascimento para uma data posterior. Por enquanto, conta como leve.

## Próximos objetivos

Na ordem combinada em 2027-01-02. Os três primeiros podem andar juntos.

| Objetivo                                                             | Atingido quando                                                                                                                 | Se não funcionar                                 | Depende do dono          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------ |
| 1. Fechar grave e leve                                               | O dono classifica doze defeitos sem ver a resposta, e a definição coincide em dez                                               | Mudar a definição, e não os casos                | Sim                      |
| 2. Ler cerca de vinte chamados reais encerrados                      | A regra de onde aprofundar explica a maioria dos que voltaram com defeito                                                       | Rever a regra                                    | Sim, escolher o produto  |
| 3. A IA decide onde aprofundar e explica (medido, em parte atingido) | Em casos novos, ela acha mais defeitos, não perde nada grave, não acusa à toa e o chamado simples fica no máximo 10% mais lento | Desfazer e manter só a regra da suspeita         | Não                      |
| 4. Ligar um produto real                                             | Cinco chamados já decididos rodam com um clique, e o parecer é comparado com o do QA                                            | Resolver a receita antes de qualquer outra coisa | Sim, acesso              |
| 5. Montar um Acervo pequeno desse produto                            | Uma regra ou um documento muda um veredito ou gera um teste que acha defeito                                                    | Parar de encher                                  | Sim, confirmar as regras |

No Acervo, a ordem é: regras aprovadas, documentos do produto divididos por seção e, por fim, chamados encerrados com decisão registrada, que servem de ideia de teste e nunca de regra. Se o próprio chamado muda uma regra, vale o chamado, e o parecer avisa que a regra ficou velha.

Ficam de fora por agora: mais skills, mais cobranças do programa, trazer todos os chamados antigos e um objetivo só para a procura de bugs. Os 10% são uma régua de medição, e não um teto para a investigação.

## Antes de mudar qualquer coisa

1. Qual dos objetivos acima esta mudança serve?
2. Ela corrige uma causa geral ou só o último defeito perdido?
3. O que ela custa em um chamado simples?
4. Como vamos saber que não ajudou, e o que será desfeito?

## O que ficou em aberto

- Nenhum produto real tem receita. Sem ela a AXIOM não sobe o sistema e não há o que conferir. Falta escolher o primeiro.
- A conferência cobra explicação do que sumiu de uma versão para a outra. Não há medida que diga se essa cobrança ajuda. Ela fica até alguém medir sem ela.
- Apontar a causa provável e o risco da versão ficam fora por enquanto.
