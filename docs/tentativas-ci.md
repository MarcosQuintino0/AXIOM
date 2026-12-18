# Tentativas importadas de CI

`normalizeCi(input)` em `src/modules/automation/diagnostics/ci.ts` converte uma exportação sintética de CI, já lida de um arquivo local, no manifesto aceito pelo [Forensics](automacao-diagnostico.md). Não há conector nem acesso à rede. A decisão está no [ADR 0029](arquitetura/decisoes/0029-tentativas-ci.md).

## Contrato

- `format: "qa-ci-export"` e `version: 1`. Campos desconhecidos são rejeitados em todos os níveis, mas não filtramos texto livre. Quem exporta deve remover dados privados e URLs antes de importar. Misturar uma cópia sem observações com outra observada para a mesma tentativa deixa só aquela tentativa inconclusiva e mantém os outros diagnósticos.
- `provenance` declara `system`, `pipeline`, `file` (caminho relativo `.json`, sem `..`) e `sanitized: true`. Uma exportação não declarada como sanitizada é recusada.
- Cada job vira uma tentativa com `run = "<system>/<pipeline>/<run>"`, `caseId`, `repeat` e `retry`. A origem fica visível em cada tentativa do relatório.
- Passos: `{step, observe, target, field, value}` vira observação. `{step, assert, equals}` e `{step, assert, equalsStep}` viram comparações com valor literal ou observado.
- Estados: `success` → `passed`, `failure` → `failed` no último passo, `skipped` → `skipped`, `cancelled` → `interrupted`.
- Lacuna: um job sem `steps`, com `steps: null` ou com falha sem passos continua na lista de tentativas esperadas, mas não gera trace. O Forensics responde `inconclusive` com `missing-valid-trace`.
- Duplicatas: a identidade esperada é declarada uma vez. Cópias idênticas permanecem como `duplicate` e não entram na contagem. Cópias divergentes ficam como `conflict` e a tentativa fica inconclusiva.
- Limites: de 1 a 1000 jobs e até 1000 passos por job. O resultado passa por `requireForensicsInput` antes de ser devolvido.

## Exemplo reproduzível

Exclusão que responde HTTP 200 e deixa o pedido `active`, retry saudável, uma cópia duplicada e um caso sem observações.

```json
{
  "format": "qa-ci-export",
  "version": 1,
  "provenance": {
    "system": "local-synthetic-ci",
    "pipeline": "orders-e2e",
    "file": "exports/orders-ci.json",
    "sanitized": true
  },
  "reference": { "source": "requirements/orders-delete", "revision": "v2" },
  "scope": {
    "organization": "example",
    "product": "orders",
    "environment": "isolated-lab",
    "project": "orders-api",
    "profile": "api",
    "testRevision": "spec-v3"
  },
  "delivery": "build-2026-12-18",
  "checkpoints": [
    { "subject": { "stage": "request", "target": "/orders/42", "field": "method" }, "expected": "DELETE" },
    { "subject": { "stage": "api", "target": "/orders/42", "field": "httpStatus" }, "expected": 200 },
    { "subject": { "stage": "persistence", "target": "orders/42", "field": "state" }, "expected": "deleted" }
  ],
  "jobs": [
    {
      "run": "101", "caseId": "ORD-DEL-1", "repeat": 0, "retry": 0, "status": "failure",
      "steps": [
        { "step": 1, "observe": "request", "target": "/orders/42", "field": "method", "value": "DELETE" },
        { "step": 2, "observe": "api", "target": "/orders/42", "field": "httpStatus", "value": 200 },
        { "step": 3, "assert": 2, "equals": 200 },
        { "step": 4, "observe": "persistence", "target": "orders/42", "field": "state", "value": "active" },
        { "step": 5, "assert": 4, "equals": "deleted" }
      ]
    },
    {
      "run": "101", "caseId": "ORD-DEL-1", "repeat": 0, "retry": 0, "status": "failure",
      "steps": [
        { "step": 1, "observe": "request", "target": "/orders/42", "field": "method", "value": "DELETE" },
        { "step": 2, "observe": "api", "target": "/orders/42", "field": "httpStatus", "value": 200 },
        { "step": 3, "assert": 2, "equals": 200 },
        { "step": 4, "observe": "persistence", "target": "orders/42", "field": "state", "value": "active" },
        { "step": 5, "assert": 4, "equals": "deleted" }
      ]
    },
    {
      "run": "101", "caseId": "ORD-DEL-1", "repeat": 0, "retry": 1, "status": "success",
      "steps": [
        { "step": 1, "observe": "request", "target": "/orders/42", "field": "method", "value": "DELETE" },
        { "step": 2, "observe": "api", "target": "/orders/42", "field": "httpStatus", "value": 200 },
        { "step": 3, "assert": 2, "equals": 200 },
        { "step": 4, "observe": "persistence", "target": "orders/42", "field": "state", "value": "deleted" },
        { "step": 5, "assert": 4, "equals": "deleted" }
      ]
    },
    { "run": "101", "caseId": "ORD-DEL-2", "repeat": 0, "retry": 0, "status": "failure", "steps": null }
  ]
}
```

Diagnóstico esperado, verificado em `tests/unit/ci-attempts.test.ts`, que compara o resultado com o do manifesto original escrito à mão:

- `retry 0` → `divergence` em `persistence orders/42 state`, com valor observado `active` depois de verificar o método e o HTTP 200. A primeira falha continua visível.
- `retry 1` → `no-observed-divergence`. O caso aparece em `unstableCases`.
- Cópia de `retry 0` → `duplicate`. `expectedAttempts` = 3 e `reconciledAttempts` = 2.
- `ORD-DEL-2` → `inconclusive` com `missing-valid-trace`. A reconciliação fica `incomplete`.

Para usar na linha de comando, grave `normalizeCi(export)` como JSON na pasta de trabalho e execute `automation forensics ARQUIVO.json`.
