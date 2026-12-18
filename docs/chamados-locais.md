# Chamados locais

O adaptador `src/context/knowledge/tickets.ts` importa exportações **locais e sintéticas** do Zoho Desk para o acervo do produto. Não há CLI, rede nem sincronização automática. A decisão está no [ADR 0028](arquitetura/decisoes/0028-chamados-locais.md).

## Contrato

- A exportação identifica sistema, organização, produto, versão e data. Cada revisão traz número do chamado, revisão, data de modificação, assunto, descrição e, opcionalmente, o requisito pedido (`requirement`).
- Cada revisão vira um item `ticket` com ID `zoho:<chamado>:r<revisão>`. Importar de novo não cria entrada nova. Alterar o texto de uma revisão já importada sem novo número é rejeitado.
- Revisões omitidas numa exportação parcial continuam no histórico.
- O requisito de um chamado é uma **proposta**. Ele aparece em `conflicts` quando contradiz uma regra manual com a mesma chave, mas nunca a substitui. `ruleStatus` separa `proposed`, `observed` (regra sem parecer) e `confirmed` (regra com parecer independente vigente) e aponta a fonte vigente quando existe.
- Arquivo ausente ou ilegível marca a fonte como `unavailable`. Os itens ficam marcados como `stale`, sem apagamento. Conteúdo inválido falha sem gravar nada.
- A fonte de chamados só aceita itens do adaptador. Uma fonte revogada não volta por sincronização. Revisões antigas são relidas sob as revogações atuais.

## Exemplo

Escopo concedido pela missão:

```json
{
  "organization": "east",
  "product": "billing",
  "version": "3",
  "asOf": "2026-12-10",
  "sources": ["zoho-desk"],
  "blind": false
}
```

Exportação em `inputs/zoho-export.json`, com uma revisão repetida:

```json
{
  "system": "zoho-desk-export",
  "organization": "east",
  "product": "billing",
  "version": "3",
  "exportedOn": "2026-12-09",
  "tickets": [
    {
      "ticket": "1042",
      "revision": 1,
      "modifiedOn": "2026-12-01",
      "subject": "Refund request",
      "description": "Customer cannot request a refund after 30 days"
    },
    {
      "ticket": "1042",
      "revision": 2,
      "modifiedOn": "2026-12-02",
      "subject": "Refund request",
      "description": "Customer asks to extend the refund window",
      "requirement": { "key": "refund.window", "value": "60 days" }
    },
    {
      "ticket": "1042",
      "revision": 1,
      "modifiedOn": "2026-12-01",
      "subject": "Refund request",
      "description": "Customer cannot request a refund after 30 days"
    }
  ]
}
```

Uso:

```ts
const { view, log } = syncTickets(root, scope, 'zoho-desk', 'inputs/zoho-export.json')
// log: imported, 2 revisões novas, 1 duplicata. ruleStatus(view, 'refund.window').state === 'proposed'
```

O teste `tests/integration/knowledge-tickets.test.ts` executa este exemplo como está escrito.

## Limites

- Só exportações locais. A sincronização periódica de leitura fica para avaliação posterior.
- O log de sincronização é devolvido ao chamador. O histórico persistente fica nas revisões do acervo (`knowledgeHistory`).
- Restaurar uma cópia antiga do arquivo SQLite também restaura a política de revogação dessa cópia. A garantia contra reaparecimento vale para o histórico relido pelo acervo, não para a troca manual do arquivo.
