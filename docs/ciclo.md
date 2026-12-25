# Chamados, reteste e regressão

Execute os comandos na raiz da missão ou use `--root PASTA`. A missão precisa autorizar uma aplicação local (`environment: "lab"`, `authorized: true`). As operações preservam o relatório fechado da investigação e registram o ciclo em `.qa/bugs/<achado>/`.

## Quando a preparação precisa ser conferida de novo

Uma regressão deve preservar as verificações funcionais que passaram antes da falha original. Mantenha a ordem, os valores esperados e a origem das observações. Esperar um elemento aparecer não comprova seu conteúdo.

Após recarregar, confirme de novo o estado na página atual. Quando o plano contém a comparação direta de tela apenas antes da recarga, a geração pode repetir essa leitura já revisada antes da asserção central. Isso altera a numeração dos passos. O arquivo de passos registra o plano efetivo e o recibo associa as posições em `guards`. A geração não repete ações de preparação para preencher essa lacuna.

Se a regressão perder uma verificação, revise o plano. Testes antigos sem essas provas deixam de valer para a seleção e a restauração. Preserve o arquivo anterior e escolha outra saída para a nova validação. Uma leitura de tela ainda exige evidência complementar quando a regra depende de persistência ou autoria de uma operação.

## Chamado local

```powershell
node src/cli.mjs handoff F1
node src/cli.mjs review revisao.json
node src/cli.mjs bug F1
```

O revisor confirma a divergência após reprodução independente e registra `finding`, `verdict`, `reviewer`, `reason` e `reproduction`. `bug` exige o último veredito `confirmed` para o relatório fechado, confere o SHA-256 dos planos e resultados citados e gera `bug.md` e `bug.json`. Repetir o comando abre o chamado existente. O ciclo bloqueia outro chamado ligado à mesma asserção falha do mesmo experimento. Manifestações em experimentos diferentes exigem deduplicação na revisão. Os arquivos ficam disponíveis para revisão local.

## Reteste na versão corrigida

```powershell
node src/cli.mjs retest F1 reteste.json
node src/cli.mjs retest F1
```

Informe a versão instalada e como restaurou a massa sintética. A URL mantém o caminho, parâmetros e fragmento da missão original. O operador identifica a versão instalada e garante que o servidor indicado corresponda a ela.

```json
{
  "url": "http://127.0.0.1:3002/",
  "version": "v2",
  "setup": "Restaurar o cenário sintético de registro e conferir que a fila está vazia",
  "prerequisites": ["E1"]
}
```

Quando os passos de reprodução citam execuções preparatórias, informe seus IDs em ordem original. Cada execução precisa ter precedido o defeito e conter uma asserção aprovada. Use preparações seguras para repetir com a massa restaurada. Cada execução inicia um contexto Chromium limpo, portanto a preparação entre execuções depende de estado persistido no servidor. Se o fluxo depender de sessão ou estado do navegador, a reprodução precisa incluí-lo no próprio plano.

O reteste repete os planos registrados e confirma os resultados esperados da preparação. `fixed` exige execução concluída com aprovação da asserção que falhou e o mesmo valor esperado. `still-failing` exige a mesma falha, com a mesma asserção e valores. Erros de abertura, preparo, tempo, seletores ou mudanças na comparação ficam como `retest-inconclusive`. Achados observacionais podem gerar chamados. Para retestá-los por este comando, registre e revise uma reprodução com asserção. Cada tentativa guarda a preparação, os resultados, o critério de comparação e seus hashes na pasta local do chamado.

## Regressão permanente

Parta de uma reprodução mínima que você possa executar de um estado conhecido. Identifique a origem da regra, verifique os seletores e projete ações de preparação e verificações que comprovem a massa. Termine com uma asserção que observe o defeito e mantenha o comparador e o esperado comprovados na investigação. Considere os outros testes da suíte e use identificadores sintéticos ou dados de um ambiente restaurável. Confirme `synthetic` somente após revisar todos os campos e passos.

```json
{
  "title": "Mostra o estado salvo ao reabrir",
  "reviewer": "Equipe de QA",
  "rationale": "O estado mostrado após reabrir é o resultado da operação de salvar",
  "fixture": "Restaurar o registro sintético 17 antes da execução",
  "synthetic": true,
  "steps": [
    { "action": "click", "target": { "testId": "save-record" } },
    { "action": "wait", "target": { "role": "status", "name": "Operação concluída" } },
    { "action": "reload" },
    { "action": "assert", "actual": { "target": { "testId": "record-state" } }, "operator": "equals", "expected": "Salvo" }
  ]
}
```

```powershell
node src/cli.mjs automate F1 regressao.json
node src/cli.mjs automate F1
```

Um reteste vigente aprovado libera a validação. Mantenha as duas versões disponíveis em origens locais distintas e restaure a massa de cada uma. Por padrão são usadas as instâncias da investigação e do reteste. Informe `baseline` ou `fixed` com `{ "url": "...", "version": "..." }` para apontar à instância correspondente em outra porta. Use caminhos relativos à origem nos passos, como `/registros/17`. O validador executa a regressão nas duas versões e gera o teste quando a asserção central reproduz a falha original, inclusive seus valores, e o cenário passa na corrigida. Uma validação rejeitada registra os resultados para revisão.

O teste padrão fica em `qa-regressions/f1.test.mjs` na raiz da missão de QA. O campo `output` aceita apenas arquivos `.test.mjs` dentro de `qa-regressions/`, inclusive subpastas sem links. A restrição também se aplica à restauração de testes gerados. Para testes antigos fora dessa pasta, preserve o registro original e faça uma nova validação na área de QA. O registro local contém os hashes dos passos e do teste gerado. O teste usa `node:test`, recebe `QA_BASE_URL` e executa os passos pelo pacote `axiom-qa/regression`. Instale dependências somente no projeto de automação autorizado e separado dos fontes do produto.

```powershell
npm install --save-dev C:\QA-inteligence
npx playwright install chromium
$env:QA_BASE_URL = 'http://127.0.0.1:3002/'
node --test qa-regressions/f1.test.mjs
```

Testes gerados antes da mudança de nome importam `qa-intelligence/regression` e continuam válidos. Um projeto que já tem esse pacote não precisa mudar nada. Em uma instalação nova que também roda testes antigos, instale o mesmo pacote com os dois nomes:

```powershell
npm install --save-dev qa-intelligence@file:C:\QA-inteligence
```

Use massa sintética também no ambiente. O pacote rejeita padrões reconhecíveis de dados pessoais e segredos nos passos e no texto da regressão. Capturas, traces e resultados gravados em `.qa/` podem conter o estado completo da aplicação e ficam na pasta local de evidências.

## Integridade e seleção

Se o experimento original ler o banco, o reteste requer databasePath para o banco corrigido dentro da pasta da missão, com as mesmas permissões de leitura. Uma regressão permanente não pode depender dessa consulta privilegiada. Prepare uma reprodução pelas interfaces do produto antes de gerar o teste.

A comparação central preserva os seletores, operador, projeções e ações de origem de observações salvas. Usar outro seletor com os mesmos valores reprova a validação. Uma mudança de seletor exige verificar novamente a reprodução. O revisor continua responsável por conferir a preparação e o vínculo funcional com o defeito.

O comando suite lista as regressões elegíveis da missão por afinidade textual com as mudanças. A ordem ajuda a escolher testes, sem provar o impacto. Para executar use suite arquivo.json com uma seleção explícita.

```json
{"execute":true,"synthetic":true,"version":"v3","url":"http://127.0.0.1:3003/","findings":["F1"]}
```

O executor verifica evidências e o arquivo gerado, reproduz o plano declarativo e registra cada resultado em .qa/suites. Um reteste interrompido ou uma revisão revogada retira o teste da seleção. Quando um reteste antigo não tem nenhum resumo dos arquivos de passos, a seleção automática omite essa regressão e preserva as demais. Uma seleção explícita que inclua a regressão indisponível falha antes de executar. Se apenas parte dos resumos faltar ou uma prova divergir, investigue a inconsistência antes de usar a seleção. Use massa isolada por teste quando houver mutações.

O campo `accounting` distingue o inventário do relatório, os achados fora do pedido, os indisponíveis, os selecionados, os executados e os restantes. A execução exige uma lista explícita de itens elegíveis e recusa pedidos indisponíveis antes de criar o arquivo. Na listagem, a conclusão fica como `not-run`. Em `suite.json`, confira também a interrupção e o último resultado gravado. O campo `passed` cobre apenas a seleção executada. Uma divergência na comparação central pede confirmação. Falhas antes dessa comparação deixam a regra de negócio sem conclusão.

## Compartilhar a decisão entre missões

Em uma missão assistida, confirme organização, produto, versão, ambiente, perfil, componentes, critério e revisão. Com autorização para as fontes da entrega, consulte a [regra e a prova](mapa-cobertura.md#consultar-um-critério). No planejamento, uma [referência de risco](risco-planejado.md) indica o que examinar. Preserve no registro local o identificador do critério e a origem da expectativa separadamente do resultado. Sem permissão ou em avaliação cega, mantenha o fluxo isolado. Não abra o acervo.

| Etapa | O que conferir | Onde fica a evidência |
| --- | --- | --- |
| Investigar | A ação concluída, o registro certo, o efeito esperado e a observação dentro do prazo | Plano, resultado e relatório fechado na sessão de origem |
| Revisar | Fonte independente e novo controle em estado restaurado, sem a hipótese de causa do autor | Execuções do revisor em sessão separada. O operador registra o parecer com `review` na origem |
| Relatar | Último parecer para o mesmo relatório, impacto comprovado e duplicatas por efeito | Chamado local gerado por `bug` |
| Retestar | Versão instalada, massa comparável, preparações e mesma asserção | Tentativa nova em `retests`, preservando a falha anterior |
| Reutilizar | Comparação original, passos do reteste, recibos e resultados íntegros | Teste autorizado, seleção de regressão ou rascunho local de entrega |

Antes da revisão, o operador prepara apenas a tarefa observável, a condição de entrada e a referência normativa autorizada. A saída completa de `handoff` pode conter o desfecho e detalhes do autor. Não a entregue ao revisor antes de ele registrar a própria observação. Depois, confronte os resultados e peça que o revisor cite a sessão e o controle em `reproduction`. O comando aceita uma declaração. Para afirmar independência, confira também a separação de contexto, as execuções e a origem do controle.

Para usar uma correção, confira a versão instalada e os dados da tentativa. A [verificação do reteste](arquitetura/decisoes/0011-reteste-verificavel.md) protege o vínculo entre a falha e os registros que sustentam a decisão. Se faltarem arquivos ou a preparação tiver mudado, mantenha a pendência. Não edite o recibo nem altere a versão rotulada para fazer a validação passar. Uma comparação aprovada em uma camada não resolve outra. Uma mudança da expectativa exige revisar o critério antes de atribuir uma correção.

## Conferir uma sessão de revisão

Uma confirmação declarada em `review` contém o relato do revisor. Para conferir a origem, uma integração programática pode fornecer `reviewEvidence` no contexto da missão. A [interface de evidência](../src/contracts/review-evidence.ts) exige que o integrador consulte registros próprios. O revisor envia apenas os identificadores em `verification`.

| Identificador | O que conferir |
| --- | --- |
| session | Outra sessão, encerrada após o relatório de origem, vinculada ao achado e à versão exata do relatório. |
| control | Execução de controle designada pela fonte de confiança. |
| source | Execução distinta que observou o efeito. |

O integrador precisa conferir a identidade de quem revisa, preservar o isolamento e verificar se o controle distingue as hipóteses. Os resumos permitem detectar reutilização literal de planos e resultados. Uma execução diferente pode investigar a pergunta errada.

A CLI comum não fornece essa fonte e recusa solicitações de verificação. Omitir o campo produz um registro declarativo. Não retire o pedido para contornar uma falha de verificação. Consulte a fonte original e preserve a limitação no parecer. A avaliação cega continua exigindo confirmação independente e revisão humana conforme seu protocolo.

## Recuperar uma sessão revisada

Preserve juntos `reviews.json` e `reviews.checkpoint.json` no diretório da sessão. Se restaurar apenas o histórico antigo, os achados sem a decisão vigente deixam de contar no custo e de autorizar o uso da evidência. Os demais continuam disponíveis quando ainda correspondem ao último registro. Recupere o par consistente antes de acrescentar outra revisão. Apagar o controle perde a referência de continuidade.

Se uma interrupção ocorrer após escrever a nova decisão e antes de confirmá-la, o achado fica pendente até o próximo registro de revisão concluir a escrita anterior. O mecanismo preserva a leitura de sessões antigas e não detecta uma restauração conjunta de todo o diretório. Veja a [decisão de continuidade](arquitetura/decisoes/0023-continuidade-revisoes.md).
