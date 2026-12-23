# Eficácia das provas de API

O comando responde, por regra, se há evidência de que a prova detecta um
defeito sem reprovar uma implementação correta diferente. Ele lê arquivos
declarados e não executa testes.

```sh
qa automation maintenance efficacy REQUEST.json
```

## As três capturas

Congele o plano e gere o relatório de cada execução como no
[guia de captura](automacao-api-captura.md), em ambiente local autorizado e
com dados sintéticos. Use os mesmos testes, escopo e `QA_TEST_REVISION`, um
`QA_DELIVERY` diferente em cada uma e um `QA_RUN` exclusivo.

| Captura    | Implementação                           | Resultado esperado               |
| ---------- | --------------------------------------- | -------------------------------- |
| Correta    | Atende a regra                          | O requisito é comprovado         |
| Defeituosa | Contém o defeito que a prova deve pegar | Falha na comparação do requisito |
| Controle   | Correta, implementada de outra forma    | O requisito é comprovado         |

Prepare o defeito em uma cópia de laboratório. Não altere os fontes do
produto sob investigação.

## Pedido

Os caminhos são relativos à área de QA, exceto `rules` e `requirements`,
relativos à suíte. `current` é a execução usada nas transições.

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "api",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "evidence": [
    { "id": "correta", "plan": "qa/correta-plano.json", "report": "qa/correta.json" },
    { "id": "defeito", "plan": "qa/defeito-plano.json", "report": "qa/defeito.json" },
    { "id": "controle", "plan": "qa/controle-plano.json", "report": "qa/controle.json" }
  ],
  "current": "correta",
  "trials": [
    {
      "requirement": "RES-01-A",
      "correct": "correta",
      "defective": "defeito",
      "control": "controle"
    }
  ]
}
```

Com `under` (`delivery` e `testRevision`) declarado, a captura correta e a
usada nas transições precisam ser dessa entrega.

## Como ler os estados

Cada prova declarada em `trials` recebe um estado e um código em `reason`.

| Estado           | Significado                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `demonstrated`   | A defeituosa falhou na comparação do requisito e o controle passou                          |
| `not-detected`   | A defeituosa passou (`defective-passed`) ou falhou em outro ponto (`failed-outside-effect`) |
| `false-positive` | O controle falhou no requisito (`control-failed`)                                           |
| `pending`        | Falta evidência ou ela não é comparável                                                     |

Motivos de `pending` mais comuns:

- `control-not-informed`, `control-inconclusive`, `control-same-delivery`:
  complete ou refaça o controle.
- `same-delivery`, `scope-differs`, `test-revision-differs`,
  `correct-evidence-not-current`: as execuções não são comparáveis.
- `case-not-planned`, `attempt-interrupted`, `attempt-skipped`,
  `attempts-unreconciled`, `unpaired-attempts`: a execução está incompleta.
- `correct-side-unproven`, `effect-comparison-unconfirmed`: a comparação,
  o critério ou a entidade não foram confirmados.
- `repeated-subject`: o mesmo alvo e campo foi comparado mais de uma vez no
  caso. Use um alvo distinto para cada releitura.
- `stale-requirement`, `unknown-requirement`: revise o arquivo de requisitos.

Na lista `rules`, a regra fica `demonstrated` quando todos os requisitos
obrigatórios foram demonstrados e suas transições observadas. Fica `partial`
quando só parte foi demonstrada, `not-demonstrated` quando há defeito não
detectado ou falso positivo e nada demonstrado, e `pending` nos demais casos.
Uma prova `not-detected` ou `false-positive` anula outra `demonstrated` do
mesmo requisito. O `status` só é `complete` com todas as regras demonstradas
e sem achados.

## ID criado no teste e posição na lista

Um ID gerado pelo sistema muda a cada tentativa e não pode ficar escrito no
requisito. Para provar que o item criado aparece na posição certa de uma lista,
troque `expected` por `"expectedFrom": "entity"`. O valor esperado passa a ser o
ID que a própria tentativa fixou para o apelido `entity`.

```json
{
  "id": "RES-02-PRIMEIRA",
  "rule": "RES-02",
  "revision": "1",
  "operation": "listar",
  "family": "persistence",
  "kind": "effect",
  "condition": "lista filtrada pela massa do teste",
  "step": "readback",
  "stage": "persistence",
  "target": "reservas[0]",
  "field": "id",
  "entity": "reserva-nova",
  "expectedFrom": "entity",
  "case": "reservas.ordem"
}
```

Cada requisito tem exatamente um dos dois: `expected` ou `expectedFrom`. A
posição faz parte do alvo (`reservas[0]`), e o campo comparado é o `id`.

No teste, fixe o ID com `bindEntity` a partir da resposta de criação. A
identidade em `entity` precisa de um campo diferente do comparado e vem de uma
leitura própria do item criado. Aqui o detalhe o chama de `codigo`, e a lista
de `id`. Os clientes são abstrações da suíte.

```ts
import { test } from '../../tools/core/api-capture.ts'
import { reservas } from '../../src/clientes/reservas.ts'

test('A reserva mais nova abre a lista [reservas.ordem]', async ({ request, capture }) => {
  const criada = await capture.phase('preparation', () => reservas.criar(request))
  capture.bindEntity('reserva-nova', criada.codigo)
  try {
    const detalhe = await capture.phase('readback', () => reservas.ler(request, criada.codigo))
    const lista = await capture.phase('readback', () => reservas.listar(request, criada.lote))
    capture.equal({
      criterion: 'RES-02',
      subject: { stage: 'persistence', target: 'reservas[0]', field: 'id' },
      actual: lista[0]?.id,
      expected: criada.codigo,
      entity: { alias: 'reserva-nova', field: 'codigo', actual: detalhe.codigo },
    })
  } finally {
    await capture.phase('cleanup', () => reservas.remover(request, criada.codigo))
  }
})
```

Os dois argumentos `expected` e `bindEntity` recebem o mesmo ID. O texto `"7"` e
o número `7` são diferentes. O pedido de `efficacy` não muda:

```json
{
  "trials": [
    {
      "requirement": "RES-02-PRIMEIRA",
      "correct": "correta",
      "defective": "defeito",
      "control": "controle"
    }
  ]
}
```

As três execuções criam IDs diferentes. A comparação entre correta e
defeituosa considera, em cada tentativa, se o valor lido é o ID fixado nela.

| Situação                                           | Resultado                          |
| -------------------------------------------------- | ---------------------------------- |
| Outro item na posição ou lista vazia               | `failed` (`comparison-failed`)     |
| Comparação em outra posição                        | `missing` (`comparison-not-found`) |
| `expected` fixo no teste ou outro ID               | `doubtful` (`expectation-differs`) |
| Comparação sem `entity` ou com outro apelido       | `doubtful` (`entity-unproven`)     |
| Identidade lida diferente da fixada                | `doubtful` (`entity-mismatch`)     |
| Mesmo apelido com dois IDs na tentativa            | `doubtful` (`entity-inconsistent`) |
| Requisito literal e dinâmico na mesma comparação   | O arquivo de requisitos é recusado |
| `expectedFrom` sem `entity` ou junto de `expected` | O arquivo de requisitos é recusado |

`comparison-not-found`, `expectation-differs` e a falta de `entity` são
apontados quando o teste passou. Se ele falhou fora da comparação do requisito,
o motivo é `stopped-elsewhere`. A recusa de literal e dinâmico juntos vale quando
os apelidos coincidem ou o literal omite `entity`.

Limites desta prova:

- A captura prova que `expected` é igual à identidade fixada na tentativa. Ela
  não prova que o ID foi criado ali. Fixe o ID com a resposta da criação.
- A posição só tem significado em uma lista filtrada pela massa do teste ou
  preparada com ordem conhecida. Outros dados na mesma lista mudam o resultado.

## Transições

Uma transição declara os estados em ordem que uma entidade deve assumir. Ela
é avaliada em cada tentativa planejada do caso na execução `current`. Sem
`targets`, valem as comparações do mesmo alvo, campo e apelido de entidade. O
critério deve ser o código da regra ou o de um requisito dela. Valem os valores
observados, e estados iguais consecutivos contam uma vez.

| Estado         | Significado                                                    |
| -------------- | -------------------------------------------------------------- |
| `observed`     | Todas as tentativas mostraram a sequência exata                |
| `out-of-order` | Há estado, ou alvo no modo por passos, fora de ordem ou a mais |
| `incomplete`   | Falta passo ou confirmação, ou há mais de uma entidade         |
| `not-executed` | Tentativa ausente, ignorada, interrompida ou de outra entrega  |

O primeiro estado também precisa ser observado. Estados de duas tentativas,
dois casos ou duas entidades não são unidos.

### Modo por passos

Use `targets` quando cada passo é lido com um alvo próprio, ou quando dois
estados seguidos iguais vêm de ações diferentes.

```json
{
  "id": "PEDIDO-PASSOS",
  "rule": "PED-01",
  "revision": "1",
  "case": "PED-CASE-01",
  "target": "apos-criar",
  "field": "status",
  "entity": "pedido",
  "sequence": ["aberto", "aberto", "fechado"],
  "targets": ["apos-criar", "apos-editar", "apos-fechar"]
}
```

`targets` traz um alvo por estado, sem nulos nem repetição, e começa pelo valor
de `target`. Cada posição corresponde a uma leitura com estágio `persistence`.
Nada é agrupado: toda leitura desse campo nesses alvos conta. O critério deve
ser o código da regra ou o de um requisito dela no mesmo caso.

Não há crédito quando:

- o alvo ou o valor não é o da posição, ou há leitura a mais (`out-of-order`);
- a comparação falhou, o critério não é aceito, o apelido falta ou difere, há
  identidade não confirmada ou mais de uma (`incomplete`);
- falta um passo, o teste não passou ou a fase de releitura não foi concluída
  (`incomplete`);
- a regra não está no catálogo ou tem outra revisão (`not-executed`).

## Limites

- `demonstrated` cobre somente o defeito fornecido. Não diz que a prova pega
  outros defeitos da mesma regra.
- A ferramenta não confere se a implementação dita defeituosa contém mesmo o
  defeito, nem se o controle é diferente além do rótulo da entrega.
- O relatório não mostra valores observados, esperados ou IDs de entidade.
