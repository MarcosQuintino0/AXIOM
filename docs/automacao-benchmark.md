# Desempenho e qualificação da suíte de API

O comando compara perfis de execução (`workers` e `fullyParallel`) a partir de
relatórios que você já gerou. Ele só lê arquivos: não executa testes, não
altera a suíte e não concede aceite.

```sh
qa automation maintenance benchmark pedido.json
```

| `purpose`       | Para que serve                                                               |
| --------------- | ---------------------------------------------------------------------------- |
| `diagnostic`    | Medir tempos, gargalos e instabilidade. Aceita poucos pares                  |
| `qualification` | Também julga qualidade, protocolo e ganho de cada perfil contra a referência |

## Como produzir os arquivos

Gere um relatório e uma captura por projeto. O Playwright informa o tempo do
conjunto. Se outro projeto participar, seu tempo pode simular um ganho. A
qualificação fica pendente em execuções mistas ou com resultado esperado
diferente de aprovação. O limite de ganho usa o intervalo sem arredondamento.

1. Use o reporter JSON nativo do Playwright. Todo título de teste termina em
   `[ID]`, como no [guia de captura](automacao-api-captura.md).
2. Na mesma execução, gere a captura de API. Congele o plano antes de rodar.
   `QA_ENVIRONMENT`, `product` e `QA_DELIVERY` precisam ser iguais a
   `environment`, `product` e `version` do laboratório. Use um `QA_RUN` por
   execução.
3. Para cada par, rode a referência e o perfil em sequência, no mesmo executor.
   Inverta a ordem a cada par: A/B, B/A, A/B. A ferramenta lê a ordem real em
   `stats.startTime`.

Em Bash, uma execução do par 1 com quatro workers fica assim:

```sh
QA_RUN=p01-b QA_API_CAPTURE_REPORT=saida/p01-b-captura.json \
PLAYWRIGHT_JSON_OUTPUT_NAME=saida/p01-b.json \
npx playwright test --workers=4 --fully-parallel
```

Mantenha os reporters na configuração da suíte, porque `--reporter` substitui
a lista. Copie os arquivos para a área de QA. Os caminhos do pedido são
relativos a ela, terminam em `.json`, têm até 16 MiB e não ficam em `.qa/`.

## Pedido mínimo de diagnóstico

```json
{
  "schema": 1,
  "purpose": "diagnostic",
  "laboratories": [
    {
      "id": "pedidos-local",
      "product": "pedidos",
      "version": "v1",
      "environment": "local",
      "capacity": { "cores": 8, "maxWorkers": 6 },
      "reference": "serial",
      "profiles": [
        { "id": "serial", "workers": 1, "fullyParallel": false },
        { "id": "quatro", "workers": 4, "fullyParallel": true }
      ],
      "runs": [
        {
          "id": "p01-a",
          "profile": "serial",
          "pair": 1,
          "executor": { "id": "maquina-1", "kind": "local" },
          "playwright": "saida/p01-a.json"
        },
        {
          "id": "p01-b",
          "profile": "quatro",
          "pair": 1,
          "executor": { "id": "maquina-1", "kind": "local" },
          "playwright": "saida/p01-b.json"
        }
      ]
    }
  ]
}
```

## Campos opcionais

Em cada item de `runs`:

| Campo                              | Conteúdo                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `warmup`                           | `true` tira a execução das estatísticas                                                       |
| `plan` e `report`, ou `normalized` | Captura de API da mesma execução. Obrigatória para qualificar                                 |
| `job`                              | `setup`, `runner` e `artifacts` em ms, `calls`, `cpuMs`, `peakMemoryMb`, `tokens`             |
| `phases`                           | `preparation`, `transport`, `readback` e `cleanup` em ms, somados na execução                 |
| `residue`                          | `{ "checked": 40, "remaining": 0 }`, da conferência independente dos recursos após a execução |

Informe só o que foi medido. Um dado ausente aparece como `null` no relatório,
nunca como zero. A ferramenta não calcula valor em dinheiro.

Em cada laboratório:

| Campo                                          | Conteúdo                                                                         |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `nativeProject`                                | Projeto Playwright analisado. O padrão é `""`, sem nome                          |
| `capacity.memoryMb`, `capacity.workerMemoryMb` | Memória do ambiente e consumo medido por worker. Juntos limitam a sugestão       |
| `history`                                      | Caminhos de relatórios Playwright anteriores da mesma suíte                      |
| `groups`                                       | `{ "id": "estoque", "cases": ["PED-01", "PED-02"] }`: casos que não rodam juntos |
| `controls`                                     | Outras entregas corretas, que todos os casos devem aceitar                       |
| `defects`                                      | Entregas com defeito intencional e a comparação que deve pegá-lo                 |

```json
{
  "controls": [
    {
      "id": "outra-correta",
      "profile": "quatro",
      "plan": "saida/controle-plano.json",
      "report": "saida/controle.json"
    }
  ],
  "defects": [
    {
      "id": "estoque-nao-volta",
      "profile": "quatro",
      "case": "PED-01",
      "criterion": "pedido.cancelar.estoque",
      "subject": { "stage": "persistence", "target": "pedido", "field": "estoque" },
      "plan": "saida/defeito-plano.json",
      "report": "saida/defeito.json"
    }
  ]
}
```

O controle e o defeito usam a mesma revisão de testes, o mesmo escopo e um
`QA_DELIVERY` diferente de `version`. Também diferem entre si: a mesma entrega
não pode ser controle e defeito no laboratório. Prepare-os em cópia de
laboratório.

Para o exemplo acima, gere uma entrega para cada papel, cada uma com seu
`QA_RUN`:

```sh
QA_DELIVERY=outra-correta QA_RUN=controle-1 \
QA_API_CAPTURE_REPORT=saida/controle.json npx playwright test --workers=4 --fully-parallel

QA_DELIVERY=estoque-nao-volta QA_RUN=defeito-1 \
QA_API_CAPTURE_REPORT=saida/defeito.json npx playwright test --workers=4 --fully-parallel
```

Os planos `controle-plano.json` e `defeito-plano.json` declaram o mesmo
`delivery` usado em cada execução (`outra-correta` e `estoque-nao-volta`).

Na raiz do pedido, `coverage` lista os `id` dos laboratórios que a
qualificação precisa cobrir. Um laboratório listado e ausente mantém o
resultado pendente.

## Exemplo completo

O gerador cria um pedido de qualificação com dois produtos fictícios, dez
pares, controle e defeito. Escolha uma pasta nova, porque ele não substitui
arquivos.

```sh
node --import tsx examples/automation-benchmark/generate.ts PASTA_NOVA
node src/cli.mjs --root PASTA_NOVA automation maintenance benchmark pedido.json
```

Os tempos são inventados e o executor é `synthetic`. Por isso o resultado é
`pending`, com `executor-synthetic` no protocolo.

## Como ler o desempenho

| Campo do relatório           | Significado                                                                                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `performance.profiles`       | Mediana e p95 da duração, uso dos workers, fases e custo do job. Com menos de 20 amostras, o p95 é o máximo |
| `performance.comparisons`    | Ganho de cada par, com intervalo de 95% da mediana a partir de seis pares, e mudança de tempo por caso      |
| `performance.bottlenecks`    | Os cinco casos mais demorados de cada perfil                                                                |
| `performance.unstable`       | Casos que mudaram entre tentativas (`retry`) ou entre execuções (`between-runs`)                            |
| `performance.infrastructure` | Falhas do executor, tempo esgotado, preparação e limpeza                                                    |
| `distribution`               | Sugestão de divisão por worker, dos casos mais longos para os mais curtos                                   |
| `adaptive`                   | Sugestão de `workers` e `fullyParallel` dentro da capacidade                                                |

Um caso só aparece como `regressed` quando o intervalo inteiro indica piora e
a mediana piora pelo menos 20% e 50 ms. Com menos de seis pares fica
`insufficient`.

`distribution` e `adaptive` são estimativas. Não incluem a abertura dos
workers nem a disputa por recursos. Meça o perfil sugerido antes de adotá-lo.

## Como ler a qualificação

Cada perfil é julgado contra a referência, em cada laboratório.

| Critério      | O que precisa ser verdade                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `evidence`    | Relatório e captura concordam, todos os casos passaram, sem instabilidade e sem execução fora dos pares |
| `equivalence` | Mesmos casos, fases, comparações, esperados e identidades nos dois lados, lidos das capturas            |
| `controls`    | Pelo menos uma outra entrega correta, com as mesmas fases e sem falso positivo                          |
| `residue`     | Recursos conferidos em cada execução, sem sobra e com limpeza concluída                                 |
| `defects`     | Pelo menos um defeito, pego pela comparação declarada. Falha na preparação não conta                    |
| `protocol`    | Dez pares, ordem alternada, sem sobreposição, mesmo executor em cada par e nenhum executor `synthetic`  |
| `gain`        | Todo o intervalo do ganho em pelo menos 20%. Só é julgado depois dos outros critérios                   |

As fases (`preparation`, `transport`, `readback`, `cleanup` e `runner`, quando
usada) precisam ter os mesmos nomes, o mesmo estado e o mesmo número de
ocorrências em cada caso, entre a referência e o perfil e entre a base e o
controle. Tempos e ordem não contam. Retirar a releitura impede a qualificação,
mesmo que as leituras continuem conferindo.

### Identidade

O ID de um recurso pode mudar entre execuções. Um esperado diferente, texto ou
número, só é aceito quando é o ID ligado ao mesmo apelido por `bindEntity` nos
dois lados e está em um campo de identidade:

- o próprio campo ligado por `bindEntity`;
- `id`, com qualquer caixa;
- um nome terminado em `Id` ou `ID` depois de letra minúscula ou dígito, como
  `reservaId` e `clienteID`;
- um nome terminado em `_id` ou `-id`, com qualquer caixa;
- um caminho terminado em `.id` ou `.id (rótulo)`, como `itens.0.id` e
  `itens.1.id (10)`, somente quando a própria comparação leva `entity` com o
  campo `id` e o esperado é o ID ligado.

`paid`, `valid` e `void` não são campos de identidade. Um valor que varia sem
ligação observável, mesmo um UUID, continua impedindo a qualificação.

A relação vale nos dois sentidos. Se, em um campo de identidade, o esperado é o
ID de um apelido em uma execução, na outra precisa ser o ID do mesmo apelido,
mesmo que os dois literais sejam iguais. Um apelido ligado a IDs ou campos
diferentes na mesma tentativa é ambíguo e impede a prova. Dois apelidos com o
mesmo ID em só uma das execuções também impedem. Use IDs sintéticos distintos
para cada entidade.

Para um item aninhado, ligue o ID dele e informe-o na comparação:

```ts
capture.bindEntity('item', created.itens[0].id)
const saved = await capture.phase('readback', () => orders.get(request, created.id))
capture.equal({
  criterion: 'pedido.itens.identidade',
  subject: { stage: 'persistence', target: 'pedido', field: 'itens.0.id' },
  actual: saved.itens[0].id,
  expected: created.itens[0].id,
  entity: { alias: 'item', field: 'id', actual: saved.itens[0].id },
})
```

`entity.field` é `id` e `subject.field` é o caminho completo. A captura recusa
os dois iguais, porque a ligação já confere esse campo.

Leituras repetidas do mesmo critério e campo são comparadas na ordem em que
aconteceram.

| `status`              | Significado                                                          |
| --------------------- | -------------------------------------------------------------------- |
| `evidence-sufficient` | Todos os critérios foram atendidos, em pelo menos dois produtos      |
| `rejected`            | Algum critério foi contrariado pela evidência em um dos laboratórios |
| `pending`             | Falta evidência ou o intervalo não permite concluir. Veja `reasons`  |
| `diagnostic`          | O pedido só mediu, sem julgar                                        |

`acceptance` é sempre `not-granted`. Uma pessoa decide com base no relatório.

## Escopo, tentativas e defeitos

Todas as capturas (referência, perfis, controles e defeitos) usam o mesmo escopo
completo da referência: `organization`, `product`, `environment`, `project` e
`testRevision`. O `profile` do escopo é sempre `api`. O que muda entre elas é o
`run`, único por execução, e a entrega (`delivery`) nos controles e defeitos.

Cada tentativa planejada em `expected` deve aparecer exatamente uma vez na
captura. Um retry só vale se constar no plano, com o seu número em `retry`.
Tentativa ausente, repetida ou fora do plano deixa a evidência pendente. Ela não
ameniza um resultado ruim: um controle reprovado continua `false-positive` e um
defeito que passou continua `not-detected`.

Um defeito só conta quando a comparação que falhou ocupa a mesma posição, na
sequência de leituras do caso, da comparação que passou na entrega correta, com
o mesmo critério, assunto e ligação de entidade, e as leituras anteriores
também conferem.

Um defeito pode não chegar às fases posteriores à falha, mas não pode ter fases
a mais. Se a entrega correta faz releitura, uma falha de persistência precisa de
pelo menos uma. Quando a falha é na última comparação do caso, precisa de todas.

Se uma entrega for usada como controle e como defeito no mesmo laboratório, os
dois ficam pendentes, ainda que os runs ou os perfis sejam diferentes.

Plano de captura da execução `p01-b`, com dois casos e sem retry:

```json
{
  "schema": 1,
  "scope": {
    "organization": "laboratorio",
    "product": "pedidos",
    "environment": "local",
    "project": "pedidos-api",
    "profile": "api",
    "testRevision": "suite-1"
  },
  "delivery": "v1",
  "expected": [
    { "run": "p01-b", "caseId": "PED-01", "repeat": 0, "retry": 0 },
    { "run": "p01-b", "caseId": "PED-02", "repeat": 0, "retry": 0 }
  ]
}
```

Para qualificar, rode com `--retries=0`. O Playwright só repete um caso depois de
uma falha, e uma falha na entrega correta já impede a qualificação.

| Código                                        | O que fazer                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------- |
| `capture-scope-differs`, `scope-differs`      | Gerar a captura com o mesmo escopo da referência                          |
| `test-revision-differs`                       | Rodar todas as capturas com a mesma revisão de testes                     |
| `planned-attempt-missing`, `attempts-missing` | Conferir por que a tentativa não rodou ou corrigir o plano antes de rodar |
| `attempt-repeated`                            | Declarar e capturar cada tentativa uma única vez                          |
| `attempt-unplanned`, `retry-unplanned`        | Planejar a tentativa ou desligar o retry e rodar de novo                  |
| `capture-run-repeated`, `run-repeated`        | Usar um `QA_RUN` por execução                                             |
| `same-delivery`                               | Usar no controle ou defeito uma entrega diferente de `version`            |
| `baseline-missing`, `baseline-unproven`       | Capturar a entrega correta no mesmo perfil, com a mesma comparação        |
| `delivery-role-conflict`                      | Usar entregas diferentes para controle e defeito                          |
| `phases-differ`                               | Conferir as fases de cada caso e restaurar a que foi retirada ou incluída |
| `effect-comparison-unconfirmed`               | Corrigir a falha anterior à comparação declarada e repetir o defeito      |

Não edite o plano depois de ver o resultado. Rode de novo.

## Painel em HTML

`renderBenchmark(report)`, exportada por
`src/modules/automation/maintenance/benchmark/index.ts`, devolve uma página
única, sem script nem acesso à rede. Quem chama decide onde gravar.

## Limites

- `executor`, `job`, `phases` e `residue` são declarações suas. A ferramenta
  não consegue confirmar que uma execução dita `local` aconteceu.
- A ferramenta não confere se a entrega com defeito contém o defeito, nem se o
  controle é diferente além do rótulo da entrega.
- As fases são comparadas entre capturas. Uma fase retirada ao mesmo tempo da
  referência e do perfil não é percebida.
- A identidade só é reconhecida pelo que as comparações da tentativa declaram em
  `entity`. A ferramenta não infere que um valor é um ID pelo formato.
- O conflito entre controle e defeito é conferido dentro de cada laboratório,
  não entre laboratórios.
- Uma captura ilegível ou inválida encerra o comando com erro. Evidência fraca
  aparece em `issues` da execução.
- O relatório mostra IDs de casos e rótulos do pedido. Não mostra valores
  observados, esperados, IDs de recursos nem mensagens de erro.
