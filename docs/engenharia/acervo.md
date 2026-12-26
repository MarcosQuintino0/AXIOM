# Acervo · conhecer um produto pela primeira vez

A [qa-onboarding](../../skills/qa-onboarding/SKILL.md) ajuda a passar de uma pasta autorizada para uma coleção pesquisável. Peça “Conheça este produto para investigar a devolução de pagamentos”. A skill identifica com você a entrega, as pastas que pode examinar e a área de QA. A operação é local, com um componente por preparação. A leitura de arquivos não executa o sistema nem consulta a internet.

## O que a prévia entrega

Ela agrupa arquivos por nomes e títulos, aponta possíveis jornadas, conta documentos, testes e código, e mostra a origem de cada arquivo selecionado. O objetivo informado ajuda a ordenar a leitura. As sugestões são pistas de organização. Uma classe chamada Reembolso não prova que o estorno é obrigatório. Para levantar rotas e critérios específicos em arquivos declarados, consulte o [mapa de cobertura](../mapa-cobertura.md).

Use uma pasta privada, existente, fora do Git e separada dos arquivos originais. O exemplo a chama de `../qa-vendas`. A pasta `../produto` é a raiz local do componente na revisão autorizada. Antes da leitura, confira a revisão real. A identificação declarada não verifica o Git do produto. Use apenas fontes que possam ser copiadas para essa área. A filtragem automática não garante a remoção de dados pessoais ou segredos.

A skill pode preparar `primeira.json` na área de QA com estas informações. Para uso manual, ajuste o exemplo à sua autorização.

```json
{
  "organization": "norte",
  "product": "vendas",
  "version": "2",
  "component": "backend",
  "revision": "r3",
  "asOf": "2026-12-25",
  "blind": false,
  "folders": ["docs", "src/pagamentos"],
  "objective": "devolução de pagamentos"
}
```

As pastas são relativas à raiz original. Só use `"folders": "all"` quando a leitura da raiz inteira estiver autorizada. Em avaliações cegas a preparação é recusada. Se a revisão local for conhecida e a versão comercial ainda estiver pendente, informe `"version": null`. O rascunho mostra as jornadas e omissões, com `provisional: true`, sem token ou destino. Confirme a versão e refaça a prévia antes de copiar.

Com a AXIOM instalada para desenvolvimento, na raiz da ferramenta, rode em PowerShell:

```powershell
$qa = "../qa-vendas"
$origem = "../produto"
$previa = npm run --silent acervo -- preview $qa $origem primeira.json | ConvertFrom-Json
$previa | ConvertTo-Json -Depth 10
```

Confira `journeys`, `sources`, `omissions`, `outsideSample` e `blockers`. A prévia não escreve na pasta original, não produz a coleção e não altera o banco. Uma seleção parcial pode conter arquivos completos e deixar outros de fora. Para incluir uma jornada omitida, restrinja as pastas e repita a prévia. Interrompa se faltar uma fonte necessária. Sem token não é possível preparar a cópia.

## Da prévia ao banco

Somente após autorizar a cópia, use o token da mesma prévia. Uma mudança da seleção exige nova conferência. Cada pasta publicada é nova e contém as cópias privadas em `inputs/`, a origem em `preparation.json`, o escopo e o catálogo.

```powershell
$copia = npm run --silent acervo -- apply $qa $origem primeira.json $previa.token | ConvertFrom-Json
$pasta = $copia.folder
$revisao = npm run --silent knowledge -- preview $pasta scope.json catalog.json | ConvertFrom-Json
$revisao | ConvertTo-Json -Depth 12
```

Até aqui nenhuma regra foi aprovada. Confira a cópia, as linhas e a revisão dos arquivos originais. Se a entrega mudou depois da cópia, volte ao primeiro passo. O comando de sincronização verifica as cópias. Por isso o exemplo repete a prévia no original imediatamente antes de sincronizar. Só prossiga com autorização de escrita na coleção privada e uma prévia íntegra.

```powershell
$atual = npm run --silent acervo -- preview $qa $origem primeira.json | ConvertFrom-Json
if (!$atual.token -or $atual.token -cne $previa.token -or !$revisao.token -or $revisao.token -cne $copia.knowledgeToken) {
  throw "Origem ou cópia alterada. Revise novamente antes de importar."
}
npm run --silent knowledge -- apply $pasta scope.json catalog.json $revisao.token
if ($LASTEXITCODE -ne 0) { throw "Sincronização recusada." }
npm run --silent knowledge -- context $pasta scope.json catalog.json investigate "devolução de pagamentos"
```

Abra uma nova sessão com a mesma pasta e escopo. Confira se a citação corresponde à linha de origem, à versão e ao efeito esperado. Distinga documentação, implementação observada e decisão revisada. O rascunho não vira regra por repetição. Para atualizar uma base existente ou conferir fontes declaradas manualmente, use o [fluxo assistido](onboarding.md). Não concatene lotes parciais de uma mesma fonte.

## Leitura opcional para cruzar fontes

A consulta comum continua com cinco vagas. Quando a investigação exige cruzar documentos, código e testes, escolha uma das duas leituras com até dez referências. Use uma por vez dentro do orçamento da missão. As duas funcionam também numa coleção já sincronizada. A preparação de outra pasta nunca substitui a coleção anterior.

```powershell
npm run --silent knowledge -- context $pasta scope.json catalog.json investigate "devolução de pagamentos" --limit 10
npm run --silent acervo -- read $pasta scope.json catalog.json "devolução de pagamentos"
```

Prefira a primeira para preservar os diagnósticos completos. A segunda é uma opção para fontes simples. Cada linha em `proofs` indica posição na tabela `sources` (a partir de zero), linha original, texto e impressão de integridade. Confira origem, papel, versão e data. `baseline` conta os trechos da consulta comum com os mesmos limites. Se sobrar espaço e vagas, podem entrar outras citações inteiras. O limite padrão de 6.000 caracteres vale para o JSON compacto sem a quebra final. Já a opção [knowledge --compact](consulta-hibrida.md) elimina uma cópia repetida do contexto e conserva os diagnósticos.

Se houver lacuna registrada, fonte excluída, decisão, conflito, material desatualizado, derivado ou estruturado, ou se a leitura não couber, volte à primeira opção. `incomplete` indica cortes da consulta. Confira também `partial` em `preparation.json` para saber se a coleta deixou material de fora. Uma citação pode ter palavras em comum com a pergunta e ainda faltar a prova. Declare a lacuna. Não use uma coleção parcial para substituir a vigente.

## Pistas experimentais entre documentos

Para procurar uma segunda fonte em coleção simples autorizada, use o recorte assistido da leitura anterior. A pergunta deve vir da tarefa.

```powershell
npm run --silent acervo -- trails $pasta scope.json catalog.json "devolução de pagamentos"
```

O campo `primary` conserva a busca de investigação com limite de 15 resultados. `extras` usa apenas as vagas livres até 15 e o saldo dos 6.000 caracteres do contexto e das pistas. Continuações pertencem ao resultado original. A mensagem e o envelope do comando ficam fora desse orçamento. Termos raros em comum sugerem outras fontes. Confira a origem e a vigência antes de citar. Pode haver pistas irrelevantes. Uma lista vazia deixa a questão em aberto. A leitura usual continua igual.

A preparação ignora diretórios chamados `evals` e `benchmarks` e recusa uma raiz dentro deles. Isso não identifica respostas misturadas a documentos comuns nem remove cópias antigas. Mantenha o material de correção fora das fontes e sem acesso pelo executor. Para localizar verificações em outra camada, consulte o [mapa por assunto](../mapa-cobertura.md#localizar-trabalho-por-assunto).

## Alcance

A coleta deixa de fora pastas chamadas `evals` ou `benchmarks`, inclusive ao pedir diretamente uma subpasta delas. Revise omissões na prévia. Para documentação legítima guardada nesses locais use o cadastro revisado de fontes individuais. Essa precaução por nome não reconhece respostas copiadas em outros locais. No laboratório mantenha o material de correção fora das raízes acessíveis ao operador e entregue somente os arquivos previstos para cada missão.

Textos locais UTF-8 em formatos suportados incluem Markdown, texto simples e arquivos de linguagens reconhecidas. PDFs, CSVs e fontes não reconhecidas ficam fora. Arquivos com declaração `@claim` exigem revisão manual antes de poder afetar regras ou vocabulário. Não trate uma pasta ignorada como se seus arquivos tivessem sido analisados.

A varredura aceita até 20.000 entradas, 2.000 arquivos candidatos e 64 MiB de leitura por passagem, inclusive o conteúdo descartado após a leitura. A seleção usa arquivos inteiros. Respeita os [limites da coleção](onboarding.md), inclusive 80 fontes por entrega, 256 KiB por arquivo e 10.000 registros por revisão. Uma varredura interrompida não serve para deduzir remoções. Revogação de acesso também exige descartar cópias antigas conforme a política do produto. Guarde manifestos e saídas na área privada.
