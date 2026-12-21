# Memória local de produto

A memória local guarda fatos úteis sobre um produto sem confiar em fatos vencidos. É uma biblioteca opcional em `src/context/knowledge/memory.ts`. Ela só grava quando alguém informa uma pasta local. O acervo de Knowledge, o resolvedor, a entrada `product` e a autorização permanecem iguais. Não há sincronização externa. A decisão está no [ADR 0040](arquitetura/decisoes/0040-memoria.md).

Depois de montar um plano independente, o operador pode [consultar pistas para os caminhos escolhidos](continuidade-investigacao.md). A consulta local é opcional e funciona em leitura.

## Classes

| Classe | Uso | Orienta veredito |
| --- | --- | --- |
| `observation` | Algo visto, inclusive o relato de um chamado | Não |
| `hypothesis` | Suposição a testar | Não |
| `proposal` | Mudança sugerida | Não |
| `rule` | Regra com confirmação independente | Sim, quando confiável |
| `conflict` | Divergência registrada entre fontes | Não |
| `retired` | Fato encerrado | Não |

Cada revisão de fato liga o produto (`organization`, `scope`, `product`), o componente e sua versão, as dependências (`dependsOn`), a entrega, a fonte com revisão, a validade (`validFrom`, `validTo`) e os resumos SHA-256 das evidências. Dois produtos com o mesmo nome continuam separados pela organização e pelo escopo.

## Regras de confiança

- Um chamado é histórico. Uma `rule` exige uma confirmação de outra fonte, que não seja chamado.
- A confirmação precisa estar vinculada ao fato. Veja a seção "Vínculo da confirmação" abaixo.
- Uma regra só é confiável dentro da validade e com confirmação de até 180 dias.
- Os componentes devem estar nas versões atuais. Ao mudar só a API, apenas as provas que dependem dela ficam pendentes.
- Ela não pode estar em quarentena nem em conflito.
- Revisões fora de ordem dão o mesmo resultado. Reenviar a mesma revisão não altera nada, mesmo pelo nome antigo ou pelo novo de um fato renomeado. Um corpo diferente sob o mesmo número fica registrado como `conflicting-revision`.
- A visão de uma data passada usa a revisão mais recente registrada até aquela data. Uma revisão posterior não esconde a anterior.
- A entrega (`delivery`) segue o formato de versão do Knowledge e aceita espaços, como `2026.12 RC`.
- Valores diferentes para a mesma chave geram `conflicts`. A memória então não orienta o caso.
- `consultMemory` devolve `trusted`, `pending` com os motivos ou `unknown`. Sem memória, o caso aberto é investigado do zero. Uma regra obsoleta aparece como `pending` e nunca como valor esperado.

## Vínculo da confirmação

Uma confirmação (`MemoryCheck`) declara em `subject` o que foi verificado: o produto completo (`organization`, `scope`, `product`), a entrega, os componentes com versão e a chave e o valor da afirmação. `confirmationGaps` lista cada motivo de recusa. A confirmação só vale quando a lista está vazia:

| Motivo | Quando ocorre |
| --- | --- |
| `ticket-source` | A fonte da confirmação é um chamado |
| `same-source` | A confirmação vem da mesma fonte do fato |
| `predates-fact` | A verificação é anterior a `validFrom` do fato |
| `unbound` | A confirmação não tem `subject` |
| `product` | Organização, escopo ou produto diferem |
| `delivery` | A entrega difere |
| `component` | Falta um componente fixado no fato (`component` ou `dependsOn`) ou a versão difere |
| `claim` | O fato não tem afirmação, ou a chave ou o valor diferem |

Coincidir só a data ou a fonte nunca basta. Uma `rule` com confirmação incompleta é recusada. Um registro antigo cuja confirmação não tem `subject` continua legível, mas fica `pending` com `unconfirmed`.

`reconcileFact` aplica o mesmo vínculo à revisão mais recente. Além disso, a verificação precisa ser igual ou posterior ao registro dessa revisão e mais nova que a confirmação anterior. Assim, uma confirmação velha ou repetida não vira prova nova.

`checkFromKnowledge(view, itemId, { scope, components })` transforma um item atual do Knowledge em confirmação vinculada. A organização, o produto, a entrega e a afirmação vêm da visão. A entrega corresponde a `view.version`. A data é a da visão, e a evidência é o resumo do item. O escopo e as versões dos componentes são declarados por quem chama, porque a visão pública não os carrega. A função recusa item ausente ou obsoleto, item sem afirmação, chave em conflito na visão, fonte com lacuna e lista de componentes vazia.

## Retenção e descarte

| Classe | Mantida por |
| --- | --- |
| `observation` | 180 dias após o registro |
| `hypothesis`, `proposal` | 90 dias após o registro |
| `rule` | 365 dias após `validTo` |
| `conflict` | 365 dias após o registro |
| `retired` e fatos retirados | Descarte imediato. A lápide permanece |

A retenção age sobre o fato canônico, com os apelidos resolvidos, e nunca sobre uma revisão isolada. Assim, um descarte nunca faz uma revisão antiga voltar a valer:

- um fato com lápide perde todas as revisões;
- se alguma das revisões mais recentes é `retired`, o fato já está encerrado antes da retenção, mesmo que empate com uma revisão divergente de mesmo número. A retirada prevalece. O fato some da visão e não aceita revisão mais nova nem `reconcileFact`. No número empatado, só entra outra retirada ou uma duplicata idêntica. `applyRetention` grava a lápide com a data e o texto da retirada, tira o fato da quarentena e descarta o fato inteiro. Se a retirada venceu um empate com revisão não retirada, a lápide guarda `contested: true` para preservar o registro do conflito;
- se todas as revisões mais recentes venceram, o fato inteiro é descartado, mesmo que uma revisão anterior ainda estivesse no prazo;
- nos outros casos, as revisões mais recentes ficam juntas, e só as anteriores vencidas ou `retired` saem. Um empate entre corpos diferentes, sem retirada, continua em conflito.

Uma retirada com número menor que a revisão mais recente, recebida fora de ordem, fica como histórico superado e não encerra o fato. Para encerrar esse fato, use `retireFact` ou uma retirada com número maior.

Quando um fato inteiro é descartado, a entrada dele na quarentena sai junto. `applyRetention` devolve o novo registro, a lista descartada por classe e as lápides novas em `tombstones`. O texto aceito tem até 500 caracteres e uma única linha. São recusados níveis de log (`ERROR:`), pilhas (`at ...`), horários completos (`HH:MM:SS`) e data com hora no formato ISO (`2026-12-10T14:03`). Um horário sem segundos, como `14:03`, não é detectado. Guarde o arquivo bruto como evidência e cite o resumo. Fatos de execução exigem a receita da massa sintética: gerador, semente, campos e proveniência. Os dados gerados não entram na memória.

## Renomear e retirar

`renameFact` cria um apelido. As revisões antigas mantêm o ID original e são lidas pelo novo. Ciclos são recusados. `retireFact` grava uma lápide que vence registros posteriores, a retenção e qualquer restauração.

## Backup e restauração

`writeBackup` grava um backup completo no formato `qa-memory-backup/2`. O selo cobre o formato, a data do backup (`takenOn`) e o conteúdo. Alterar a data também torna o backup danificado. Backups no formato 1 são recusados. O selo é um resumo sem chave: detecta corrupção, não adulteração deliberada.

`restoreToSandbox` restaura sem alterar a memória viva. A pasta de destino precisa ser nova ou vazia e não pode estar dentro da pasta viva nem contê-la. No Windows, a comparação ignora maiúsculas. Na restauração:

1. retiradas e apelidos posteriores ao backup prevalecem, e os fatos retirados não voltam. Conta como retirada a lápide gravada por `retireFact` ou pela retenção e também todo fato com uma revisão `retired` entre as mais recentes, no backup ou na memória viva, mesmo sem retenção e mesmo em empate. Uma revisão mais nova no backup não anula a retirada gravada na memória viva. A marca `contested` de qualquer um dos lados é mantida. Para o mesmo ID, o apelido da memória viva vence o do backup. Apelidos que formem ciclo fazem a restauração falhar;
2. as versões atuais dos componentes vêm da memória viva;
3. todo fato restaurado entra em quarentena (`restored`) e não orienta casos.

`reconcileFact` é o único caminho para tirar um fato da quarentena. A verificação precisa ser de fonte independente, vinculada ao fato, datada depois do backup, e citar evidência que não esteja na memória. Sem ela, o fato continua pendente. Gravar outra revisão com a confirmação antiga não tira o fato da quarentena. Um fato retirado depois do backup não volta e não pode ser gravado de novo.

Exemplo para testar em pasta temporária:

```ts
import { reconcileFact, restoreToSandbox } from './src/context/knowledge/memory.js'

const restored = restoreToSandbox({
  backup: 'TEMP/qa-memory/backup.json',
  live: 'TEMP/qa-memory/live',
  sandbox: 'TEMP/qa-memory/sandbox',
})
const trusted = reconcileFact(restored, 'fee-rate', {
  source: { id: 'suite-c', kind: 'test', revision: 'r9' },
  checkedOn: '2026-12-14',
  evidence: '<sha256 de uma execução nova>',
  subject: {
    product: { organization: 'org-a', scope: 'billing', product: 'orders' },
    delivery: 'd-08',
    components: [{ id: 'api', version: '2.0' }],
    claim: { key: 'fee', value: '5%' },
  },
})
```

Os testes `tests/unit/memory-ledger.test.ts` e `tests/integration/memory-backup.test.ts` cobrem o comportamento com e sem memória, os produtos homônimos, as revisões repetidas, as fontes divergentes e o backup real. Os testes cobrem também a retirada em empate com revisão divergente, em qualquer ordem de chegada. Os testes de integração cobrem também a data selada, a retirada sem retenção, a restauração de empate com retirada, a entrega com espaço, a visão em data passada, os apelidos e o destino da restauração.

## Limites

- A retirada encerra o fato nas duas ordens. A marca de conflito depende do que entrou antes do encerramento. Depois dele, a revisão divergente é recusada.
- Um novo nome precisa estar livre. Pare se o acervo recebido já contém apelidos em ciclo ou repetidos. O carregamento não detecta todas essas inconsistências. Não use a visão atual para reconstruir uma decisão histórica sem o registro original.
- A memória permanece desligada na operação padrão. O ensaio local não demonstra benefício para missões reais.

- O escopo e as versões dos componentes de uma confirmação vinda do Knowledge são declarados, não comprovados pela visão. Eles precisam coincidir com o fato, mas a ferramenta não confere se a fonte testou de fato aquela versão.
- A chave da afirmação na memória aceita só identificadores. Um item do Knowledge com chave fora desse formato é recusado. A entrega aceita o mesmo formato da versão do Knowledge.
- O selo do backup não usa chave. Quem pode escrever o arquivo pode recalcular o selo.
- A data da verificação é informada por quem chama. Não há relógio confiável nem assinatura da fonte.

## Reversão

Para interromper o uso, deixe de fornecer a pasta à biblioteca e à consulta de continuidade. Preserve os arquivos conforme a política de retenção do produto.

A quarentena de fatos sem afirmação verificável pode ser permanente. Um fato que saiu por vencimento, sem retirada explícita, pode reaparecer em quarentena ao restaurar uma cópia antiga. A retirada explícita prevalece.
