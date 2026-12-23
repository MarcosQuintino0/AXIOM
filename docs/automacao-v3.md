# Contratos da V3 de automação

Referência curta dos formatos e comandos da V3. Tudo aqui é opcional. Suítes,
manifestos e planos anteriores continuam válidos sem alteração.

| Etapa | Comando | O que decide |
| --- | --- | --- |
| Planejar por risco | `qa automation risk plan operacoes.json [--previous anterior.json]` | Famílias de teste exigidas por operação, lacunas e ordem de revisão. |
| Combinar parâmetros | `qa automation risk pairwise modelo.json` | Combinações de pares com restrições e casos críticos. |
| Criar a suíte | `qa automation project create WORKSPACE api NOME PRODUTO --with-data --layout v3` | Captura isolada em `tools/infra/`. |
| Organizar regras | `qa automation rules render` ou `check`, manifesto `schema: 2` | `REGRAS.md`, `COBERTURA.md` e referências tipadas. |
| Conferir as specs | `qa automation standards check` | Casos parametrizados, variações agrupadas e estado compartilhado. |
| Conferir os esperados | `qa automation oracle check pedido.json --seal SELO` | Se cada esperado vem de regra aprovada e foi revisado. |
| Aceitar a entrega | `qa automation gate` ou `api gate` com `--oracle pedido.json --seal SELO` | O gate atual somado à conferência dos esperados. |

## Catálogo de regras, `schema: 2`

```json
{
  "schema": 2,
  "title": "Regras da API de preços",
  "document": "docs/REGRAS.md",
  "coverage": "docs/COBERTURA.md",
  "references": "src/compartilhado/regras.ts",
  "domains": [{ "key": "regrasDePreco", "title": "Preço" }],
  "rules": [
    {
      "code": "P-04",
      "domain": "regrasDePreco",
      "name": "arredondamento",
      "alias": "PRECO_ARREDONDAMENTO",
      "description": "O total é arredondado para duas casas, meio para cima",
      "source": { "title": "Contrato de preços", "revision": "3", "path": "docs/contrato.md#total" },
      "cases": [{ "id": "P-04-MEIO", "spec": "tests/precos/arredondar.spec.ts" }],
      "expected": [{ "key": "total de 10,005", "value": "10.01" }]
    }
  ]
}
```

- `code` é o ID histórico e não muda. `name` e `alias` só acrescentam um nome legível.
- A spec usa `regrasDePreco.arredondamento.codigo`, que vale `P-04`.
- `references`, `title`, `alias`, `expected`, `gap` e `pending` são opcionais.
- `title` em uma regra dá o nome mostrado na página, com acentos. Sem ele, a
  página usa `name`.
- `gap` explica a falta de caso. `pending` registra uma dúvida aberta sobre a regra.

## Casos parametrizados

```ts
// tests/precos/dados/arredondamento.dados.ts
export const arredondamentos = [
  { titulo: 'Total de 10,005 sobe para 10,01 [P-04-MEIO]', valor: '10.005', esperado: '10.01' },
  { titulo: 'Total de 10,004 desce para 10,00 [P-04-ABAIXO]', valor: '10.004', esperado: '10.00' },
] as const

// tests/precos/arredondar.spec.ts
import { arredondamentos } from './dados/arredondamento.dados.ts'

for (const cenario of arredondamentos) {
  test(cenario.titulo, async ({ request, capture, conferir }) => { /* um caso */ })
}
```

O título fica completo e literal, terminando em `[ID]`. O catálogo cita a spec
que registra o caso, não o arquivo de dados.

## Pastas da suíte V3

```text
tests/<dominio>/<comportamento>.spec.ts
tests/<dominio>/dados/<comportamento>.dados.ts
src/clientes/        chamadas HTTP
src/suporte/         apoios de autoria
src/compartilhado/   referências geradas e tipos comuns
tools/infra/         captura das comparações, não edite na rotina
tools/core/          núcleo gerenciado, não edite
docs/                README da API, REGRAS.md, COBERTURA.md, regras.json
```
