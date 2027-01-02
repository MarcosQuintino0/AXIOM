# A IA escolhe onde aprofundar

Referência: `5308f4a6`. O plano foi escrito no laboratório privado (campanha QA40) antes de medir, e este registro saiu depois, o que foge da ordem da [política](../../docs/governanca/experimentos.md). Nenhum limite de rodadas ou tokens foi fixado antes.

## Pergunta

Se a IA decidir, por lugar que a mudança alcança, entre o uso comum e o teste a fundo, e explicar por quê, ela acha mais defeitos sem encarecer o chamado simples?

Meta: achar mais defeitos novos, não perder nenhum grave que a referência acha, não acusar à toa e deixar o caso simples no máximo 10% mais lento.

## Medição

Nove entregas novas em três produtos de laboratório, feitas por agentes isolados, com gabarito lacrado. Três versões congeladas antes de alguém ver os casos: a referência, a escolha sem exemplos e a escolha com quatro exemplos. O juiz não sabia de quem era cada parecer. Cinco entregas com defeito rodaram de novo, o que dá 15 corridas por versão, e os totais somam as repetições.

| Versão                    | Graves achados | Leves achados | Acusações falsas | Tempo médio | Custo médio |
| ------------------------- | -------------- | ------------- | ---------------- | ----------- | ----------- |
| Referência                | 22 de 26       | 19 de 33      | 5                | 5,2 min     | US$ 0,69    |
| Com a escolha             | 21 de 26       | 20 de 33      | 4                | 5,0 min     | US$ 0,72    |
| Com a escolha e exemplos  | 24 de 26       | 20 de 33      | 3                | 5,1 min     | US$ 0,74    |

Na primeira corrida das nove, a versão com exemplos acertou oito vereditos, achou 11 de 12 graves e 11 de 16 leves e não acusou nada falso. A IA sozinha acertou oito, achou 12 de 12 e 15 de 16, fez seis acusações falsas e levou 7,4 min por entrega, contra 5,1.

Em onze chamados já conhecidos, só para ver perda, as três versões acharam os nove graves. Nos leves, a referência foi uma versão um pouco mais antiga: cinco, cinco e oito de 15.

Corridas descartadas sem leitura: as de uma versão que a revisão do código mandou trocar, antes de alguém ver os casos, e sete interrompidas por falta de memória nos servidores. O código integrado difere da versão medida em uma frase do guia, uma mensagem e textos do parecer.

## Decisão

- A escolha sem exemplos não achou mais defeitos.
- Com exemplos, o ganho nos graves vem de um caso só, a disputa do mesmo horário: três de três corridas, contra uma de três na referência.
- A meta foi atingida em parte. Houve três acusações falsas e uma ressalva em entrega boa.
- Em 2027-01-02 o dono decidiu integrar a versão com exemplos, por ser a melhor até aqui. A próxima pergunta é por que a IA sozinha acha mais defeitos leves.

- Uma auditoria posterior, cega, reviu 11 acusações da IA sozinha dadas como falsas em 20 chamados: três eram falsas, uma era defeito e sete eram discutíveis. Acusar menos à toa não é vantagem comprovada.

Limites: produtos de laboratório, quatro das nove entregas com uma corrida só, gravidade dada por um juiz que só leu o código. Nenhum produto real foi medido.
