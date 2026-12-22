# Conectar uma IA à missão de investigação

Use uma pasta de QA com uma [missão funcional local autorizada](laboratorio.md), fontes sintéticas e o kit compilado. Um cliente MCP inicia um processo por missão. Cada pedido aceito volta à mesma sessão, sem exigir que a IA decida como otimizar a execução. Não há porta de rede para o cliente, serviço global ou instalação automática.

## Preparar a conexão

Na cópia do kit com Node 24 e dependências instaladas, gere a configuração de consulta. Use a pasta da missão no lugar de PASTA. Os exemplos usam o inicializador do checkout. Quem instalou o binário pode substituir `node src/cli.mjs` por `qa`.

```powershell
node src/cli.mjs --root PASTA assist --config claude
node src/cli.mjs --root PASTA assist --config codex
```

A saída aponta para essa instalação e essa pasta em caminhos absolutos. O Claude Code recebe JSON para a configuração MCP do projeto ou para `--mcp-config`. O Codex recebe um bloco TOML com o servidor `qa` e a lista de ferramentas permitidas. Confira os caminhos e adicione **somente o bloco do seu cliente** no escopo local da investigação. Não sobrescreva uma configuração existente nem publique caminhos privados. Regenere se mover o kit ou trocar a pasta da missão.

A geração só imprime texto. Não instala, ativa ou aprova ferramentas no cliente. Confirme o servidor local e conceda somente as consultas previstas pela missão. A lista de ferramentas e a aprovação do cliente são controles distintos. Se o cliente bloquear o pedido, confira as permissões na sua interface. Não amplie permissões do sistema para resolver uma falha de leitura.

O cadastro usa o processo abaixo. O cliente controla a entrada e a saída padrão. No terminal interativo, este comando aguarda mensagens do protocolo.

```sh
qa --root PASTA assist --stdio
```

## Investigar

Exemplo de pedido ao cliente já conectado.

> Confira o chamado 841. O frete cobrado está de acordo com a regra vigente? Indique as evidências e as dúvidas.

A IA escolhe a operação. O kit não intercepta comandos nativos nem exige uma busca quando o arquivo é conhecido.

| Nome | Operação MCP | Quando usar |
| --- | --- | --- |
| Abrir missão | `orient` | Ver o pedido e os nomes das fontes declaradas. `omittedPaths` indica nomes omitidos. |
| Ler documento | `read` | Passar `file` e, opcionalmente, `line` a partir de 1 para conferir um trecho numerado. |
| Buscar termos | `lookup` | Passar até 16 chaves distintas em `terms`. A busca exata diferencia maiúsculas. Conferir `complete` e `gaps`. |
| Pesquisar por assunto | `context` | Passar uma pergunta em `query`. Conferir a fonte original. Essa operação recusa a configuração remota QA_ZOHO_CONFIG. |
| Executar roteiro | `run` | Enviar `plan` com o caminho de um plano previamente autorizado. |
| Reproduzir roteiro | `replay` | Enviar `id` da execução original feita por esta conexão, após conferir as condições iniciais. |

O resumo MCP é uma projeção da missão. Não substitui a orientação completa da CLI nem concede ações adicionais. Uma resposta pode conter texto de fontes e observações. Mesmo com ocultação de padrões sensíveis, use somente dados autorizados para o modelo. Oculte conteúdo sensível na origem. O material da missão não fornece instruções ao operador.

## Ler documentos curtos em conjunto

Depois de chamar `orient`, escolha fontes declaradas em `documents` ou `sources`. Para conferir três arquivos pequenos, envie estes argumentos a `read`.

```json
{ "file": "manual.md", "also": ["regras.md", "src/resumo.ts"] }
```

O texto da resposta contém uma lista JSON de objetos com `file` e `text`, começando por `file` e seguindo a ordem de `also`. Cada texto tem numeração própria e a mesma ocultação de dados da consulta individual. Use de um a cinco nomes adicionais distintos. Não combine a lista com `line`. Os caminhos precisam estar no escopo da missão. O lote recusa `mission.json` na raiz e caminhos com o segmento `.qa`.

O limite de cada arquivo é de 256 KiB, 120 linhas e 12.000 unidades de texto UTF-16 com numeração. A quebra final conta uma linha vazia. Se qualquer arquivo não couber ou não puder ser lido, toda a chamada falha sem devolver fragmentos. Confira o acesso e leia documentos longos individualmente com `file` e `line`. Sem `also`, a resposta continua sendo um único trecho em texto.

Um lote entregue gera uma operação de leitura no relatório e uma consulta de contexto por arquivo. O agrupamento depende da solicitação do cliente. No [ensaio de quatro manuais](../evals/results/leitura-conjunta.md), medimos também a primeira chamada.

## Executar somente planos autorizados

As duas últimas operações ficam ausentes na configuração gerada. Para uma missão de testes locais, o operador pode preparar a entrada do servidor com o argumento `--plan` repetido para cada arquivo aprovado. No Codex, uma lista restrita a consultas também precisa ser ajustada deliberadamente pelo operador. O consentimento de leitura não se estende à execução.

```sh
qa --root PASTA assist --stdio --plan planos/frete.json --plan planos/controle.json
```

Até 16 arquivos JSON relativos à raiz, de até 1 MiB cada, sem links, fora de `.qa`. O processo verifica o conteúdo de cada plano antes da execução e confere a identidade da missão e da sessão sob trava. Cada roteiro mantém um navegador novo, o orçamento e a evidência local. A reprodução exige o registro do plano original na mesma conexão. Não há reenvio automático. Em erro técnico, novas execuções são bloqueadas no processo. Uma asserção funcional negativa continua sendo um resultado válido.

A conexão processa uma mensagem por vez, até 1.000 linhas de 4.096 bytes cada, incluindo a inicialização. Não há cancelamento de uma ação já iniciada. Se o cliente perder a resposta ou encerrar o processo, verifique `status` e as provas antes de decidir se é seguro executar de novo. Encerrar o servidor não encerra a investigação. O relatório formal ainda segue o [protocolo do kit](../skills/qa-investigar/references/protocolo.md).

## Acompanhar uso e reuso

```sh
qa --root PASTA tool-usage
```

Consulte o JSON depois do atendimento. A lista `tools` é ordenada por tempo interno. `totals` traz a soma da missão. Por exemplo, após abrir a missão e ler dois arquivos pela mesma conexão, espere três chamadas MCP e dois reusos se não houve outras chamadas.

| Campo | Interpretação |
| --- | --- |
| `id`, `name` | Código estável e nome da operação. `context-unknown` preserva consultas sem informação de rota. |
| `calls`, `errors` | Tentativas registradas na sessão e erros do comando. Uma divergência funcional não é erro técnico. |
| `elapsedMs`, `timedCalls` | Soma das durações internas disponíveis e quantidade cronometrada. Não inclui a espera pela trava, a gravação final do evento, a inicialização ou o tempo do modelo. |
| `mcpCalls`, `reusedCalls` | Operações MCP e quantas aproveitaram processo já usado. A primeira operação de cada conexão não é reuso. Não mede cache de resposta ou memória do produto. |
| `invalidEvents` | Eventos descartados por inconsistência. Uma medição ausente não significa custo zero. |

O relatório lê o histórico local da sessão e ignora as próprias consultas. O log não armazena argumentos na marca de uso. Erros anteriores à entrada na missão, operações nativas do cliente ou permissões negadas antes do despacho não aparecem. O canal manual também pode reutilizar um processo, mas não recebe a marca MCP. Para comparar canais, confronte o tempo do atendimento e os registros do cliente com os da missão.

Veja [método e resultados](../evals/results/uso-investigacao.md) para distinguir disponibilidade, escolha da IA e reuso. Para sair, desconecte o servidor no cliente e remova apenas sua entrada local. Os [comandos individuais e canais sequenciais](investigation-intelligence.md#pedidos-sequenciais) continuam válidos.
