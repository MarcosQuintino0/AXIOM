# Experimentos declarativos

`runExperiment({ url, steps, outDir, timeoutMs })` abre `url` em uma sessão Chromium nova, executa até 100 passos em ordem (até 1.500 se todos forem `api` ou `assert`) e captura a tela final. `timeoutMs` limita abertura, passos e observação final, com padrão de 30.000 ms e máximo de 120.000 ms. Cada passo tem até 4.500 ms. A coleta de evidências pode usar tempo adicional. `outDir` recebe os artefatos e deve ser exclusivo para cada execução. Sem `outDir`, o executor cria uma pasta temporária.

A URL inicial aceita HTTP(S) para `localhost`, `127.0.0.1` ou `[::1]`. As requisições e os redirecionamentos do navegador precisam usar o mesmo protocolo, host e porta. WebSockets e service workers são bloqueados. `api` compartilha cookies com o navegador, retorna o status e a resposta JSON da requisição e encerra ao receber um redirecionamento. O executor registra tentativas de carregar recursos externos.

## Passos

Para receber só parte do manual use `actions api,assert` ou outro conjunto de até oito ações.

Cada objeto tem um `action`. Ações com `target` aceitam uma string CSS ou um objeto `{css}`, `{role,name?,exact?}`, `{label,exact?}`, `{text,exact?}` ou `{testId}`. `exact` tem padrão `true`.

| `action` | Campos adicionais | Valor observado |
| --- | --- | --- |
| `snapshot` | — | `{url,title,aria,truncated}` com árvore acessível de até 12.000 caracteres |
| `controls` | `target` opcional de um contêiner único | `{count,controls}` até 32 campos ou botões visíveis com tipo, rótulo aproximado, estado e seletor CSS do DOM atual. Consulte de novo se o formulário mudar. |
| `cells` | `target` de uma única linha visível | Lista de textos de células diretas da linha. Compare como lista ou pelo índice salvo, preservando os limites entre os valores. |
| `session` | `name` (`primary` ou `secondary`), `timezoneId`, `time`, `width` e `height` opcionais ao abrir | — |
| `clock` | `time` no formato ISO 8601 com `Z` ou deslocamento UTC explícito | — |
| `viewport` | `width`, `height` em pixels CSS, entre 1 e 4.096 | — |
| `geometry` | `target` opcional para um elemento único, padrão `html` | `{viewport,rect,client,scroll,overflow,outside,clipped}` |
| `inspect` | `target` único | Visibilidade, foco, índice de tabulação, contraste estimado, dimensões, fonte, recorte e acesso ao centro pelo ponteiro. |
| `formAudit` | `target` opcional | Examina até 60 elementos visíveis ou ocultos na ordem do DOM e sugere sinais de contraste, teclado, recorte e obstrução em elementos ativos. Confira `truncated`. Reproduza com inspect ou uma ação real antes de relatar. |
| `offline` | `enabled` booleano | — |
| `network` | `rule`, `url` exata, `effect` (`hold`, `delay` ou `abort`), `ms` para `delay` | — |
| `networkWait` | `rule`, `state` (`matched`, `holding` ou `completed`, padrão `completed`) | `{rule,url,method,effect,state,status}`. `status` é disponibilizado após resposta HTTP |
| `networkRelease` | `rule` de retenção no estado `holding` | — |
| `navigate` | `url` relativa à página atual ou absoluta | — |
| `reload` | — | — |
| `click` | `target` | — |
| `fill` | `target`, `value` string | — |
| `select` | `target`, `value` string ou lista de valores das opções | Valores selecionados |
| `check` | `target`, `checked` booleano, padrão `true` | — |
| `press` | `target`, `key` no formato Playwright, como `Enter` | — |
| `wait` | `target` e `state` (`visible`, `hidden`, `attached`, `detached`), `target` e `changedFrom: {"ref":"antes"}` ou `ms` (0 a 4.000) | changedFrom devolve o primeiro texto visível, não vazio e diferente do anterior. Verifique o estado final com assert. |
| `text` | `target`, `all` opcional | Texto visível com espaços externos removidos. Com `all: true`, lista em ordem do DOM |
| `api` | `url` relativa à origem ou absoluta, `method` (`GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`), `body` JSON, `pathSegments`, `query` e `resolveRefs` opcionais | `{status,body}`. `GET` é o padrão, corpo vazio vira `null`, resposta limitada a 256 KiB |
| `download` | `target` que dispara o download | `{rows,artifact}`. CSV UTF-8 com vírgulas, até 256 KiB, com cabeçalho na primeira linha quando presente |
| `assert` | `actual`, `operator`, `expected`. Opcional `eventuallyMs` de 200 a 3500 para `actual.target` | Com janela, relê apenas o DOM até o esperado ficar estável por 100 ms. Se terminar instável, registra erro técnico. Antes de conferir ausência ou um valor que já existia, comprove a conclusão da operação. |

Use `saveAs` para guardar o valor de um passo. Cada nome é único. Um operando `{ "ref": "observacao", "path": ["campo", 0] }` lê o valor salvo. Omita `path` para ler o valor inteiro. Caminhos usam chaves de objetos ou índices de arrays.

## Duas sessões e condições do navegador

`primary` abre automaticamente. Para configurar seu fuso, relógio ou viewport desde a primeira navegação, comece o plano com `session` e `name: "primary"`. O primeiro passo `session` para `secondary` abre a URL inicial em um segundo contexto. Cada contexto tem seus próprios cookies, armazenamento, navegação e controles de rede. Passos seguintes com `session` e somente o nome recuperam a página já aberta. `api` usa os cookies da sessão ativa. A aplicação pode compartilhar estado no servidor entre sessões. Referências a observações salvas são globais no plano.

Use um identificador IANA em `timezoneId`, como `America/Sao_Paulo`, e um instante explícito em `time`, como `2025-01-01T02:00:00Z`. O relógio fixa a data e o horário vistos pelo JavaScript da página, inclusive após nova navegação. Use `clock` para mudar o instante na sessão ativa. Timers da página, relógio do servidor, rede e orçamento do executor continuam em tempo real. Para validar uma tela que lê o horário no carregamento, configure a sessão antes de abrir a página ou use `clock` seguido de `reload`.

O viewport altera as dimensões da página em pixels CSS. Ele mantém as demais características do Chromium. `geometry` mede o documento ou um alvo único no estado atual, sem rolar até ele. `rect` traz `x`, `y`, `width` e `height` relativos ao viewport. `viewport`, `client` e `scroll` trazem `width` e `height`. `overflow.x` e `overflow.y` registram quantos pixels o conteúdo excede a caixa interna do alvo. `outside` sinaliza que o retângulo passa dos limites visíveis do viewport. `clipped` sinaliza que ele passa do espaço interno de um ancestral com `overflow` de recorte ou rolagem. Ambos têm booleanos `x` e `y`. As medidas usam retângulos CSS alinhados aos eixos e são mais precisas em caixas sem transformações. Cubra visibilidade, sobreposição, `clip-path` e efeitos visuais com observações próprias.

`offline` simula a indisponibilidade de rede no navegador da sessão. Use `enabled: false` para restaurar a conexão. A ação `api` usa o cliente HTTP direto e continua acessível durante a simulação. Para testar a reação do produto, acione a interface enquanto a sessão estiver offline e observe o resultado antes de reconectar.

## Latência e falha de uma resposta

`network` arma uma regra para o próximo GET iniciado por Fetch ou XHR na sessão ativa. Informe a URL completa ou um caminho relativo à origem, incluindo a query string que o produto usa. A URL deve coincidir exatamente após normalização e usar a origem da missão. Use um nome único por sessão com até 40 letras ASCII, dígitos, hífens ou sublinhados. As regras abrangem requisições da página e preservam a política de origem do executor.

- `hold` obtém a resposta real e segura sua entrega à página até `networkRelease`. Use `networkWait` com `state: "holding"` antes de liberar. O servidor processa o GET assim que o recebe. Cookies da resposta são aplicados ao entregá-la ao navegador.
- `delay` obtém a resposta real e aguarda de 1 a 4.000 ms antes de entregá-la, dentro do orçamento restante. O atraso ocorre em tempo real.
- `abort` simula falha de conexão antes de enviar a requisição ao servidor. Aguarde `completed` para confirmar a intervenção.

Se o plano chegar ao fim com uma regra pendente, o executor retorna `error`. `networkWait` sincroniza com o estado da entrega, e um `wait` no DOM sincroniza com o processamento da resposta pela página. Para ordenar respostas concorrentes, acione a primeira leitura, aguarde `holding`, acione a leitura seguinte, observe seu resultado e só então libere a primeira resposta. Cada regra se aplica uma vez. Navegação, arquivos, métodos diferentes de GET e chamadas diretas com `api` seguem seu fluxo regular. Redirecionamentos para outra origem são bloqueados.

## Dados criados durante o plano

Use `pathSegments` para acrescentar segmentos codificados a uma `url` literal da origem. Cada segmento aceita um texto, um inteiro seguro ou uma referência que produza um desses valores. Os segmentos `.` e `..` e textos vazios são inválidos. `query` recebe campos de texto, booleanos, números finitos ou referências a esses valores. Campos definidos em `query` substituem parâmetros de mesmo nome na URL. Em `body`, `resolveRefs: true` ativa a leitura de referências em propriedades e arrays. O modo padrão envia o JSON informado literalmente.

```json
[
  {"action":"api","method":"POST","url":"/items","body":{"name":"Exemplo"},"saveAs":"created"},
  {"action":"api","method":"PATCH","url":"/items","pathSegments":[{"ref":"created","path":["body","id"]}],"body":{"name":"Exemplo atualizado"},"saveAs":"updated"},
  {"action":"assert","actual":{"ref":"updated","path":["status"]},"operator":"equals","expected":200}
]
```

## Asserções

Se um arquivo ou resposta não puder ser interpretado, verifique o conteúdo original com `"format":"text"` na ação `download` (campo text) ou `api` (campo body), com o mesmo limite de tamanho. Compare com a regra do formato e com uma amostra válida antes de atribuir o erro ao sistema.

Em api, use `"format":"csv"` para receber em body as linhas CSV como listas de textos. O padrão é JSON.
Em referências, após path, `column` extrai um campo ou índice de cada linha. O campo opcional `aggregate` aceita `count` para contar elementos ou `sum` para somar inteiros seguros. Por exemplo `{"ref":"r","path":["body","rows"],"column":"value","aggregate":"sum"}`. Compare conjuntos com o mesmo escopo e confira se a resposta inclui todas as páginas.

Use valores JSON literais ou referências em `actual` e `expected`. `actual` também aceita `{target,property}`, com `property` igual a `text` (padrão), `texts`, `value`, `checked`, `visible` ou `count`. `count`, `texts` e `visible` medem o estado no momento da asserção. Use `wait` ou outro sinal do produto antes de medir uma atualização assíncrona.

| `operator` | Critério |
| --- | --- |
| `equals` / `notEquals` | Igualdade profunda ou diferença. Arrays preservam a ordem |
| `sameMultiset` | Duas listas com os mesmos elementos e as mesmas quantidades de cada item, em qualquer ordem |
| `notContains` | Ausência de substring ou elemento profundamente igual. Com `eventuallyMs`, exige estabilidade ao fim da janela. Confirme separadamente a conclusão da operação. |
| `contains` | Substring em um texto ou elemento profundamente igual em uma lista |
| `greaterThan` / `lessThan` | Comparação estrita entre números finitos |

Capture um estado inicial e use a referência desse valor para verificar uma mudança. Para testar persistência, salve o estado após a ação, recarregue e compare o novo estado com o valor salvo.

## Evitar erros de execução

Depois de `press` com Tab, use `inspect` no próximo campo e confira `focus` com uma referência salva. Os campos `centerReceivesPointer`, `clippedX`, `clippedY`, `outsideViewport` e `fontPx` ajudam a verificar obstruções e responsividade. O contraste compara as cores CSS sólidas do texto e do fundo. O valor `null` indica fundo complexo ou indefinido. Valide os pixels finais e o requisito antes de concluir. O teste não certifica conformidade de acessibilidade.

Antes de agir sobre uma lista, confira quantos itens correspondem ao seletor. Restrinja a ação à linha identificada por uma chave única. Quando esperar uma atualização, use o estado terminal da operação e verifique a ordem observada. Uma espera vencida sozinha não confirma defeito.

## Resultado

- `status` é `passed` se todos os passos e a observação final concluírem, `failed` para comparação não satisfeita e `error` para problemas de execução.
- `observations` contém os passos concluídos, seus valores e tempos. A seleção de sessão e os passos após a abertura de duas sessões incluem `session`. `error.step` identifica a etapa interrompida, com `0` para a preparação ou abertura padrão e `steps.length + 1` para a observação final.
- `finalSnapshot`, `artifacts.screenshot` e `artifacts.trace` se referem à sessão ativa no encerramento. Quando as duas sessões estão abertas, `artifacts.traces` aponta para seus arquivos separados. `artifacts.log` aponta para o registro comum. `logs` inclui até 80 eventos e `droppedLogs` conta eventos adicionais. `durationMs` mede a execução completa.

## Persistência local

Somente quando o operador autorizar SQLite sintético na missão, por exemplo com `"database":{"path":"data/qa.sqlite","tables":{"items":["id","qty"]}}`, use o passo `{"action":"database","table":"items","columns":["qty"],"where":{"id":1},"saveAs":"db"}`. Compare com `{"ref":"db","path":["rows",0,"qty"]}`. Confira hasMore antes de calcular totais. A leitura restringe tabelas físicas e colunas, exige de 1 a 6 igualdades e retorna até 12 colunas e 30 linhas. Não aceita SQL livre.

## Verificações interrompidas

Se um experimento parar antes de concluir as asserções, `run` e `digest` listam em `uncheckedAssertions` os números dos passos sem resultado. Uma comparação divergente concluída não entra na lista. Uma comparação que expirou entra. Identifique a precondição, confirme o estado e separe regras independentes na retomada. O fechamento recusa relatos cuja única observação do produto ficaria depois da interrupção.
