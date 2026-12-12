# Experimentos declarativos

`runExperiment({ url, steps, outDir, timeoutMs })` abre `url` em um contexto Chromium novo, executa até 100 passos em ordem e captura a tela final. `timeoutMs` limita abertura, passos e observação final, com padrão de 30.000 ms e máximo de 120.000 ms. Cada passo tem até 4.500 ms. A coleta de evidências após falha pode usar tempo adicional. `outDir` recebe os artefatos e deve ser exclusivo para cada execução. Sem `outDir`, o executor cria uma pasta temporária.

A URL inicial aceita HTTP(S) para `localhost`, `127.0.0.1` ou `[::1]`. As requisições e os redirecionamentos do navegador precisam usar o mesmo protocolo, host e porta. WebSockets e service workers são bloqueados. `api` compartilha cookies com o navegador, retorna o status e a resposta JSON da requisição e encerra ao receber um redirecionamento. O executor registra tentativas de carregar recursos externos.

## Passos

Cada objeto tem um `action`. Ações com `target` aceitam uma string CSS ou um objeto `{css}`, `{role,name?,exact?}`, `{label,exact?}`, `{text,exact?}` ou `{testId}`. `exact` tem padrão `true`.

| `action` | Campos adicionais | Valor observado |
| --- | --- | --- |
| `snapshot` | — | `{url,title,aria,truncated}` com árvore acessível de até 12.000 caracteres |
| `controls` | `target` opcional de um contêiner único | `{count,controls}` até 32 campos ou botões visíveis com tipo, rótulo aproximado, estado e seletor CSS do DOM atual. Consulte de novo se o formulário mudar. |
| `cells` | `target` de uma única linha visível | Lista de textos de células diretas da linha. Compare como lista ou pelo índice salvo, preservando os limites entre os valores. |
| `navigate` | `url` relativa à página atual ou absoluta | — |
| `reload` | — | — |
| `click` | `target` | — |
| `fill` | `target`, `value` string | — |
| `select` | `target`, `value` string ou lista de valores das opções | Valores selecionados |
| `check` | `target`, `checked` booleano, padrão `true` | — |
| `press` | `target`, `key` no formato Playwright, como `Enter` | — |
| `wait` | `target` e `state` (`visible`, `hidden`, `attached`, `detached`) ou `ms` (0 a 4.000) | — |
| `text` | `target`, `all` opcional | Texto visível com espaços externos removidos. Com `all: true`, lista em ordem do DOM |
| `api` | `url` relativa à origem ou absoluta, `method` (`GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`), `body` JSON opcional | `{status,body}`. `GET` é o padrão, corpo vazio vira `null`, resposta limitada a 256 KiB |
| `download` | `target` que dispara o download | `{rows,artifact}`. CSV UTF-8 com vírgulas, até 256 KiB, com cabeçalho na primeira linha quando presente |
| `assert` | `actual`, `operator`, `expected` | Comparação realizada |

Use `saveAs` para guardar o valor de um passo. Cada nome é único. Um operando `{ "ref": "observacao", "path": ["campo", 0] }` lê o valor salvo. Omita `path` para ler o valor inteiro. Caminhos usam chaves de objetos ou índices de arrays.

## Asserções

Se um arquivo ou resposta não puder ser interpretado, verifique o conteúdo original com `"format":"text"` na ação `download` (campo text) ou `api` (campo body), com o mesmo limite de tamanho. Compare com a regra do formato e com uma amostra válida antes de atribuir o erro ao sistema.

Em api, use `"format":"csv"` para receber em body as linhas CSV como listas de textos. O padrão é JSON.
Em referências, após path, `column` extrai um campo ou índice de cada linha. O campo opcional `aggregate` aceita `count` para contar elementos ou `sum` para somar inteiros seguros. Por exemplo `{"ref":"r","path":["body","rows"],"column":"value","aggregate":"sum"}`. Compare conjuntos com o mesmo escopo e confira se a resposta inclui todas as páginas.

Use valores JSON literais ou referências em `actual` e `expected`. `actual` também aceita `{target,property}`, com `property` igual a `text` (padrão), `texts`, `value`, `checked`, `visible` ou `count`. `count`, `texts` e `visible` medem o estado no momento da asserção. Use `wait` ou outro sinal do produto antes de medir uma atualização assíncrona.

| `operator` | Critério |
| --- | --- |
| `equals` / `notEquals` | Igualdade profunda ou diferença. Arrays preservam a ordem |
| `sameMultiset` | Duas listas com os mesmos elementos e as mesmas quantidades de cada item, em qualquer ordem |
| `contains` | Substring em um texto ou elemento profundamente igual em uma lista |
| `greaterThan` / `lessThan` | Comparação estrita entre números finitos |

Capture um estado inicial e use a referência desse valor para verificar uma mudança. Para testar persistência, salve o estado após a ação, recarregue e compare o novo estado com o valor salvo.

## Resultado

- `status` é `passed` se todos os passos e a observação final concluírem, `failed` para comparação não satisfeita e `error` para problemas de execução.
- `observations` contém os passos concluídos, seus valores e tempos. `error.step` identifica a etapa interrompida, com `0` para a preparação ou abertura e `steps.length + 1` para a observação final.
- `finalSnapshot` registra a página final quando disponível. `artifacts` aponta para `screenshot.png`, `trace.zip` e `log.json` coletados. `logs` inclui até 80 eventos e `droppedLogs` conta eventos adicionais. `durationMs` mede a execução completa.
