# Termômetro determinístico de resultado · descartado

## Hipótese e meta

Casos sintéticos fixos, sem modelo de IA, mostrariam qual entrega piorou o que a ferramenta acerta, além do que a suíte já responde. Ele só ficaria se acusasse pioras que a suíte deixa passar, sem acusar mudanças neutras. O código avaliado está no commit `1d2e1fc`, do PR 135 (83 casos: busca guiada, fraquezas no código, pistas de lentidão, veredito de desempenho e travas de segurança).

## Números do autor

- Busca: 23 de 60 defeitos achados em 10 sementes, sem alarme falso em 30. Nas outras áreas, 36 de 36 defeitos e 1 alarme falso em 38 casos corretos.
- Três pioras plantadas apareceram no caso certo. A suíte também falhou em duas (pista de consulta em loop e mínimo de pares do veredito). Só a busca que olha menos combinações passou nos testes relacionados, e o termômetro deu “Misto”, com um caso de 7 para 6 sementes e outro de 3 para 5.
- Uma mudança neutra deu “Igual” e duas execuções do mesmo commit deram a mesma saída, em 1 a 4 s.

## Números da revisão independente

- Com mutações novas, a suíte direcionada pegou 5 de 5 na busca e 5 de 5 no veredito.
- Trocar só o nome das sementes, sem mudar o produto, moveu o total da busca entre 21 e 29 de 60 e sempre deu “Misto”.
- A referência versionada pode mostrar “Igual” depois de uma piora e gera conflito entre branches.
- Em fraquezas no código e pistas de lentidão havia lacunas reais de teste.

## Decisão

Reprovado. O sinal da busca é quase todo ruído e nas demais áreas um teste comum, que bloqueia, é o remédio melhor. O código saiu inteiro, e as lacunas viraram testes nos módulos (HTML inserido na página, consulta dentro de `for`, relacionamento EAGER e a escolha da próxima amostra da busca). A regra de [medir antes de consolidar](../../docs/governanca/experimentos.md) fica.

## Para uma nova tentativa

A busca acha cerca de 23 de 60 com 40 execuções divididas entre 9 jornadas sintéticas. É uma pista para estudar o orçamento e a ordem das tentativas, não um número de qualidade. Uma nova medição precisaria separar o efeito da mudança da variação entre sementes.
