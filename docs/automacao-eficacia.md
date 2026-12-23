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
