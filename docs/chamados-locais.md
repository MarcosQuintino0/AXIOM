# Chamados locais

O adaptador `src/context/knowledge/tickets.ts` importa exportações **locais e sintéticas** do Zoho Desk para o acervo do produto. Não há CLI, rede nem sincronização automática. A decisão está no [ADR 0028](arquitetura/decisoes/0028-chamados-locais.md).

## Contrato

- A exportação identifica sistema, organização, produto, versão e data. Cada revisão traz número do chamado, revisão, data de modificação, assunto, descrição e, opcionalmente, o requisito pedido (`requirement`).
- Cada revisão vira um item `ticket` com ID `zoho:<chamado>:r<revisão>`. Importar de novo não cria entrada nova. Alterar o texto de uma revisão já importada sem novo número é rejeitado.
- Revisões omitidas numa exportação parcial continuam no estado atual e no histórico.
- O adaptador lê as revisões anteriores e grava o resultado na mesma transação de escrita (`amendKnowledge`). Outro processo que tente gravar nesse intervalo espera a trava e, se ela não for liberada a tempo, falha sem gravar, com `database is locked`. Assim, nenhuma revisão concorrente some do estado atual, e a verificação de texto alterado sempre usa o estado gravado mais recente.
- O requisito de um chamado é uma **proposta**. Ele aparece em `conflicts` quando contradiz uma regra manual com a mesma chave, mas nunca a substitui.
- `ruleStatus` devolve um destes estados:
  - `confirmed`: regra com parecer independente vigente, sem refutação e sem valor rival. Só nesse estado `current` aponta a fonte vigente.
  - `disputed`: existe parecer `refuted` para a regra, ou regras da mesma chave com valores diferentes ao lado de uma confirmação. Não há `current`.
  - `observed`: regra sem parecer.
  - `proposed`: só há pedidos de chamados.
  - `absent`: não há regra nem pedido.

  O retorno também lista `refuted`, `stale` (regras de fonte indisponível) e os `conflicts` da chave. Assim, a ambiguidade fica no próprio retorno, e não só em `view.conflicts` ou `gaps`.
- Arquivo ausente ou ilegível marca a fonte como `unavailable`. Os itens ficam marcados como `stale`, sem apagamento. Conteúdo inválido falha sem gravar nada.
- O adaptador recusa importar ou marcar indisponível uma fonte que já contenha itens curados (`rule`, `decision`). O `ingestKnowledge` genérico não faz essa restrição. Cabe à missão reservar a fonte de chamados ao adaptador. Uma fonte revogada não volta por sincronização. Revisões antigas são relidas sob as revogações atuais.
- O número do chamado tem até 60 caracteres, para que o ID caiba no limite de identidade do acervo.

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
- `syncTickets` trata `ENOENT`, `EACCES`, `EBUSY`, `EPERM` e `ETIMEDOUT` como indisponibilidade em qualquer parte do caminho. Um caminho digitado errado marca os chamados como `stale` (log `unavailable`), sem apagar nada. Confira o caminho antes de concluir que a exportação sumiu.
- A trava espera até 3 segundos. Uma escrita concorrente mais longa faz a outra falhar, e o chamador deve repetir a importação.
- Restaurar uma cópia antiga do arquivo SQLite também restaura a política de revogação dessa cópia. A garantia contra reaparecimento vale para o histórico relido pelo acervo, não para a troca manual do arquivo.
