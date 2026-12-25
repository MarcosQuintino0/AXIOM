# 2026-12-25-automacao-tela · Automação de tela provada por sabotagem

Estado · Aceita · 2026-12-25

## Contexto

A automação de API já tinha fluxo próprio. Para telas, faltava uma forma de criar uma suíte completa em qualquer sistema. O maior risco é o agente ler a tela ou o código, supor que o comportamento atual é o correto e congelar um defeito em um teste verde. O segundo é entregar testes que passam mesmo com o sistema quebrado.

Alternativas descartadas:

- Só orientar pela skill. Uma instrução não impede um esperado inventado nem mostra se o teste acusa algo.
- Alterar o código do produto para medir a força dos testes. O produto é somente leitura e muitas vezes o código nem está disponível.
- Gerar os testes por modelo fixo. Não serve para telas de sistemas diferentes e produz código repetido.

## Decisão

- A skill `qa-automatizar-tela` é separada da de API, na mesma área.
- `plano.json` liga cada caso a uma regra e cada regra a um trecho literal de uma fonte. Tela, código e resposta da API não são fontes. O que não tem regra vira pergunta.
- `qa automation web check` confere essas ligações e a escrita dos testes.
- `qa automation web prove` roda a suíte três vezes e simula defeitos na rede do navegador da própria suíte. O erro simulado é derivado das chamadas gravadas, sem configuração por sistema.
- A suíte criada é independente do kit para rodar.
- A revisão final é pedida pela função do agente, sem nome de modelo.

## Consequências

Interface opcional, com impacto MINOR. As suítes de tela e de API existentes não mudam. A prova custa várias execuções da suíte e por isso só é exigida na entrega. Ela não alcança erros que existem só no desenho da tela, o que mantém a revisão necessária. A decisão deve ser revista se uma avaliação cega mostrar defeito congelado, falso positivo ou custo maior que o ganho. Os números ficam no [EXP-0067](../../../evals/experiments/EXP-0067.md).
