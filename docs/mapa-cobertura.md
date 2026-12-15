# Mapa de cobertura do produto

Abra o frontend para consultar telas ou o backend para consultar operações. Selecione o módulo e abra a linha desejada. O ícone de informação mostra a fonte, o que o teste compara, o resultado e as pendências. No celular, use **Módulos** para voltar. A navegação usa âncoras, CSS com `:has()` e controles nativos, sem scripts ou conexão. Use o PDF se o visualizador limitar a navegação.

Consulte os [resultados e limites da avaliação](../evals/results/mapa-cobertura.md) para entender o que foi testado.

## Experimente com dados sintéticos

Com Node 24, na raiz da distribuição local, depois de `npm ci`, execute um destes comandos. Para o PDF, prepare o Chromium do Playwright conforme os [padrões](engenharia/padroes.md).

```sh
node src/cli.mjs --root examples/product-map product-map scan sources.json
node src/cli.mjs --root examples/product-map product-map render catalog.json
node src/cli.mjs --root examples/product-map product-map pdf catalog.json
```

O primeiro lê o [inventário de exemplo](../examples/product-map/sources.json) e monta um rascunho. Os outros dois usam um [catálogo já revisado](../examples/product-map/catalog.json) fictício para mostrar como fica o resultado. Confira em **Pedidos** a diferença entre uma verificação que falhou e um critério sem automação.

Cada comando informa a nova pasta em `directory`, dentro de `.qa/product-map` na **área de QA**. Os produtos sob avaliação permanecem em leitura. Não execute com a raiz apontando para o produto. Ambos os HTML incluem as duas camadas para funcionar como arquivo único. O nome indica qual abre primeiro. Os PDFs são separados por camada, com telas e testes expandidos. `report.json` preserva o resultado estruturado. O campo `fingerprint` identifica os bytes desse relatório.

## De repositórios separados ao primeiro mapa

1. Na pasta de QA, crie um arquivo seguindo o exemplo de inventário. Informe a entrega e liste cada arquivo autorizado em `sources`. Defina `id`, `kind`, `path` relativo e, opcionalmente, `module` e o apelido `root`. Sem apelido, a origem é a área de QA. Os caminhos são relativos à raiz indicada, inclusive nos arquivos de configuração aninhados.
2. Conceda as raízes externas explicitamente na chamada. Por exemplo, para arquivos com `root` igual a `web` e `api`, use `node src/cli.mjs --root C:/qa product-map scan fontes.json web=C:/apps/web api=C:/apps/api`. O arquivo de fontes não concede permissão para escolher pastas absolutas. O inventário não executa o código, acessa a rede nem segue referências.
3. Leia `inventory.json`. Há sinais por origem, linhas ou ponteiros quando disponíveis, hashes de conteúdo, limites, fontes parciais e arquivos indisponíveis. `draft.json` cria candidatos para operações e telas reconhecidas. Ele não confirma que esses itens são regras. Trate arquivos ausentes e áreas sem inventário como perguntas em aberto.
4. Copie o rascunho para um novo `catalogo.json` na raiz de QA. Use a [skill de inteligência](../skills/qa-inteligencia/SKILL.md) para interpretar critérios, buscar exceções e revisar vínculos. Desdobre cada candidato em efeitos observáveis, atribua IDs estáveis e revise os riscos. Consulte também sinais de documentos, dados e testes que não viraram linhas no rascunho. Preserve `inventory` para rastrear alterações.
5. Execute `product-map render catalogo.json` ou `product-map pdf catalogo.json` com a mesma raiz e as mesmas concessões. Compare os arquivos com a rodada anterior. Um novo arquivo precisa entrar na lista explícita. Uma troca de política geral pede revisão dos módulos dependentes.
6. Ao revisar uma alteração, gere outro inventário, compare os sinais, ajuste os critérios e vínculos pertinentes e registre o novo `inventory` no catálogo somente após a revisão. Não edite os relatórios anteriores. Atualize o identificador de revisão do critério se sua interpretação mudou.

| Tipo | Sinais examinados |
| --- | --- |
| `openapi` | Operações explícitas em paths de OpenAPI JSON |
| `backend` | Rotas literais reconhecidas em código, incluindo padrões de Express, decoradores Python e anotações Spring |
| `frontend`, `html` | Caminhos de navegação, títulos, links e formulários literais |
| `test` | Declarações de testes e pistas de comparações, requisições e interações |
| `document` | Títulos, critérios explícitos, cenários e rotas documentadas |
| `fixture` | Estruturas, campos e tipos de JSON sintético, sem valores de folhas |

Conte como parcial toda fonte analisada apenas por padrões, inclusive um documento lido até o fim. Por exemplo, dois manuais e um arquivo de testes truncado somam três fontes parciais. Consulte `notes` em `inventory.json` para distinguir uma busca por marcadores de um corte por limite.

Há limites de 2.000 arquivos declarados, 1 MiB por arquivo, 32 MiB de texto de entrada por levantamento e 1.000 sinais por fonte. O manifesto de entrada tem limite de 16 MiB. Divida inventários grandes por escopo coerente. Não some percentuais de recortes sobrepostos. Interfaces dinâmicas, arquivos gerados, anotações herdadas, combinações de prefixos e regras informais exigem inspeção adicional.

## Como calcular o percentual

Use o número de **critérios aprovados para automação com pelo menos uma comparação automatizada revisada** dividido pelo número de **critérios aprovados para automação**. A unidade é o ID estável do critério. Repetições de teste não aumentam o numerador. No módulo, some critérios, sem tirar a média das porcentagens das telas. Sem critérios elegíveis, mostre “Sem base”. As frações descrevem somente o recorte catalogado.

- Uma automação revisada que ainda não rodou na entrega continua tendo cobertura de automação. Sua execução aparece separada. Uma verificação manual pode fornecer prova atual sem dar crédito à automação.
- Uma falha atual não remove uma comparação válida. Preservar o esperado até rever a regra. Passar e falhar no mesmo contexto gera instabilidade. Um desvio é sinal para reprodução, sem confirmação automática de defeito.
- O número de verificações atuais considera resultado conclusivo ou instável, revisão, versão do teste, ambiente, perfil e todos os componentes da entrega. Uma execução de outra revisão fica no histórico. O relatório mantém a lista das tentativas.
- `pending` mostra regras sem aprovação vigente. Em uma mudança de escopo, revise também o denominador, pois retirar uma regra da base pode aumentar o percentual sem criar um único teste.

## Contrato do catálogo

O [contrato TypeScript](../src/contracts/product-map.ts) e o exemplo de catálogo descrevem o formato 1. Preencha as listas, mesmo quando vazias.

| Campo | Decisão |
| --- | --- |
| `delivery` | Identifique organização, produto, versão, ambiente, perfil e mapa de revisão por componente. Nunca reutilize o identificador de um produto para outro. |
| `criteria` | Um ID por efeito, camada, módulo, área, operação opcional, revisão, expectativa, fonte, risco e modo. Use `candidate`, `conflict`, `stale` ou `approved`. Aprovação requer revisor. O modo `manual` fica fora do denominador de automação. |
| `bindings` | Ligue cada critério e revisão à comparação que o teste realmente faz. Um vínculo `reviewed` exige revisor e `assertion`. Guarde o nome do teste e sua revisão, inclusive quando houver várias verificações. Use `declared` para pistas e `rejected` para associações recusadas. |
| `observations` | Registre uma execução por vínculo e tentativa, com `run`, entrega, revisão do teste, `checked` e resultado. Não afirme que uma comparação ocorreu só porque o relatório externo marcou sucesso. Use IDs de execução com o nome do provedor quando houver mais de uma origem. A identidade inclui também vínculo, revisão do teste e entrega. |
| `inventory` | Opcional. O levantamento de origem vincula um arquivo e uma lista de revisões. Alteração, inclusão, desaparecimento ou falha de leitura suspende o crédito do módulo declarado. Uma origem sem módulo afeta todo o recorte. O campo `changes` informa quais origens exigem atenção. |

Para atribuir verificação atual, inclusive manual, a comparação precisa estar registrada em `assertion`, com revisor, estado `reviewed` e a revisão vigente do critério. Uma execução sem a descrição do que foi conferido fica inconclusiva. Observações de outra organização ou produto interrompem a geração inteira. Separe os catálogos antes de importar. Para resultados externos, normalize as declarações antes de usar o catálogo. O comando valida a estrutura e a consistência. A pertinência semântica de um vínculo externo e a independência do revisor são responsabilidade da revisão. Não use o próprio valor observado como fonte normativa. Um nome igual ou um status HTTP de sucesso não bastam.

## Reaproveitar a base de conhecimento e as missões

Opcionalmente, adicione `knowledge` com `scopeFile` apontando para o arquivo de escopo da [base local](engenharia/conhecimento-produtos.md) e uma lista `references`. Cada item indica `criterion`, `item` (ID da regra), `decision` (ID do parecer) e `digest` da regra. Para esses critérios, a visão autorizada substitui a aprovação local. A expectativa precisa coincidir com o texto revisado. Parecer vencido, refutação, mudança ou conflito retiram a aprovação. Ausência da regra no recorte autorizado retira a linha e seus vínculos do relatório. `withheld` informa a quantidade de critérios omitidos. A revogação não recolhe um HTML já entregue. Controle a circulação dos arquivos anteriores.

Para importar uma [missão de QA](cobertura.md) na mesma raiz, inclua `sessions`. Cada sessão informa `path` relativo da pasta, `session` e `missionHash` do estado, e uma lista `links`. Cada referência indica `binding`, `rule`, `link`, `run`, `step` da asserção a partir de 1, `planHash` e `resultHash` quando houver resultado. Na criação da missão, antes de registrar as execuções, inclua `mapDelivery` com a identidade completa de `delivery`. A sessão registrada precisa corresponder ao projeto, ambiente e versão. Missões antigas continuam utilizáveis em seu fluxo original. Sem essa identidade gravada, o importador recusa atribuir a execução a uma entrega. Não edite a missão após o registro.

Copie os hashes dos artefatos registrados e fixe no vínculo o hash do plano como `testRevision` e o passo exato como `sessionStep`. Use como expectativa o enunciado revisado da regra no mapa de missão. Uma referência a outra regra ou outro passo não sustenta o vínculo. Para histórico, a sessão pode indicar a própria `delivery` anterior do mesmo produto. Sem ela, o importador exige igualdade com a entrega atual. Os resultados atuais e históricos de cada tentativa são distintos. Reserve os vínculos com `sessionStep` para observações da missão. Para a mesma regra com resultados externos, use outro vínculo.

A ponte relê o plano e o resultado em modo de leitura. Referência ausente, tentativa de salvar uma ação sem resultado ou valor esperado capturado da aplicação impedem o crédito. Procurar texto vazio em uma string também não comprova comportamento. A busca por um elemento vazio é válida para uma captura de lista ou uma leitura de tela com `texts`. Para confirmar uma execução de `texts`, o resultado registrado deve ser uma lista de textos. Esta ponte é conservadora e exige esperado literal. Um erro técnico de execução deixa a prova inconclusiva, inclusive quando a falha ocorre depois do passo, conforme o mapa de missão. Interrupção de uma comparação válida permanece inconclusiva. Hash adulterado interrompe a geração. Missões cegas não alimentam o mapa. Os [testes de missão](../tests/integration/product-map-evidence-session.test.ts) e os [testes de pareceres](../tests/integration/product-map-evidence-knowledge.test.ts) mostram os dois fluxos.
