# Parecer revisado na base de conhecimento

Suponha que o manual indique uma taxa de 5% e um teste registre 4%. Uma pessoa
propõe que existe uma divergência. Uma segunda pessoa reproduz o cenário e
verifica a regra aplicável. A conclusão pode confirmar a divergência ou refutá-la,
por exemplo se houver uma exceção para aquele tipo de venda.

Um parecer registra **a proposição examinada e o veredito**. Uma consulta,
um chamado, uma frequência alta de ocorrências ou o resultado de um teste não
produzem um parecer automaticamente. A conclusão permanece separada das regras,
das evidências originais e dos conflitos entre fontes.

## Preparar a revisão

1. Siga o [fluxo local por produto](conhecimento-produtos.md). Sincronize as
   fontes autorizadas e use uma fonte específica para os pareceres. Inclua
   todas elas em `scope.sources`. Uma avaliação cega não usa esta base.
2. Consulte a visão atual com `npm run --silent knowledge -- view ./qa scope.json`.
   Verifique organização, produto, versão, data e revisão. Identifique os
   registros usados e confira cada origem e linha. Não use fontes defasadas.
3. O autor registra a proposição. Um revisor independente examina o material e
   registra explicitamente `confirmed` ou `refuted`, a justificativa e a
   vigência. Se o resultado ainda for inconclusivo, mantenha a questão em aberto.
   A base exige IDs de autor e revisor distintos, inclusive após normalização
   Unicode e de maiúsculas. A identidade e a independência real das pessoas
   precisam ser verificadas pelo responsável pela missão.
4. Publique pelo mesmo caminho de sincronização. A verificação ocorre dentro
   da transação que grava a nova revisão, inclusive para exportações JSON.
   Uma falha cancela o lote inteiro.

## Exemplo sintético

O exemplo usa a [API do núcleo](../../src/context/knowledge/index.ts). Assume
que o item `check` depende de `rate` e que os dois estão na visão autorizada.
Os campos do parecer devem vir de uma revisão já realizada. A cópia dos
identificadores e resumos criptográficos preserva a versão exata das fontes.

```ts
const view = readKnowledge(qaRoot, scope)
const references = view.items
  .filter((item) => ['check', 'rate'].includes(item.id))
  .map(({ id, digest }) => ({ id, digest }))

const decision: KnowledgeDecision = {
  id: 'review-1',
  kind: 'decision',
  source: 'decisions',
  version: view.version,
  origin: 'decision.md',
  line: 3,
  text: 'Standard fee discrepancy',
  validFrom: '2026-01-05',
  validTo: '2026-01-12',
  derivedFrom: ['check'],
  review: {
    organization: view.organization,
    product: view.product,
    revision: view.revision,
    reviewedOn: '2026-01-05',
    author: 'operator',
    reviewer: 'auditor',
    verdict: 'confirmed',
    reason: 'Reproduced with fresh data and the standard fee schedule.',
    references,
  },
}

ingestKnowledge(qaRoot, scope, { items: [decision] })
```

O exemplo pressupõe que este é o único registro da fonte `decisions`. Envie
sempre **todos os itens da fonte atualizada**. Pela CLI, salve a exportação
com `organization`, `product`, `version` e `items` em um arquivo relativo à
pasta de QA e use `npm run --silent knowledge -- sync ./qa scope.json review.json`.

## Limites e mudanças

- `review.revision` deve coincidir com a revisão lida antes da gravação e
  `review.reviewedOn` com `scope.asOf`. Se uma sincronização ocorreu nesse
  intervalo, releia as referências e submeta a proposição a nova revisão.
  Um reenvio idêntico de um parecer preservado não exige alterar a data.
- `derivedFrom` indica as origens diretas. `review.references` exige os IDs e
  os resumos SHA-256 de **todas** as origens diretas e indiretas, sem repetições
  ou extras. A visão anterior e a nova devem conter esses mesmos registros
  ativos e autorizados. Não se pode importar uma nova evidência e aprovar
  um parecer sobre ela no mesmo lote.
- Se o parecer julga apenas uma das origens, informe o ID em `review.target`.
  Por exemplo, para julgar a divergência `check` usando também `rate` como
  fundamento direto, declare `derivedFrom: ['check', 'rate']` e
  `target: 'check'` dentro de `review`. Mantenha as duas referências.
  Sem alvo, o veredito vale para todas as origens diretas, inclusive nos
  pareceres antigos. Atualize todos os leitores antes de usar o campo.
  Se um fundamento de uma confirmação for refutado, essa confirmação
  perde a força. Outra aprovação independente pode continuar válida.
- A vigência inclui os dois dias indicados e não pode começar antes da revisão.
  As fontes também precisam estar vigentes. Alterar ou remover uma origem
  retira o parecer da revisão atual. Uma indisponibilidade temporária marca
  o parecer como defasado e o exclui da busca. Revogar acesso à fonte retira
  o parecer inclusive do histórico local.
- Para refutar uma conclusão existente, publique o mesmo ID e a mesma fonte
  com novo parecer, nova justificativa e referências conferidas. O histórico
  conserva o veredito anterior enquanto suas fontes permanecerem autorizadas.
  A [consulta híbrida](consulta-hibrida.md) entrega a proposição e o veredito
  juntos no contexto. Leia sempre `review.verdict` antes de interpretar o texto.
  Um parecer não aceita `claim` e nunca decide automaticamente um conflito.

Os [testes sintéticos](../../tests/unit/knowledge-review.test.ts) cobrem
confirmação, refutação, divergência entre revisões, exportações inválidas,
origens indiretas, indisponibilidade, expiração e revogação.

```sh
node --import tsx --test --test-concurrency=1 tests/unit/knowledge-review.test.ts
```

## Quando uma revisão deixa de valer

Uma refutação direta vigente bloqueia a regra e o que depende dela.
Refutar apenas o resumo deixa a regra original intacta. Refutar uma
confirmação alcança o que ela confirmou. Um terceiro parecer contra a
refutação não cancela sua validade. Para alterar o veredito, substitua
a decisão pela via de republicação acima.

Uma contestação decisiva indisponível suspende a aprovação.
Se uma mudança em outra fonte invalidar a contestação que também atingia
uma regra preservada, as confirmações afetadas podem sair da revisão
atual. Confira a fonte de novo antes de emitir outro parecer.
A [decisão 0072](../arquitetura/decisoes/0072-evolucao-conhecimento.md)
explica os limites.

A mesma proteção vale quando vence ou é revogada uma dependência de uma
contestação ainda vigente. Na leitura, só entram nessa análise as fontes
e dependências concedidas. A expiração da própria contestação segue sua
vigência. Uma revogação elimina os dados afetados também do histórico.
Uma nova revisão pode restaurar a confirmação após a perda da evidência.

Ao perder uma dependência de uma contestação já agendada, a coleta
suspende as confirmações afetadas desde a atualização. Isso pode antecipar
a necessidade de revisão. Uma contestação já vencida na coleta não recebe
esse tratamento. Na revogação de acesso, cada revisão histórica usa a
própria data para decidir o que precisa retirar.
