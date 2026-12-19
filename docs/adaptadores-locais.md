# Adaptadores locais

Os adaptadores convertem dados já carregados localmente nos contratos do QA Intelligence. Eles não acessam a rede, não leem anexos em disco e não executam testes. A decisão está registrada no [ADR 0033](arquitetura/decisoes/0033-adaptadores.md). Os exemplos usam apenas dados sintéticos.

## Playwright → Forensics

```ts
import { normalizePlaywright } from './src/modules/automation/diagnostics/playwright.js'
import { diagnoseForensics } from './src/modules/automation/diagnostics/forensics.js'

const manifest = normalizePlaywright(report, {
  organization: 'example',
  product: 'billing',
  version: '2',
  run: 'local-run-1',
  reference: { source: 'rule', revision: 'r1' },
})
const diagnosis = diagnoseForensics(manifest)
```

`report` é o JSON do repórter `json` do Playwright. O adaptador lê `suites[].specs[].tests[].results[]`, inclusive nas suítes aninhadas.

| Elemento               | Uso                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Spec                   | Exatamente um por relatório. `caseId = JSON.stringify([id, file, title])`.                                                  |
| `tests[]`              | Um único `projectName`. A posição no vetor é `repeat`.                                                                      |
| `results[].retry`      | `retry` da tentativa. A ordem precisa ser crescente. Valores repetidos viram rastros duplicados ou conflitantes.            |
| `results[].status`     | `passed`, `failed`, `timedOut` (interrupção), `skipped`, `interrupted`. Uma contradição com a observação invalida o rastro. |
| Anexo `qa-observation` | `contentType: application/json`, `body` em base64. A ordem dos anexos é a ordem dos eventos.                                |

Corpo do anexo:

```json
{
  "criterion": { "source": "rule", "revision": "r1" },
  "scope": {
    "organization": "example",
    "product": "billing",
    "environment": "lab",
    "project": "suite",
    "profile": "web",
    "testRevision": "s1"
  },
  "delivery": "2",
  "channel": "api",
  "path": ["rows", 0, "status"],
  "actual": "X",
  "expected": "Y",
  "controlBefore": "Z",
  "controlAfter": "Z"
}
```

No Playwright: `testInfo.attach('qa-observation', { contentType: 'application/json', body: JSON.stringify(obs) })`.

O sujeito é `{ stage: channel, target: criterion.source, field: JSON.stringify(path) }`. Cada observação gera a observação de `actual`, a comparação com o `expected` literal e, se houver controles, a comparação de `controlAfter` com `controlBefore` antes da comparação principal. Nenhum operando é criado pelo adaptador.

Resultados possíveis por tentativa:

- `divergence` quando `actual` difere de `expected` e o status é de falha.
- `no-observed-divergence` quando todos os pontos coincidem e o status é `passed`.
- `inconclusive` (`checkpoint-missing`) com código no `terminal` da reconciliação: `playwright-actual-missing`, `playwright-control-incomplete`, `playwright-no-observation`, `playwright-criterion-mismatch`, `playwright-project-mismatch`, `playwright-mixed-identity`, `playwright-expected-missing`, `playwright-observation-{shape,identity,value,body,content-type}`.
- Sem resolução (`missing-valid-trace` ou `conflicting-traces`) quando o status contradiz a observação, o controle muda, a tentativa falta, há duplicata divergente ou a observação pertence a outro produto (`foreign`) ou a outra entrega ou escopo (`historical`).

Erros que encerram a leitura: mais de um spec ou projeto, `retry` fora de ordem, nenhuma observação da identidade esperada, escopos rivais, valores esperados rivais para o mesmo sujeito e identidade esperada inválida.

Limites: sem `expect.soft` (uma comparação falha precisa ser o último evento), sem anexos por `path`, com até 1000 testes, 100 resultados por teste e 100 anexos por resultado.

## Zoho Sprints → acervo

```ts
import { importSprints } from './src/context/knowledge/sprints.js'

const { view, log } = importSprints(root, scope, 'sprints', {
  system: 'zoho-sprints-export',
  organization: 'example',
  product: 'billing',
  version: '2',
  day: '2026-12-10',
  id: 'sprint-42',
  revision: 1,
  response: {
    status: 'success',
    items: [
      {
        itemId: '1001',
        itemName: 'Invoice due date',
        description: 'Synthetic note',
        requirement: { key: 'invoice.due-days', value: '30' },
      },
    ],
  },
})
```

- **Ofertas:** cada item vira uma proposta `ticket`, com ID `sprints:<id>:<itemId>:r<revision>` e origem `zoho-sprints#<id>@r<revision>/item/<itemId>`. O espaço `zoho:` do Desk não é usado. `ruleStatus` mostra a proposta como `proposed` e nunca como `confirmed`.
- **Uso:** `log` informa `status` (`imported`, `unchanged`, `unavailable`), `added`, `duplicates`, `conflicts` e `export`. Uma nova leitura idêntica fica `unchanged`.
- **Histórico:** novas revisões se somam às anteriores. Reescrever uma revisão existente falha.
- **Conflito:** valores diferentes para a mesma chave aparecem em `view.conflicts`, sem promoção.
- **Validade:** cada item vale a partir de `day`. Uma exportação posterior à data da missão é rejeitada.
- **Indisponibilidade:** `payload === undefined` ou `response.status` diferente de `success` marca a fonte como `unavailable` e preserva o histórico.
- **Revogação:** uma fonte revogada some da visão e não volta por sincronização.
- **Isolamento:** a exportação precisa coincidir com organização, produto e versão do escopo, a fonte precisa estar concedida e missões cegas são recusadas. Uma fonte de outro adaptador também é recusada.

O repórter deve identificar o projeto e o spec. O índice de tentativa vai de 0 a 99. Tempo esgotado indica interrupção. O adaptador aceita um recorte sintético de Sprints. Remova campos extras e trate `requirement` como anotação local. Propostas históricas divergentes continuam visíveis até revisão. Cada fonte corresponde a um ID de exportação estável. Use revisões completas, não vazias e crescentes, com data igual ou posterior à anterior. Repetir a revisão atual exige o mesmo conjunto e conteúdo. Após indisponibilidade, envie uma revisão maior.

A posição em `tests` é uma convenção local para repetição, validada com exemplos sintéticos. Preserve o JSON original para consultar o status bruto. Sem operandos suficientes, o diagnóstico pode resultar em interrupção mesmo quando o executor indicou sucesso. O consumidor precisa conferir também projeto, perfil, ambiente e revisão dos testes antes de atribuir o diagnóstico.
