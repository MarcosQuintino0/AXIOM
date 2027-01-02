# Investigar: objetivos e o que foi decidido

Este texto guarda o que foi combinado em 2027-01-01 entre o dono do projeto e quem constrói, antes de montar a versão com três skills. O uso do botão está no [guia](axiom-investigar.md). O desenho técnico está na [decisão](arquitetura/decisoes/2027-01-01-investigacao-livre.md).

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
- **Quebra pequena não reprova sozinha.** Ela vira "aprovado com ressalva". Reprova quando o pedido não foi atendido, o uso comum parou, um dado se perdeu ou ficou errado, ou alguém viu ou fez o que não podia.
- **O Acervo é consultado quando a IA precisa.** Há um índice curto, e ela abre só o que interessa. Regra vencida aparece marcada, sem valor. Todo defeito cita a regra ou diz que não há regra escrita. O próprio pedido também vale como regra.
- **A memória só acrescenta teste.** Ela guarda passos, nunca "testado, sem defeito", e entra depois da investigação própria da IA. Os defeitos já provados em outras investigações ficam junto dos chamados antigos, para a IA consultar quando quiser. O que passou não aparece.
- **O programa não sabe a resposta certa.** Ele roda os testes nas duas versões, grava o que aconteceu e recusa o que o parecer diz sem ter testado. A IA decide o que é certo, com o chamado, o Acervo e o código, e uma pessoa lê o parecer.
- **Nenhum teto de tempo, ações ou custo, e nenhuma pergunta no meio.** Dúvida vira a melhor escolha e um registro no parecer.
- **Nada de regra nova para cada defeito perdido.** Corrige-se a causa geral.
- **Dados antigos.** Uma entrega pode funcionar com registro novo e quebrar os que já existiam. O teste precisa poder criar na versão anterior e abrir na entregue.

## O que ficou em aberto

- Nenhum produto real tem receita. Sem ela a AXIOM não sobe o sistema e não há o que conferir. Falta escolher o primeiro.
- A conferência cobra explicação do que sumiu de uma versão para a outra. Não há medida que diga se essa cobrança ajuda. Ela fica até alguém medir sem ela.
- Apontar a causa provável e o risco da versão ficam fora por enquanto.
