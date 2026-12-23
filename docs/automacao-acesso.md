# Matriz de decisões de acesso

`qa automation access plan` planeja testes de regras de acesso da própria API.
Ela só lê JSON local. Não acessa a rede, não envia requisições e não guarda
segredos. O plano não aprova nada: `acceptance` é sempre `not-granted`.

## Comandos

```text
qa automation access plan MATRIZ.json
qa automation access plan MATRIZ.json --previous MATRIZ_ANTERIOR.json
```

Funções em `src/modules/automation/access/index.ts`:
`parseAccessMatrix(value)`, `planAccess(matrix, previous?)` e
`accessCommand(root, args)`, com `args` começando em `plan`.

## Entrada

```json
{
  "schema": 1,
  "revision": "3",
  "operations": [
    {
      "id": "editar-pedido",
      "endpoint": "PUT /pedidos/{id}",
      "effect": "write",
      "credentials": "cookie",
      "csrf": "yes",
      "ownerships": ["own", "other"],
      "cookieAttributes": { "attributes": ["HttpOnly", "Secure"], "approvedBy": "DEC-7" }
    }
  ],
  "profiles": [{ "id": "cliente" }, { "id": "visitante", "anonymous": true }],
  "sessions": ["absent", "valid", "logged-out"],
  "decisions": [
    {
      "operation": "editar-pedido",
      "profile": "cliente",
      "ownership": "other",
      "session": "valid",
      "csrf": "valid",
      "decision": "deny",
      "rule": "R-04",
      "revision": "2",
      "source": "Regra de pedidos",
      "approval": { "status": "approved", "approvedBy": "DEC-4" },
      "expected": { "status": 403, "observable": "O pedido não muda." }
    }
  ],
  "notApplicable": [
    {
      "operation": "editar-pedido",
      "profile": "*",
      "ownership": "*",
      "session": "logged-out",
      "csrf": "*",
      "reason": "Coberto pelo teste de logout da sessão."
    }
  ]
}
```

| Campo | Regra |
| --- | --- |
| `id` de operação e perfil | letras minúsculas, números e hífen, até 40 |
| `endpoint` | opcional, `MÉTODO /caminho`, sem query |
| `effect` | `read` ou `write`, sempre declarado. O método não define |
| `credentials` | `none`, `header` ou `cookie` |
| `csrf` | `yes`, `no` ou `unknown` |
| `ownerships` | `own`, `other`, `shared`, `not-applicable` |
| `cookieAttributes` | opcional, só com `cookie`: `HttpOnly`, `Secure`, `SameSite`, `Path` |
| `sessions` | `absent`, `valid`, `expired`, `not-yet-valid`, `revoked`, `logged-out`, `malformed` |
| `csrf` da decisão | `valid`, `absent` ou `invalid`, só quando o CSRF se aplica |
| `decision` | `allow`, `deny` ou `undecided` |
| `approval` | `{"status": "approved", "approvedBy": "..."}` ou `{"status": "pending"}` |
| `expected` | `status` (100 a 599, opcional) e `observable` |
| `notApplicable` | opcional. Exige `reason`. `*` vale em perfil, posse, sessão e `csrf` |

Decisões não aceitam `*`. Uma exclusão sem `csrf` só atinge combinações sem
CSRF. Não escreva tokens, senhas ou valores de cookie. Use
só nomes das condições. Texto com cara de segredo é recusado sem ser repetido.

## Combinações

Cada operação gera perfil x posse x sessão, mais a condição CSRF quando há
`cookie`, `csrf: "yes"` e sessão diferente de `absent`. O produto bruto vai até
5000. Acima disso o comando recusa a matriz.

Combinações sem sentido aparecem em `excluded`, com motivo:

- perfil anônimo só tem sessão `absent` e posse `not-applicable`;
- perfil identificado não tem sessão `absent`;
- operação com `credentials: "none"` só tem o perfil anônimo.

## Saída

```json
{
  "kind": "automation-access-plan",
  "schema": 1,
  "revision": "3",
  "status": "review",
  "acceptance": "not-granted",
  "operations": [
    {
      "operation": "editar-pedido",
      "endpoint": "PUT /pedidos/{id}",
      "effect": "write",
      "counts": { "planned": 1, "missing": 3, "unknown": 0, "excluded": 2 },
      "questions": []
    }
  ],
  "cases": [
    {
      "id": "editar-pedido.cliente.other.valid.csrf-valid",
      "definition": "SHA256",
      "operation": "editar-pedido",
      "endpoint": "PUT /pedidos/{id}",
      "profile": "cliente",
      "ownership": "other",
      "session": "valid",
      "csrf": "valid",
      "decision": "deny",
      "status": "planned",
      "expected": { "status": 403, "observable": "O pedido não muda." },
      "requiresProof": ["before", "after", "same-entity", "independent-read", "no-protected-content"],
      "questions": []
    }
  ],
  "excluded": [{ "id": "...", "kind": "structural", "reason": "..." }],
  "conflicts": [{ "code": "contradiction", "id": "...", "message": "..." }],
  "omittedSessions": ["expired"],
  "counts": { "planned": 1, "missing": 3, "unknown": 0, "excluded": 2, "conflicts": 0 }
}
```

`endpoint`, `csrf`, `decision`, `expected` e `cookieAttributes` só aparecem
quando existem.

### Situação do caso

- `planned`: decisão `allow` ou `deny` aprovada, com `expected.status`.
- `missing`: não há decisão. Não tem `decision`.
- `unknown`: decisão `undecided`, pendente, sem resultado esperado aprovado, sem
  código ou em conflito. Não tem `expected`, exceto quando só falta o código.

Não existe código padrão. O código vem só da decisão aprovada.

### Situação do plano

- `blocked`: há conflito.
- `review`: há caso `missing` ou `unknown`, pergunta de operação ou mudança que
  pede revisão.
- `complete`: nenhum dos anteriores.

### Conflitos

| `code` | Quando |
| --- | --- |
| `duplicate` | duas decisões iguais para a mesma combinação |
| `contradiction` | duas decisões diferentes para a mesma combinação |
| `unused-decision` | a decisão não corresponde a uma combinação válida |
| `excluded-decision` | uma exclusão esconderia uma decisão |
| `unused-exclusion` | a exclusão não atinge nenhuma combinação |
| `csrf-without-cookie` | `csrf: "yes"` sem `cookie` |
| `no-cases` | a operação ficou sem nenhum caso |

### Provas em `requiresProof`

| Situação | Provas |
| --- | --- |
| escrita negada | `before`, `after`, `same-entity`, `independent-read`, `no-protected-content` |
| leitura negada | `no-protected-content` |
| escrita permitida | `readback` |
| sessão `logged-out` ou `revoked` | `session-worked-before-end`; se negada, `session-refused-after-end` |
| sessão `expired` ou `not-yet-valid` | `controlled-clock` |
| acesso permitido com `valid` e `cookieAttributes` | `cookie-attributes` |

`before` e `after` leem a mesma entidade com uma leitura autorizada e separada
da ação negada. Para expiração, use relógio controlado ou massa preparada. Não
espere o tempo passar.

CSRF só existe quando a credencial é enviada sozinha pelo navegador (`cookie`).
Com `header` não se aplica. `csrf: "unknown"` com `cookie` vira pergunta.

## Comparação com a matriz anterior

Com `--previous`, a saída ganha `changes`:

```json
{
  "previousRevision": "2",
  "added": [{ "id": "...", "after": ["allow"], "needsReview": false }],
  "removed": [{ "id": "...", "before": ["deny"], "needsReview": true }],
  "changed": [{ "id": "...", "before": ["deny"], "after": ["allow"], "needsReview": true }]
}
```

A revisão é necessária quando uma decisão é removida, quando `deny` vira `allow` ou quando mudam o efeito da operação, a rota, a credencial ou a política de cookie e CSRF. Sem `--previous`, o
campo `changes` não existe.

## Limitações

A matriz só cobre o que foi declarado. Ela não descobre rotas, perfis ou regras.
Um caso `planned` ainda não foi executado.
