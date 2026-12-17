# Ciclo de dados para testes funcionais de API

Use o ciclo de dados quando um teste precisa criar ou alterar massa sintética em
um laboratório autorizado. O núcleo registra a intenção antes de gravar, guarda
a identidade que permite recuperar a operação e só libera a área depois da
verificação independente. A asserção de negócio e a limpeza têm resultados
próprios.

## Onde configurar

| Local na suíte | Responsabilidade |
| --- | --- |
| `tools/core/api-data-index.ts` | Entrada do núcleo distribuído pelo QA Intelligence. |
| `tools/config/api-data.ts` | Política revisada, origem local, autorização, adaptador, observador e versões das rotinas permitidas. Nome sugerido. |
| `tools/custom/api-data-adapter.ts` | Rotinas do projeto, cliente de laboratório, consultas de identidade e inversas. Nome sugerido. |
| `tools/custom/api-data-observer.ts` | Leitura independente de dados de controle e confirmação de abandono. Nome sugerido. |
| Diretório do supervisor | Diário SQLite local fora do produto, do executor e da instância descartável. Mantê-lo ao recriar a suíte ou a instância. |

Use Node.js 24. O módulo usa SQLite nativo, com trava liberada pelo sistema
operacional após o término do processo. Todos os executores que compartilham
massa precisam usar a mesma origem canônica, a mesma chave de área e o mesmo
diário no mesmo sistema de arquivos local. Cada trabalhador recebe área
distinta para trabalhar em paralelo. Combine a alocação de áreas físicas com
quem mantém o laboratório. Use o mesmo diário para API e web se os dois
trabalhadores alterarem as mesmas áreas.

A política escolhe o adaptador, o observador e as versões das rotinas. O plano
identifica a missão, suíte, trabalhador, caso e tentativa, a área, a evidência
do estado inicial, a validade da reserva, a janela de estabilização e a ordem de
dependência dos recursos. A identidade de uma tentativa é única.
Na versão 1.4.1, o diário recusa uma segunda reserva da mesma chave gerada por
`dataAttemptKey`, mesmo em outra área ou após a limpeza. Todos os trabalhadores
precisam compartilhar o mesmo diário do supervisor. Os identificadores locais
antigos continuam vinculados à identidade completa do trabalhador. A atualização
não apaga nem concilia reservas antigas. Antes de reutilizar uma área, confira
a restauração de todas as reservas pendentes. Para repetir um
teste, use um identificador novo para a tentativa. Quando a política ou a revisão
de uma rotina mudar, mantenha a revisão original disponível para recuperar
reservas existentes.

## Usar em uma spec

O exemplo demonstra a sequência de um teste de cancelamento. O adaptador cria o
pedido pela rotina permitida e comprova a identidade com uma consulta
independente. A escrita da operação sob teste passa por `effect`. A comparação
de negócio usa o estado relido após a ação.

```ts
import { expect, test } from '@playwright/test'

import { openDataJournal, prepareData } from '../../tools/core/api-data-index.ts'
import { dataPolicy, fixturePlan, journalDirectory } from '../../tools/config/api-data.ts'
import { fixtureAdapter, orders } from '../../tools/custom/api-data-adapter.ts'

test('Ao cancelar um pedido reservado, o estoque volta a dez [C4]', async () => {
  const journal = openDataJournal(journalDirectory())
  const session = prepareData(journal, dataPolicy, fixturePlan(), fixtureAdapter)
  const run = await session.run(async ({ write, effect }) => {
    const order = await write('order')
    await effect(['order'], async (ids, owner) => {
      const id = ids.order
      if (!id) throw new Error('Missing owned order')
      await orders.cancel(id, owner)
    })
    expect(await orders.readAvailableStock(order)).toBe(10)
  })

  // A coordenação externa concilia este recibo com o resultado original.
  await test.info().attach('cleanup-receipt', {
    body: JSON.stringify(run.cleanup),
    contentType: 'application/json',
  })
  if (run.outcome === 'interrupted') throw run.error
})
```

Os imports de configuração e clientes representam arquivos do projeto a serem
criados pelo responsável da suíte. O adaptador conhece a autorização e o
supervisor conhece a área. O cliente usa a origem revisada e a identidade do
recurso. Passe a geração de propriedade ao sistema alvo quando o protocolo
oferecer esse controle.

## O contrato do adaptador

1. **Preparar.** `write` recebe a rotina revisada, a referência exclusiva, o
   proprietário com a geração da reserva e os IDs conhecidos das dependências.
   Para criação, `lookup` confirma a ausência inicial. Para restauração, a
   leitura confirma a posse e a impressão do estado inicial. A rotina pode
   devolver o ID retornado pela API. O núcleo valida esse ID com `lookup`.
2. **Identificar.** `lookup` retorna ausência, ambiguidade ou ID, referência
   exata, área e tipo de recurso. Use a referência desde a primeira escrita no
   alvo. Se o processo morrer entre gravar e receber a resposta, a referência
   precisa localizar exatamente um recurso. Uma resposta indisponível pede
   erro ou ambiguidade. A identificação de massa de restauração também inclui
   a impressão do estado atual.
3. **Esperar.** `settle` fornece uma referência de evidência do fim das
   operações em trânsito, processamento assíncrono e eventos capazes de
   reaparecer após a limpeza. Retorne `pending` enquanto a quiescência for
   incerta. O identificador da geração que chamou uma operação ajuda o projeto a
   rejeitar um proprietário antigo quando o sistema tem esse suporte.
4. **Desfazer.** `undo` executa a inversa autorizada, repetível e seletiva.
   Verifique, na mesma transação ou operação atômica, identidade, referência,
   área, dependentes permitidos e cardinalidade antes de confirmar. Use
   parâmetros tipados, identificadores fixos, filtros exatos e colunas
   explícitas em rotinas SQL revisadas. Confira o efeito e as cascatas dentro da
   operação de limpeza. Use inicialização via API ou bloqueie a escrita quando
   houver somente leitura. Se houver histórico de negócio obrigatório, use uma
   instância descartável com um protocolo próprio de descarte e comprovação.
5. **Observar.** Depois da releitura, outro leitor confirma o estado inicial,
   os itens derivados e a massa de controle. `verify` registra evidência
   própria, quiescência e o tempo medido de estabilidade. Só fecha o recibo
   quando a janela do plano é atendida. Guarde as evidências referenciadas fora
   do processo da spec. Identificadores e referências do diário devem ser
   opacos e sem segredos.

As escritas da spec passam por `write` ou `effect`. Aguarde cada chamada.
Inclua na área ou nas rotinas os efeitos derivados que a ação pode gerar.
Operações assíncronas exigem um prazo documentado do cliente e um protocolo de
conclusão, além da janela de estabilidade. O núcleo gerencia as reservas, o
diário, a ordem inversa das dependências e a verificação de identidade. A
integração do produto fornece transporte, consultas, atomicidade, controle de
posse no alvo e os limites de tempo das rotinas.

## Recuperar e conferir o recibo

1. Um processo supervisor abre o mesmo `openDataJournal(dir)`. Use
   `journal.pending()` para localizar áreas ocupadas e
   `journal.history(id)` para localizar a etapa registrada.
2. Execute `recoverData({journal, policy, adapter}, id, supervisor)` quando o
   proprietário original tiver sido encerrado. Para uma reserva em andamento,
   a trava precisa estar livre, o prazo precisa ter expirado e
   `confirmAbandoned` precisa devolver evidência própria para aquele
   proprietário. Se a finalização já registrou a pendência, a retomada usa uma
   nova geração sob a mesma trava. A spec encerra após a tentativa original.
3. Execute `observeCleanup({journal, policy, adapter}, id, observer)` em um
   processo supervisor após a limpeza. O identificador do observador tem que
   corresponder à política e ser distinto do adaptador. O responsável da
   integração garante que a fonte é independente.
4. Anexe o recibo obtido com `journal.receipt(id)` à tentativa correspondente.
   Use essa evidência na revisão da entrega junto do resultado funcional.

| Estado | Como interpretar |
| --- | --- |
| `no-write` | A tentativa fechou sem intenção de escrita registrada. |
| `pending` | O trabalho perdeu resposta, a propriedade ficou ambígua, a referência de quiescência falta ou a observação ainda não terminou. A área continua reservada. |
| `failed` | Houve falha no adaptador, na releitura ou no observador. A área continua reservada. Se o observador detectou alteração da massa de controle, o diário mantém a área isolada para revisão. |
| `clean` | A rotina concluiu, a identidade foi reconciliada e a observação confirmou a restauração e a estabilidade. |
| `recovered` | O mesmo nível de prova de `clean` foi atingido depois de uma retomada com nova geração de reserva. |

Preserve todos os registros de tentativas e os arquivos de trava no diretório
do supervisor. O diário usa transações locais e a trava por reserva impede dois
processos de atuar na mesma tentativa. Serviços de laboratório ainda precisam
comprovar que requisições deixadas por um processo morto foram drenadas.
Valide o adaptador por sistema, dialeto e revisão. A suíte de unidade do QA
Intelligence usa dados sintéticos para testar a estrutura da recuperação,
incluindo quedas antes de receber o ID e após excluir sem emitir o recibo.



## Quando um efeito reaparece

Se o observador encontrar resíduo, a tentativa volta para recuperação e conserva a falha no histórico. `recoverData` exige nova confirmação de quiescência e relê até recursos anteriormente desfeitos. Um recurso removido só pode ser descartado de novo após conferir a posse, a referência, a área, o tipo e o ID conhecido. Um ID substituído mantém a área bloqueada. Após a nova limpeza, exija outra observação externa. Alterações nos controles vizinhos isolam a área para revisão humana.

## Compartilhar o resultado da limpeza

O supervisor que já tem acesso ao diário pode consultar o resultado para um relatório autorizado. Defina o prazo em milissegundos pela política de divulgação do produto. Use um inteiro positivo seguro. Guarde o diário, o identificador e o prazo no supervisor.

```js
import { summarizeCleanup } from 'qa-intelligence/cleanup-summary'

const resumo = summarizeCleanup(journal, reservation, maxAgeMs)
```

Para uma limpeza confirmada dentro do prazo, o resultado traz `schema: 1`, `status: 'available'`, o estado `clean` ou `recovered` e a quantidade de recursos desfeitos em `resources`. Recursos apenas planejados ficam fora da contagem. O prazo começa no registro da observação final. A leitura não reinicia a contagem.

No instante do vencimento, ou se faltar prova válida, exiba **Prova de limpeza indisponível**. A resposta contém apenas `schema: 1` e `status: 'unavailable'`. Consulte novamente ao exibir. Uma cópia estática pode ficar desatualizada. Falha de leitura, ausência de escrita e pendência de observação também devolvem esse estado. Para decidir se há trabalho pendente, confira o diário privado.

Use o resumo apenas para comunicar o resultado. Preserve os recibos privados para recuperação e conciliação. Registre as asserções de negócio separadamente. Consulte a [decisão sobre a validade da prova](arquitetura/decisoes/0014-resumo-limpeza.md).
