# Candidatos de teste por campo

Use antes de escrever casos, para listar os testes que cada campo pede. O comando
lê apenas JSON local. Ele não executa testes, não acessa a rede e não aprova
regras. O resultado esperado nunca é inventado.

```text
qa automation risk candidates CAMPOS.json
qa automation risk candidates --discovery DESCOBERTA.json
qa automation risk candidates CAMPOS.json --discovery DESCOBERTA.json
```

## Entrada

```json
{
  "schema": 1,
  "maxCases": 200,
  "operations": [
    {
      "id": "criar-item",
      "endpoint": "POST /itens",
      "persistence": { "persists": true, "proof": "GET /itens/{id}" },
      "fields": [
        {
          "location": "body",
          "name": "quantidade",
          "type": "integer",
          "required": true,
          "nullable": false,
          "constraints": { "minimum": 1, "maximum": 10 },
          "sources": [
            {
              "origin": "contract",
              "source": "openapi.json",
              "pointer": "#/paths/~1itens/post",
              "revision": "3",
              "authority": "pending"
            }
          ]
        }
      ],
      "combinations": {
        "parameters": [
          { "name": "cliente", "values": ["comum", "vip"] },
          { "name": "cupom", "values": [null, "DEZ"] },
          { "name": "itens", "values": [1, 50] }
        ],
        "critical": [
          { "values": { "cliente": "vip", "cupom": null, "itens": 50 }, "reason": "P-09" }
        ]
      }
    }
  ]
}
```

### Operação

- `id`: obrigatório. Letras, números, `-` e `_`.
- `endpoint`: opcional, no formato `MÉTODO /caminho`.
- `persistence`: opcional. `persists` é `true`, `false` ou `"unknown"`. `proof`
  diz como conferir o efeito. `sources` é opcional. Sem declaração, o comando
  abre uma lacuna. O método `POST` não basta para concluir que há gravação.
- `fields`: obrigatório. Pode ser vazio.
- `pending`: opcional. Dúvidas da operação. Cada uma vira lacuna. A raiz do
  arquivo também aceita `pending`, para dúvidas sem operação (`operation`
  `_plan`).
- `combinations`: opcional. Mesmo formato do
  [modelo de pares](automacao-risco.md), sem `schema`.

### Campo

- `location`: `body`, `query`, `path`, `header` ou `cookie`.
- `name`: nome do campo. Aceita caminho com pontos, como `cliente.nome`.
- `type`: `string`, `integer`, `number`, `boolean`, `array`, `object` ou
  `unknown`.
- `required` e `nullable`: `true`, `false` ou `"unknown"`.
- `constraints`: opcional. `minimum`, `maximum`, `exclusiveMinimum`,
  `exclusiveMaximum` (número, ou `true` junto do limite), `minLength`,
  `maxLength`, `minItems`, `maxItems`, `multipleOf`, `enum`, `pattern`, `format`.
- `sources`: de 1 a 20 origens. `origin` é `contract`, `code` ou `declared`.
  `source` é obrigatório. `line`, `pointer`, `revision` e `authority` são
  opcionais.
- `pending`: opcional. Lista de dúvidas sobre o campo. Cada uma vira lacuna.

Para fontes que discordam, repita o campo (mesmo `location` e `name`), uma vez
por fonte. Valores diferentes viram conflito. `"unknown"` ou ausência não geram
conflito.

## Saída

```json
{
  "schema": 1,
  "kind": "automation-risk-candidates",
  "notice": "...",
  "complete": false,
  "reviewRequired": true,
  "summary": {
    "operations": 1,
    "candidates": 12,
    "mandatory": 6,
    "conflicts": 0,
    "gaps": 1,
    "combinationCases": 4
  },
  "candidates": [
    {
      "id": "criar-item.body.quantidade.maximum.above",
      "definition": "SHA256",
      "operation": "criar-item",
      "endpoint": "POST /itens",
      "location": "body",
      "field": "quantidade",
      "technique": "maximum",
      "variant": "above",
      "mandatory": true,
      "status": "candidate",
      "selected": true,
      "input": { "mode": "literal", "value": 11 },
      "value": "Logo acima do máximo: 11",
      "expected": null,
      "review": "required",
      "sources": [{ "origin": "contract", "source": "openapi.json" }]
    }
  ],
  "conflicts": [{ "id": "...", "operation": "...", "field": "...", "question": "..." }],
  "gaps": [{ "id": "...", "operation": "...", "field": "...", "question": "..." }],
  "combinations": [
    {
      "operation": "criar-item",
      "complete": true,
      "pairs": { "total": 12, "covered": 12, "infeasible": 0, "uncovered": 0, "unresolved": 0 },
      "cases": [{ "values": { "cliente": "vip" }, "critical": "P-09" }],
      "infeasible": [],
      "uncovered": [],
      "unresolved": []
    }
  ],
  "budget": { "maxCases": 200, "used": 16, "dropped": [], "blockers": [] }
}
```

- `status`: `candidate`, `conflict` ou `gap`. Lacunas e conflitos também aparecem
  em `gaps` e `conflicts`, com uma pergunta.
- `input.mode`: `absent` (campo ausente), `null` (nulo explícito), `literal`
  (usar `value`), `length` (texto com `length` caracteres), `items` (lista com
  `count` itens) ou `none` (sem valor a enviar). Ausente, nulo e vazio são
  casos diferentes.
- `expected` é sempre `null`. A revisão define o resultado.
- `definition`: SHA-256 da restrição que originou o candidato. Se ela mudar, a
  ligação antiga deixa de valer.
- `location` é `operation` e `field` é vazio nos itens da operação, como a
  persistência.
- Quando as fontes discordam, o `id` ganha o final `.alt-XXXXXXXX`.
- `complete` é `false` se houver lacuna, conflito, candidato descartado, par sem
  cobertura, par sem resposta ou bloqueio.

## Técnicas

| `technique` | `variant` | O que muda |
| --- | --- | --- |
| `omission` | `absent` | O campo não é enviado |
| `null` | `explicit` | Nulo explícito, só em `body` |
| `type` | tipo enviado | Valor de outro tipo |
| `empty` | `string`, `array`, `object` | Vazio |
| `falsy` | `zero`, `false` | Valores `0` e `false` |
| nome do limite | `below`, `at`, `above` | Antes, no limite e depois |
| `enum` | `member-N`, `outside` | Cada valor e um valor fora |
| `format` | `invalid` | Valor que o formato conhecido recusa |
| `pattern` | `review` | Sempre lacuna |
| `multipleOf` | `off` | Valor dentro dos limites e fora do passo |
| `range` | `inverted`, `type-mismatch` | Limites sem valor possível ou em tipo errado |
| `persistence` | `readback` | Conferir o efeito gravado |
| `review` | `pending-N` | Dúvida declarada ou importada, sempre lacuna |
| propriedade em disputa | `disagreement` | Conflito entre fontes, sem valor a enviar |

A propriedade em disputa é `type`, `required`, `nullable`, `format`, `pattern`,
`enum`, `lower-limit`, `upper-limit`, `multipleOf`, `minLength`, `maxLength`,
`minItems` ou `maxItems`. `maximum` em uma fonte e `exclusiveMaximum` em outra
também é disputa. Quando um limite vira `review`, os vizinhos não puderam ser
calculados com segurança. Um intervalo invertido não gera candidatos de limite
daquele campo, só o conflito.

`mandatory` marca: ausência de campo obrigatório, nulo em campo que não aceita,
a primeira troca de tipo, vazio em campo obrigatório, o limite e o primeiro
valor recusado, valor fora da lista, formato inválido, valor fora do passo e a
conferência de persistência.

Cada candidato muda uma condição por vez.

- Os vizinhos respeitam `integer`, `multipleOf` e os limites exclusivos. Sem
  `multipleOf`, um `number` usa passo com as casas do limite, no mínimo uma.
  Sem tipo declarado, um limite inteiro usa passo 1 e o item continua como lacuna.
- O comando não cria valor para `pattern` nem para formato desconhecido. Nesses
  campos, os limites de tamanho também ficam como lacuna.
- Formatos conhecidos: `date`, `date-time`, `email`, `uuid`, `uri`, `ipv4`.
- Em `path`, não há candidato de ausência, nulo ou vazio. Fora do `body`, o valor
  viaja como texto. Por isso só há troca de tipo para número e booleano.

## Orçamento

`maxCases` (de 1 a 20000) limita candidatos executáveis mais casos de pares.
Lacunas e registros de disputa sem valor não contam.

1. Candidatos obrigatórios e casos críticos nunca são cortados. Se não couberem,
   `budget.blockers` explica.
2. Depois entram os candidatos opcionais e, por fim, os outros casos de pares.
3. Todo candidato cortado continua na lista com `selected: false` e aparece em
   `budget.dropped`. Todo par sem cobertura aparece em `uncovered`.

`infeasible` (restrição proíbe) é diferente de `unresolved` (a busca não
terminou).

## Pistas da descoberta

`--discovery` recebe a saída salva de `qa automation api discover`. Há também a
função `fieldsFromDiscovery(value)`.

| Descoberta | Entrada |
| --- | --- |
| `operations[].operation` | `endpoint` e `id` (`post-itens`) |
| `body.fields[]` | campo `body`; `field` vira `name` |
| `pathParameters`, `operationParameters` | campo na `location` do parâmetro |
| `type`, `format`, `required` | mesmos nomes; ausência vira `unknown` |
| `nullable`, `pattern`, `enum`, `limits` | `nullable` e `constraints` |
| `review`, `enumSize` sem valores, `patternOmitted`, `enumOmitted`, cortes | `pending` (lacuna) |
| `codeHints.validators[]` com operação ligada | campo de `origin: "code"`, `type: "unknown"` |
| `notBlank`, `default`, `minSize` e outras sem limite igual | `pending` |
| validador sem operação ou com `location: "unknown"` | `pending` da raiz |

Cada campo importado tem `origin` e `authority: "pending"`. Nada importado é
regra aprovada. Operação descoberta sem pista de campo ganha uma lacuna. Ao
juntar com `CAMPOS.json`, a operação é a de mesmo `endpoint` (`{id}` e `:id`
contam como iguais), e divergências viram conflito.

## Limites

Até 500 operações, 300 campos por operação, 100 valores de `enum` e 20000
candidatos. Acima disso o comando recusa a entrada. A descoberta que passa
desses limites também é recusada.
