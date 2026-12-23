# Provas por requisito

`qa automation maintenance proofs PEDIDO.json` informa quais provas exigidas pelas regras a
execução atual confirma e, havendo referência, o que se perdeu desde ela. Um teste verde que
compara menos do que antes é bloqueado. O comando só lê arquivos: não executa testes, não grava
nada e nunca concede aceite (`acceptance` é sempre `not-granted`).

## requisitos.json

Fica no projeto da suíte e é escrito pelo autor dos testes.

```json
{
  "schema": 1,
  "author": "Ana",
  "operations": [
    {
      "id": "cancelar",
      "endpoint": "POST /reservas/{id}/cancelar",
      "clients": ["src/clientes/reservas/cancelar.ts"]
    }
  ],
  "requirements": [
    {
      "id": "RES-01-A",
      "rule": "RES-01",
      "revision": "3",
      "operation": "cancelar",
      "family": "persistence",
      "kind": "effect",
      "condition": "reserva paga",
      "step": "readback",
      "stage": "persistence",
      "target": "reserva",
      "field": "status",
      "entity": "reserva",
      "expected": "cancelada",
      "times": 1,
      "mandatory": true,
      "case": "RES-01-ESTOQUE",
      "criterion": "RES-01",
      "protects": "estoque-nao-devolvido"
    }
  ],
  "transitions": [
    {
      "id": "RES-01-T",
      "rule": "RES-01",
      "revision": "3",
      "case": "RES-01-ESTOQUE",
      "target": "reserva",
      "field": "status",
      "entity": "reserva",
      "sequence": ["paga", "cancelada"]
    }
  ]
}
```

| Campo                         | Significado                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `schema`, `author`            | Versão `1` e quem escreveu os requisitos                                       |
| `operations[].id`             | Nome usado em `requirements[].operation`                                       |
| `operations[].endpoint`       | Método e caminho, como `GET /caminho`                                          |
| `operations[].clients`        | Arquivos cliente da suíte (opcional)                                           |
| `requirements[].id`           | Identificador único do requisito                                               |
| `rule`, `revision`            | Código da regra no catálogo e revisão da fonte considerada                     |
| `operation`, `family`, `kind` | Operação, família de risco e `field` ou `effect`                               |
| `condition`                   | Situação em que a prova é devida                                               |
| `step`                        | `preparation`, `action`, `readback` ou `cleanup`                               |
| `stage`, `target`, `field`    | `request`, `api` ou `persistence`, alvo e campo comparados                     |
| `entity`                      | Apelido da entidade cuja identidade a captura confirma (opcional)              |
| `expected`                    | Texto, número, booleano ou nulo. O tipo conta e o valor nunca sai no relatório |
| `times`                       | Mínimo de comparações confirmadas por tentativa (1 a 200, padrão 1)            |
| `mandatory`                   | Padrão `true`                                                                  |
| `case`, `criterion`           | Caso que prova e rótulo da captura (padrão: o código da regra)                 |
| `protects`                    | Nome da regressão protegida (opcional)                                         |

Em `transitions`, `id`, `rule`, `revision`, `case`, `target`, `field` e `entity` têm o mesmo
sentido. `sequence` lista ao menos dois estados, sem repetir o mesmo em seguida. O comando
`proofs` não avalia transições.

## aprovacoes.json

Fica fora da suíte, sob controle de quem revisa.

```json
{
  "schema": 1,
  "approvals": [
    {
      "requirement": "RES-01-A",
      "kind": "removed",
      "reviewer": "Bia",
      "reason": "A regra deixou de exigir esta leitura",
      "revision": "4"
    }
  ]
}
```

`requirement` é o ID na referência. `kind` é `removed` (perda), `weakened` (enfraquecimento) ou
`changed` (mudança). A aprovação vale quando `reviewer` difere dos autores dos dois conjuntos,
sem considerar maiúsculas, acentos ou espaços nas pontas, e quando `revision` é a revisão atual
da regra no catálogo. Se a regra saiu do catálogo, a revisão precisa diferir da registrada no
requisito da referência. Uma aprovação recusada ou sem uso aparece em `findings`.

## Pedido

```json
{
  "schema": 1,
  "project": "suite",
  "profile": "api",
  "rules": "docs/regras.json",
  "requirements": "docs/requisitos.json",
  "under": { "delivery": "v2", "testRevision": "suite-2" },
  "evidence": [
    { "id": "anterior", "plan": "qa/plano-1.json", "report": "qa/relatorio-1.json" },
    { "id": "atual", "plan": "qa/plano-2.json", "report": "qa/relatorio-2.json" }
  ],
  "current": "atual",
  "baseline": { "evidence": "anterior", "requirements": "qa/requisitos-anterior.json" },
  "approvals": "qa/aprovacoes.json"
}
```

`rules` e `requirements` são relativos ao projeto. Os demais caminhos são relativos à pasta de
QA. Uma evidência também pode ser uma conversão salva (`{ "id": "x", "normalized": "..." }`).
Sem `under`, a atualidade da execução não é declarada e o resultado fica em revisão.

## Como ler os estados

`proofs` mostra cada requisito atual como `proven`, `failed`, `missing`, `doubtful` ou
`not-executed`, com um código de motivo. `comparison` compara a referência com o atual. Uma
prova é identificada por regra, operação, condição, etapa, estágio, alvo, campo, entidade e
valor esperado. Renomear o requisito ou mover o caso não muda a prova (`carriedBy`).

| Estado      | Significado                                                       |
| ----------- | ----------------------------------------------------------------- |
| `preserved` | A mesma prova, com ao menos as mesmas comparações                 |
| `added`     | Prova nova                                                        |
| `lost`      | Sem correspondente, ou comparação obrigatória ausente da execução |
| `weakened`  | Menos comparações, sem entidade ou obrigatória que virou opcional |
| `changed`   | Outro valor esperado ou outra entidade no mesmo ponto             |
| `review`    | Há correspondente, mas uma das execuções não confirma a prova     |
| `approved`  | Perda, enfraquecimento ou mudança com aprovação válida            |

O `status` é `blocked` quando uma prova obrigatória da referência fica `lost`, `weakened` ou
`changed` sem aprovação. É `review` quando há dúvida: prova obrigatória não confirmada, mudança
em revisão, perda de prova opcional, achado, regra sem requisito ou execução ausente ou que não
é a atual. Nos demais casos é `complete`, o que não significa aceite.

O achado `undeclared-proof-reduced` avisa que há menos comparações confirmadas, sem requisito
que as declare, do que na referência. Declare-as como requisito se forem necessárias.

## Limites

- O relatório confere o que a captura registrou. Não demonstra que o valor esperado está certo
  nem que a prova detecta um defeito.
- Comparações feitas fora da captura são invisíveis.
- Requisitos iguais do mesmo caso e critério leem as mesmas comparações, que contam uma só vez.
- A contagem sem requisito considera apenas tentativas aprovadas e usa o menor número de cada
  caso entre as repetições.
- Uma troca de condição ou etapa sem outro requisito no ponto de origem aparece como perda mais
  prova nova.
