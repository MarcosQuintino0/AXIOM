# Piloto de testes de mutação

O StrykerJS aplica uma alteração pequena de cada vez em uma cópia temporária do código. Um mutante é considerado morto quando os testes passam no original e falham com a alteração. Um sobrevivente mostra onde vale investigar o contrato, os testes e a própria alteração.

## Executar

Use Node 24.11 ou posterior da série 24, npm e as dependências de desenvolvimento instaladas com `npm ci`. No diretório do projeto, execute uma rodada por vez.

| Comando | Seleção |
| --- | --- |
| `npm run test:mutation` | Piloto com os testes adicionais de comportamento |
| `npm run test:mutation -- --baseline` | Referência com os dois arquivos de teste originais |

Na execução periódica use `npm run test:mutation` e retenha `artifacts/mutation/pilot/` como artefato. Use a referência apenas quando precisar comparar as duas seleções na mesma revisão. Ela lê os testes originais presentes no checkout. Para repetir uma medição histórica, use a revisão e o lockfile daquela medição.

O [executor](../../scripts/mutation/run.ts) usa um trabalhador do Stryker, o executor de comandos e `node:test` sem isolamento por arquivo. Em cada mutação o Node inicia um processo e executa toda a seleção. O Stryker exibe o comando inteiro como um teste. Confira os casos individuais na execução direta.

```sh
node --import tsx --test --test-isolation=none tests/unit/policy.test.ts tests/unit/form-signals.test.ts tests/unit/mutation-behavior.test.ts
```

A execução inicial tem limite de um minuto. O limite de cada mutante inclui 4 segundos adicionais e um fator de 1,5 sobre a duração observada. O piloto usa dados sintéticos, sem abrir o navegador ou acessar serviços. O Stryker trabalha em uma cópia temporária e está configurado para limpá-la ao terminar.

## Escopo e leitura

| Alvo completo | Comportamento observado | Referência para calibrar |
| --- | --- | --- |
| [Política de missão](../../src/core/policy.ts) | Pré-condições da execução local, orçamento e valores padrão | 90% no arquivo crítico |
| [Sinais de formulário](../../src/tools/form-signals.ts) | Contraste, clique, recorte e acesso pelo teclado | 80% |
| Amostra combinada | Soma dos mutantes mortos dividida pela soma dos gerados | 80% |

Em `artifacts/mutation/pilot/` e `artifacts/mutation/baseline/`, consulte os três arquivos da rodada.

- `summary.json` registra seleção, duração, contagens e resultado de calibração por arquivo e no total.
- `mutation.json` preserva localização, operador, substituição, estado e saída disponível de cada mutante.
- `mutation.html` permite navegar pelos trechos alterados.

O [resumo](../../scripts/mutation/summary.ts) divide apenas os mortos por todos os mutantes gerados. Preserva sobreviventes, casos sem cobertura informada, tempos excedidos e demais estados no denominador. O cálculo da meta usa as contagens antes do arredondamento. Um equivalente identificado por revisão manual continua na taxa bruta como sobrevivente. A comparação é válida quando os arquivos, os operadores e as substituições dos mutantes coincidem.

O executor de comandos avalia o código de saída do processo. Uma falha de infraestrutura também pode provocar saída diferente de zero. Revise a causa das mortes relevantes em `mutation.json`. A análise de cobertura está desligada nesse executor. Um valor zero em `noCoverage` não comprova que cada linha foi exercitada.

As metas servem para calibração. Uma pontuação abaixo delas pede análise e não bloqueia por si só. Falha de execução inicial, alvo ausente ou inesperado, tempo excedido ou estado não classificado interrompem a validação com erro. Não trate um relatório anterior como resultado de uma execução interrompida.

## Evoluir o ensaio

1. Consulte a [medição inicial](../../evals/results/mutacao.md) e escolha uma regra observável. Registre a seleção de produção e os testes que a cobrem.
2. Mantenha os mesmos alvos ao comparar a referência com a proposta. Para incluir um arquivo, atualize os alvos e os testes no executor.
3. Reproduza cada sobrevivente distinguível com um exemplo sintético e uma expectativa derivada da regra. Não fixe detalhes internos só para elevar a pontuação.
4. Revise equivalências dentro do contrato tipado, confirme eventuais perdas e preserve os denominadores. Repita em outros módulos antes de propor uma meta obrigatória para o projeto.
