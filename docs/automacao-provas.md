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
| `critical`                    | `true` exige decisão explícita para qualquer mudança da prova (opcional)       |
| `expectedFrom`                | `entity`, no lugar de `expected`: [valor dinâmico](automacao-eficacia.md)      |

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

### Provas críticas

Marque com `"critical": true` o requisito cujo valor esperado não pode ser trocado em silêncio. A
marca vale a partir da referência: **sem referência, não há com o que comparar** e a troca não é
percebida. Em uma prova crítica da referência:

- perda, enfraquecimento ou mudança sem aprovação deixa o `status` em `blocked`, mesmo com
  `mandatory: false`, e a mudança traz `critical: true`;
- o requisito que mantém o ID e o ponto, mas passa a exigir outro valor ou entidade, conta como
  mudança, ainda que outro requisito continue exigindo o valor antigo;
- também é mudança quando nenhum requisito atual exige a mesma prova no mesmo caso, e o caso
  passa a exigir no mesmo ponto outro valor ou entidade que não exigia na referência, mesmo com
  outro ID ou com os casos permutados;
- o requisito atual que reescreveu uma prova crítica fica reservado para ela e não sustenta outra
  prova da referência;
- se a prova estava confirmada e a execução atual, aprovada no caso, deixa de compará-la como
  exigido, o resultado é `changed` (`expectation-differs`), `weakened` (`criterion-differs` ou
  `entity-unproven`) ou `lost` (`comparison-not-found`). Uma comparação que falha de fato
  (`comparison-failed`) continua em `review`;
- se a execução atual pula o caso, o deixa fora do plano ou não o relata, a prova fica `lost`.
  Se a etapa não foi registrada, fica `weakened` (`phase-not-recorded`). Uma execução parcial
  serve para iterar, mas não libera uma prova crítica que ficou de fora.

Retirar `critical` de uma prova é `weakened` (`criticality-removed`). Retirar ou trocar `protects`
é `weakened` (`protection-removed`), com ou sem `critical`. Basta um dos requisitos que passam a
carregar a prova estar sem a marca.

Para aprovar uma mudança de valor esperado ou de entidade em prova crítica, quem revisa deriva o
novo resultado **da regra** e o declara com `expected` ou `expectedFrom` (nunca os dois). Não
copie o valor observado na execução. A ferramenta não sugere o valor. Exemplo, supondo que a
revisão 4 da regra passou a exigir `estornada`:

```json
{
  "schema": 1,
  "approvals": [
    {
      "requirement": "RES-01-A",
      "kind": "changed",
      "reviewer": "Bia",
      "reason": "A revisão 4 da regra mudou o estado final do cancelamento",
      "revision": "4",
      "expected": "estornada"
    }
  ]
}
```

A declaração também é exigida quando a mudança aparece como `weakened` por perder a entidade e
traz outro valor.

Uma decisão `removed` não libera a prova reescrita. Na referência abaixo (só os campos que
importam), `RES-01-A` e `RES-01-B` são críticos, no mesmo ponto e em casos diferentes:

```json
[
  { "id": "RES-01-A", "case": "RES-01-ESTOQUE", "expected": "cancelada", "critical": true },
  { "id": "RES-01-B", "case": "RES-01-ESTORNO", "expected": "estornada", "critical": true }
]
```

No conjunto atual resta só `RES-01-A`, agora com o valor que era de `RES-01-B`:

```json
[{ "id": "RES-01-A", "case": "RES-01-ESTOQUE", "expected": "estornada", "critical": true }]
```

`RES-01-A` fica `changed` e `RES-01-B` fica `lost`, ainda que a captura passe. Cada um pede a
própria decisão no `aprovacoes.json`:

```json
{
  "schema": 1,
  "approvals": [
    {
      "requirement": "RES-01-A",
      "kind": "changed",
      "reviewer": "Bia",
      "reason": "A revisão 4 da regra mudou o estado final do cancelamento",
      "revision": "4",
      "expected": "estornada"
    },
    {
      "requirement": "RES-01-B",
      "kind": "removed",
      "reviewer": "Bia",
      "reason": "A revisão 4 da regra deixou de exigir o caso de estorno",
      "revision": "4"
    }
  ]
}
```

Recusas possíveis:

| Achado                                 | Causa                                              |
| -------------------------------------- | -------------------------------------------------- |
| `approval-without-expectation`         | Falta `expected` ou `expectedFrom`                 |
| `approval-of-other-expectation`        | O declarado difere do exigido pelo requisito atual |
| `approval-without-updated-requirement` | `expectation-differs`: atualize o requisito antes  |

As recusas e os relatórios não mostram valores, resumos nem tamanhos. O texto de `reason` é
repetido no relatório: não escreva valores nele. O impacto (`automation maintenance impact`)
pede as mesmas decisões para as provas críticas, com ou sem `protects`, a partir dos requisitos. Ele
reserva primeiro os requisitos que reescreveram provas críticas. Como o impacto não examina a
captura, use também `proofs` para verificar o que foi executado.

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

O `status` é `blocked` quando uma prova obrigatória ou crítica da referência fica `lost`,
`weakened` ou `changed` sem aprovação. É `review` quando há dúvida: prova obrigatória não confirmada, mudança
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
- A identidade de quem aprova é declarada no arquivo, não autenticada. A recusa de autor compara
  apenas nomes. Guarde as aprovações fora do alcance de quem escreve a suíte.
- A troca é percebida contra a referência informada. Quem controla a referência controla o que
  é comparado.
- Trocar valores entre casos é percebido em provas críticas enquanto o identificador do caso se
  mantém, mesmo com novos IDs de requisito. Não é percebido quando o caso também é renomeado,
  mantendo o mesmo conjunto de provas no ponto, nem quando as provas trocadas não são críticas.
- Mover uma prova crítica para outro caso e, ao mesmo tempo, passar a exigir no caso antigo um
  valor novo no mesmo ponto aparece como mudança, mesmo que a intenção seja uma prova nova.
- Se outra prova é movida para o caso de uma prova crítica removida, no mesmo ponto, a removida
  aparece como `changed` e a movida como `lost`. A leitura é conservadora: o caso passou a exigir
  outro valor, e quem revisa precisa declará-lo.
- Se `protects` some junto com o requisito e outro igual permanece sem a marca, o impacto aceita
  `removed` ou `weakened` (só em prova não crítica). `proofs` pede `weakened`.
