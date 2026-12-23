# Pistas de rotas e validadores

`qa automation api discover` lê o código fornecido e devolve pistas. Ele não
executa o código, não acessa a rede e não usa modelo. Uma pista mostra o que o
código declara. Ela não é uma regra aprovada nem um valor esperado.

```powershell
qa --root C:/qa automation api discover fontes.json api=C:/apps/exemplo
```

O [manifesto de inventário](mapa-cobertura.md) informa as fontes. As pistas de
código saem das fontes `backend` com final `.java` ou `.py`. Arquivos maiores
que 1 MiB ficam de fora.

## Formato da saída

O relatório ganha o campo `codeHints`. Os campos anteriores permanecem. O nome
de uma operação pode mudar, como explica a seção Rotas.

```json
{
  "codeHints": {
    "routes": [
      {
        "sourceId": "loans",
        "line": 12,
        "framework": "spring",
        "method": "GET",
        "declaredPath": "/{id}",
        "path": "/v2/loans/{id}",
        "localPath": "/v2/loans/{id}",
        "status": "resolved",
        "reason": null,
        "handler": "find"
      }
    ],
    "validators": [
      {
        "sourceId": "loans",
        "line": 30,
        "model": "LoanRequest",
        "field": "quantity",
        "location": "body",
        "constraint": "minimum",
        "value": 1,
        "omitted": null,
        "origin": "code-hint",
        "authority": "unreviewed",
        "ambiguity": [],
        "operations": [{ "line": 20, "method": "POST", "path": "/v2/loans" }],
        "unlinkedReason": null
      }
    ],
    "routesTruncated": false,
    "validatorsTruncated": false,
    "unsupportedSources": [],
    "limitations": ["..."]
  }
}
```

### Rotas

- `status: resolved`: o caminho completo está escrito no código fornecido.
- `status: partial`: `path` é `null` e `reason` explica o motivo. `localPath`
  mostra só o trecho visível no arquivo. Não o trate como caminho completo.
- `method` é `null` quando o código não declara o verbo.
- O prefixo do servidor, como `context-path` ou proxy, não aparece.

Sem anotação de classe, uma classe que herda ou implementa outro tipo fica
parcial. O FastAPI só resolve um roteador com uma única inclusão literal, no
mesmo arquivo e fora de funções.

Motivos usados: `non-literal-class-prefix`, `non-literal-path`,
`method-not-declared`, `inherited-mapping-possible`, `client-interface`,
`non-literal-router-prefix`, `non-literal-include-prefix`,
`router-declared-elsewhere`, `router-redefined`, `include-not-found`,
`multiple-includes`, `cross-file-include`, `nested-include`,
`dynamic-include-present`, `include-cycle` e `unsafe-path`.

Cada operação do relatório usa o caminho completo quando ele está resolvido.
Cada fonte mostra então `declaredOperation`, com o caminho como está escrito.
Se um catálogo já usa o caminho escrito, a operação mantém esse nome e a fonte
mostra `resolvedOperation`. O inventário e o mapa de produto não mudam.

### Validadores

| Campo | Significado |
| --- | --- |
| `field` | Nome do campo ou parâmetro no código |
| `location` | `body`, `query`, `path` ou `unknown` |
| `constraint` | `required`, `nullable`, `default`, `notBlank`, `notEmpty`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `minLength`, `maxLength`, `minItems`, `maxItems`, `minSize`, `maxSize`, `multipleOf`, `pattern` ou `format` |
| `value` | Número, booleano ou texto. `null` quando omitido |
| `omitted` | `null`, `non-literal`, `sensitive-field`, `looks-secret` ou `too-long` |
| `ambiguity` | Lista de dúvidas. Vazia não significa aprovada |
| `operations` | Ligações provadas pela assinatura na mesma fonte |
| `unlinkedReason` | Motivo quando `operations` está vazia |

`required` e `nullable` são independentes. Em Pydantic v2, `X | None` sem valor
padrão é obrigatório e aceita nulo. O valor de um padrão nunca é publicado.
`default: true` só indica que ele existe.

Java: anotações de Bean Validation em campos, componentes de `record` e
parâmetros de rotas. Python: `Field`, `Query`, `Path`, `Body`, `Optional` e
`| None`. Validadores próprios aparecem como `custom-validator-present`.

## Limites

São no máximo 500 rotas e 1000 validadores. O relatório marca o corte. A leitura
reconhece padrões literais. Herança, constantes, apelidos de tipos, rotas
geradas em execução e outras linguagens podem ficar de fora. A ausência de uma
pista não dispensa o teste.

## OpenAPI JSON

As restrições do OpenAPI também trazem `nullable` (3.0 e 3.1), `pattern`,
valores de `enum` (até 20) e limites exclusivos. No formato 3.0 com
`exclusiveMinimum: true`, o número aparece como `exclusiveMinimum`. Quando um
valor não pode ser mostrado, saem `patternOmitted` ou `enumOmitted`.
`enumTruncated` marca o corte. Nomes sensíveis, como senha ou token, não
publicam padrão nem valores. Exemplos e valores padrão nunca saem.
