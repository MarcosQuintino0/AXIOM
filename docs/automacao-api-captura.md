# Captura em specs de autoria direta

A fixture de API do QA Intelligence associa comparações escalares executadas
pelo Playwright ao caso, à tentativa e ao critério de negócio. Use-a em
suítes de QA com dados sintéticos e uma origem autorizada. A validação das
evidências de autoria direta exige revisão manual.

## Como escrever uma spec

Importe `test` do arquivo gerenciado `tools/core/api-capture.ts` e mantenha o
ID do plano no fim de cada título entre colchetes. A fixture `capture`
oferece três operações.

| Operação                                                  | Uso                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `bindEntity(alias, id)`                                   | Fixa o ID que a preparação produziu para esta tentativa.                              |
| `await phase(fase, função)`                               | Registra preparação, transporte, releitura, operação do executor ou limpeza.          |
| `equal({ criterion, subject, actual, expected, entity })` | Compara um efeito de forma síncrona e opcionalmente exige o ID observado na resposta. |

Neste exemplo, a resposta imediata do cancelamento informa a aceitação
do pedido. A releitura verifica o estoque do recurso pelo ID que veio da
preparação. O valor esperado vem da regra aprovada no plano.

```ts
import { test } from '../../tools/core/api-capture.ts'
import { orders } from '../../src/clients/orders.ts'

test('When an order is canceled, its reservation is released [orders.cancel]', async ({
  request,
  capture,
}) => {
  const order = await capture.phase('preparation', () => orders.reserve(request, 3))
  capture.bindEntity('order', order.id)

  try {
    const accepted = await capture.phase('transport', () => orders.cancel(request, order.id))
    capture.equal({
      criterion: 'order.cancel.release',
      subject: { stage: 'api', target: 'order.cancel', field: 'accepted' },
      actual: accepted.accepted,
      expected: true,
      entity: { alias: 'order', field: 'id', actual: accepted.id },
    })

    const saved = await capture.phase('readback', () => orders.get(request, order.id))
    capture.equal({
      criterion: 'order.cancel.release',
      subject: { stage: 'persistence', target: 'order.after-cancel', field: 'stock' },
      actual: saved.stock,
      expected: 10,
      entity: { alias: 'order', field: 'id', actual: saved.id },
    })
  } finally {
    await capture.phase('cleanup', () => orders.removeSyntheticOrder(request, order.id))
  }
})
```

O exemplo segue uma suíte anterior, com `src/clients/`. Em suíte nova, os
clientes ficam em `src/clientes/` e o [guia de autoria](automacao-api-autoria.md)
mostra os apoios que evitam repetir `equal` para cada campo.

Os clientes do exemplo são abstrações da suíte. Verifique o sucesso das
chamadas de preparação e a confirmação da limpeza no cliente. Para um erro
funcional previsto, compare explicitamente o status documentado e o conteúdo
relevante. Um erro de rede interrompe a fase. Envolva a operação concorrente
intencional em uma fase aguardada, com um resultado verificável por chamada.

Quando um auxiliar local do teste pode falhar antes de uma chamada, delimite
essa operação com `await capture.phase('runner', async () => carregarMassaLocal())`.
Uma exceção nesse trecho gera uma interrupção técnica `runner-failed` se as
demais fases terminarem normalmente. Uma falha fora das fases continua sem
etapa comprovada. Não envolva o teste inteiro em `runner`. Preserve as
comparações de negócio e a limpeza separadas. A fase `runner` exige o
[toolkit API 1.4.0](automacao-atualizar.md) e o conversor atualizado.

Os campos esperados podem ser texto, número finito representável, booleano
ou nulo. Passe apenas campos sintéticos de interesse. A captura distingue
ausência, nulo e tipo incorreto e descreve objetos e listas pela sua forma.
Aguarde a leitura e a conversão assíncrona antes de fornecer o valor
observado. Use alvos estáveis e distintos para pré-condição, primeira
releitura e releitura após repetição. Associe cada alvo ao ID observado na
resposta daquele checkpoint.

## Campo ausente, nulo ou ilegível

`equal` descreve `{ "kind": "missing" }` para um valor `undefined`. Isso não
diz se o campo faltou ou se a leitura não foi possível. Para provar ausência,
use `checkFieldState` de `src/suporte/field-state.ts`, ou `ausentes` de
`conferirCampos`. O estado é `absent`, `null`, `value` ou `unreadable`, e
`unreadable` nunca é um esperado válido. O formato da captura não mudou, e
relatórios antigos são lidos como antes. Veja a
[prova de ausência](automacao-esperados.md#prova-de-ausência).

Para ligar a execução aos arquivos revisados, o reporter
`src/suporte/executed-files.ts` grava em outro arquivo os arquivos carregados e
seus SHA-256. Ele fica fora de `tools/core/`, cujas versões publicadas não
mudam. Suítes novas com `--with-data` recebem os dois apoios. Em uma suíte
existente, copie-os manualmente. Veja o
[vínculo com a execução](automacao-esperados.md#vínculo-com-a-execução).

## ID do caso entre planejamento, geração e captura

Para um caso novo que precise circular entre todos os consumidores, use de
1 a 180 caracteres. Comece por um grupo de letras ASCII ou dígitos e separe
outros grupos por um único ponto, hífen ou sublinhado. Por exemplo,
`orders.cancel-7_stock` segue esse formato. Preserve a grafia exata nos fatos,
no plano, no título `... [orders.cancel-7_stock]` e em `expected[].caseId` do
manifesto da captura. A auditoria usa minúsculas para reconciliar seus
próprios registros. A captura preserva a grafia original ao vincular a
tentativa esperada à observada.

| Consumidor | Formato aceito para o ID |
| --- | --- |
| Decisão de automação | Rótulo exato de até 240 unidades UTF-16, sem espaços nas pontas nem CR, LF ou tabulação. Pode incluir espaços internos. |
| Diário do fluxo da API | Rótulo exato de até 180 unidades UTF-16, sem espaços nas pontas. A opção de automatizar passa por outras verificações do fluxo. |
| Gerador de specs | Grupos de letras ASCII ou dígitos separados por um único `.`, `-` ou `_`. O gerador lê os fatos da decisão e recebe, portanto, até 240 caracteres. Ele acrescenta `[ID]` ao título. |
| Captura direta (fixture, reporter e conversor) | De 1 a 240 caracteres. Começa por letra ASCII ou dígito e pode continuar com esses caracteres ou `.`, `_`, `:` e `-`. A regra Unicode do toolkit também aceita equivalentes como `K` e `ſ`. A fixture e o reporter leem o ID entre colchetes no fim do título. O manifesto e o pacote da tentativa contêm o ID sem colchetes. |
| Padrões e auditoria | Token ASCII de 1 a 240 caracteres, iniciado por letra ou dígito e seguido de letras, dígitos, `.`, `_`, `:` ou `-`. O verificador de padrões também exige uma descrição e um espaço antes do sufixo `[ID]`. |

`PED:7` funciona na captura e na auditoria e o gerador o rejeita. Um ID
alfanumérico com 181 caracteres cabe nos fatos, no gerador, na captura e na
auditoria e excede o limite do diário. Um título com `[K7]` pode gerar uma
captura existente válida e o token fica fora da gramática da auditoria.
Se um caso existente precisar passar para o formato comum, revise o plano
e registre o vínculo com a identidade anterior. Atualize a spec e a
declaração para a próxima execução. Preserve os relatórios originais.

O ID do caso identifica a tentativa junto com a execução, a repetição e o
retry. `criterion` em `capture.equal` aponta para o critério de negócio,
que tem seu próprio identificador.

## Como capturar uma execução

Configure o reporter `tools/core/api-capture-reporter.ts` com as opções
`project` e `product` da suíte. Mantenha também o reporter JSON nativo do
Playwright. Defina `QA_API_CAPTURE_REPORT` com um caminho de arquivo novo
relativo à raiz da suíte, em um diretório já existente, e defina
`QA_ORGANIZATION`, `QA_ENVIRONMENT`, `QA_TEST_REVISION`, `QA_DELIVERY` e `QA_RUN`
com os identificadores da execução autorizada. Separe o arquivo e o
identificador de cada nova execução.

O reporter recebe o estado final da tentativa nativa, inclusive a repetição,
o `retry`, as falhas do executor e a situação dos fixtures e hooks. Com o
estado nativo esperado, confirma uma falha funcional apenas quando o erro
terminal corresponde à comparação e as fases técnicas se completaram.
Um teste que prossegue após engolir uma divergência gera evidência
inconclusiva. Uma fase ignorada permanece pendente e a função da fase só
começa a executar quando a suíte aguarda ou consome a operação.

### Comparações dentro de uma fase

Aguarde a chamada em `capture.phase('transport', ...)` e faça a comparação com `capture.equal` fora da função de transporte. Se a própria comparação interromper essa função, a captura registra `transport-comparison-failed` e preserva os valores observados. Isso diferencia a divergência de um erro de transporte. Como a fase não se completou, o lote ainda fica inconclusivo. O mesmo princípio se aplica à preparação, à releitura e à limpeza. Relatórios antigos com `transport-failed` exigem revisar o erro nativo e o histórico antes de atribuir a causa.

## Como usar o relatório

A função `convertApiCapture` recebe um objeto JSON schema 1 com `scope`,
`delivery`, `expected` e `report`. O campo `expected` vem do plano congelado e tem
uma entrada com `run`, `caseId`, `repeat` e `retry` para cada tentativa declarada.
O campo `report` vem do reporter. O conversor confere a entrega, os escopos
e as identidades nativas e mantém as tentativas ausentes no conjunto
esperado para conciliação.

O campo `nativeProject` no manifesto identifica o nome exato do projeto
Playwright planejado, por exemplo `api-primary`. Declare esse campo quando há
tentativas de projetos nomeados. Use `""` para o projeto padrão sem nome.
A omissão vale para relatórios com tentativas candidatas apenas do projeto
padrão. Preserve o mesmo projeto nativo no controle e no contraste.

Os resultados de outros projetos aparecem em `foreignAttempts` e ficam fora
do `batch`. Uma execução de `api-mock` com o mesmo ID de uma execução
esperada de `api-primary` deixa a tentativa do primário pendente. O pacote
da fixture também registra o projeto nativo, permitindo detectar um
resultado cujo projeto no relatório difere do que a fixture executou.
Capturas antigas sem esse campo no pacote da fixture continuam legíveis
para o projeto padrão. Projetos nomeados exigem a captura atualizada.

Use `batch` no contrato de diagnóstico. Para o Doctor, forme um par controle
e contraste com entregas separadas e a mesma revisão da suíte. Para o
Forensics, declare a sequência de checkpoints com `stage`, `target`, `field` e
`expected`. Consulte `attempts` para localizar o critério, a fase, os IDs
dinâmicos, o resultado nativo e as comparações que o executor alcançou.
O terminal `skipped` identifica um caso ignorado. Um terminal `interrupted`
deixa o resultado geral da tentativa pendente, inclusive quando houve
comparações válidas antes da interrupção. Se a limpeza falha após uma
divergência medida, a divergência permanece em `attempts` e o `batch` registra
a interrupção técnica.

A marca `promotion` é `manual-review`. Cruze a spec, o plano congelado,
o relatório original e a prova da restauração antes de propor uma
atualização do mapa. A comparação escalar demonstra o valor fornecido à
fixture. A independência da releitura, a origem do esperado e a
propriedade da massa exigem revisão. O recibo independente de limpeza
continua a cargo do ciclo de dados.

## Execução pela linha de comando

Um novo projeto API criado com `--with-data` instala o toolkit 1.4.1 e já inclui o reporter. Ao atualizar uma suíte existente, revise a configuração manualmente e mantenha os demais reporters. Use `['./tools/core/api-capture-reporter.ts', { project: projectIdentity.project, product: projectIdentity.product }]` com `projectIdentity` de `src/support/project-identity.ts`, ou de `src/suporte/project-identity.ts` em suíte nova. Preserve o projeto nativo do Playwright separadamente.

Antes da execução defina `QA_ORGANIZATION`, `QA_ENVIRONMENT`, `QA_TEST_REVISION`, `QA_DELIVERY` (token da entrega) e `QA_RUN` (nome exclusivo da execução). Além de `QA_BASE_URL`, indique em `QA_API_CAPTURE_REPORT` um arquivo novo relativo à suíte, em pasta existente. Sem esse caminho o reporter fica inativo. Não substitua os reporters configurados com `--reporter`.

Congele em `previsto.json` os campos do manifesto exceto `report`. Com o relatório na área de QA, execute `qa automation api capture previsto.json --report coletado.json`. A alternativa `qa automation api capture conjunto.json` recebe o manifesto já com o campo `report`. Confira `foreignAttempts`, o plano, as tentativas esperadas, o resultado nativo e o lote antes de enviar aos diagnósticos. Preserve o arquivo original.
