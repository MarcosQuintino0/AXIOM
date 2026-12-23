# Projetos de automação preventiva

O QA Intelligence cria suítes independentes de tela com Playwright ou Cypress
e de API com Playwright. Cada projeto tem executor, scripts npm, ferramentas
locais e identidade vinculada ao produto. O gerador prepara arquivos em uma área
de QA escolhida por quem opera o comando.

## Criar as suítes

Use Node.js 24. Escolha um diretório novo pelo caminho absoluto, com o diretório
pai já existente e fora dos repositórios dos produtos e do QA Intelligence.

```powershell
qa automation project init C:\QA-automacao-lab\suites
qa automation project create C:\QA-automacao-lab\suites playwright loja-web loja
qa automation project create C:\QA-automacao-lab\suites api loja-api loja
```

O comando `create` recebe workspace, perfil, nome da suíte e produto. O
nome da suíte e o produto aceitam letras minúsculas, números e hífens.
Para adotar Cypress na tela, escolha o perfil `cypress` ao criar a suíte.
A suíte fica em um diretório novo e contém instruções próprias no `README.md`.
O primeiro `npm install` cria o lockfile local. Instale o Chromium para
Playwright web pelo comando do README. A suíte de API usa somente o cliente HTTP.

### Formato V3 para suítes de API (opcional)

```powershell
qa automation project create C:\QA-automacao-lab\suites api loja-api loja --with-data --layout v3
```

Sem `--layout v3`, a suíte criada é a mesma de antes. A opção vale só para o
perfil `api`, aceita apenas o valor `v3` e aparece uma única vez. No formato
V3, a captura das comparações (`comparison-*.ts` e `project-identity.ts`) fica
em `tools/infra/`, e `src/suporte/` guarda só os apoios de autoria, a origem
local e a leitura de campos. `tools/core/` e o manifesto do toolkit não mudam.
A atualização do toolkit preserva `tools/infra/`. Veja o
[guia de manutenção](automacao-manutencao-suite.md).

O gerador reconhece o formato pelo arquivo `comparison-writer.ts`:

| Onde está                               | Formato usado                       |
| --------------------------------------- | ----------------------------------- |
| Somente `tools/infra/`                  | V3                                  |
| `tools/infra/` e também uma pasta `src` | Nenhum: o comando falha e explica   |
| `src/suporte/`                          | Português atual                     |
| Nenhum dos anteriores                   | Anterior, em inglês (`src/support`) |

#### Migrar uma suíte atual para V3

A migração é manual e opcional. Faça numa cópia e mantenha o histórico.

1. Mova `comparison-*.ts` e `project-identity.ts` de `src/suporte/` para
   `tools/infra/`. Não deixe cópia em `src/suporte/`.
2. Em `playwright.config.ts`, aponte o reporter e o import de
   `projectIdentity` para `./tools/infra/`.
3. Nas specs, troque o import de `../../src/suporte/comparison-playwright.ts`
   por `../../tools/infra/comparison-playwright.ts`.
4. Confira que `tsconfig.json` inclui `tools/**/*.ts`.
5. Crie `src/compartilhado/` se for usar referências geradas pelo catálogo.
6. Execute `npm run check` e compare os casos executados antes e depois.

## O que a comparação consegue provar

Uma tela de preferências permite ativar avisos. O servidor responde com
`avisos: true`, mas, ao abrir novamente o perfil, a opção está desligada.
São duas provas diferentes.

| Critério aprovado                           | Medição necessária                                                                     | O que pode escapar                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A operação devolve a preferência solicitada | Conferir o valor na resposta                                                           | Perda do dado depois de responder                      |
| A preferência fica salva                    | Reler a mesma conta após concluir a gravação, por uma via independente do estado local | Um aviso de sucesso pode aparecer mesmo sem gravar     |
| A preferência é exibida na próxima visita   | Abrir o perfil em contexto limpo e conferir o controle                                 | A API pode estar correta e a tela usar um valor antigo |

Não promova uma verificação da resposta a prova de persistência. Se a
regra pede gravação e falta uma leitura autorizada, use
`"gaps": ["observation"]` nos fatos. A decisão fica bloqueada. Se o
procedimento de leitura existe e não cabe no fluxo abaixo, use a
[autoria direta](#quando-a-operação-exigir-autoria-direta). Preserve a
identidade do registro e respeite o prazo de consistência documentado.
O comando não deduz por conta própria o significado do título.
Reserve o identificador final para o gerador. Se o efeito for exibir um
código entre colchetes, dê contexto ao literal. Por exemplo, use
`Exibe [P4] ao ler um código sem espaços`. A busca de IDs duplicados
é conservadora. Um literal idêntico a outro identificador na suíte pode
exigir revisão do conflito.

Se a regra define apenas o conteúdo, não invente espaços, separadores ou
quebras finais ao escrever um literal. Pergunte pela convenção quando
ela puder mudar o veredito. Não normalize uma diferença sem confirmar
se ela é permitida. Uma regra de arquivo pode exigir bytes exatos.

## Gerar uma spec

Prepare os dois arquivos JSON. Os caminhos podem ser absolutos ou relativos à
raiz em que a CLI foi chamada.

```powershell
qa automation project generate C:\QA-automacao-lab\suites loja-web fatos.json roteiro.json
```

Em `fatos.json`, use uma fonte independente e aprovada para o critério. A
decisão é recalculada no momento da geração. Para tela, o `subject` é o valor
literal de `data-testid`, e a expectativa é texto. Para API, indique o campo
JSON por segmentos separados por pontos, como `shipping.items.0.cost`.
A expectativa da API aceita texto, número, booleano ou o literal JSON
`null`. Use `"expected": null` quando a regra aprovada exigir que o campo
esteja presente com valor nulo. A geração, o aceite independente e a revisão
do vínculo preservam esse tipo. Um campo ausente falha na comparação com
`null`.

```json
{
  "id": "FRETE-01",
  "product": "loja",
  "criterion": "C-01",
  "revision": "7",
  "layer": "frontend",
  "subject": "frete-resultado",
  "authorization": "lab",
  "feasibility": "repeatable",
  "value": "recurring",
  "sources": [
    {
      "kind": "requirement",
      "ref": "docs/frete.md#limite",
      "revision": "7",
      "status": "approved",
      "reviewer": "qa",
      "expected": "Grátis"
    }
  ]
}
```

O roteiro descreve apenas o cenário, a preparação e as ações. Para tela, use as
ações `visit`, `fill` e `click`. Use `visit` como primeira ação, caminhos
relativos à origem e seletores `data-testid` literais.

```json
{
  "domain": "frete",
  "behavior": "gratuidade-no-limite",
  "suite": "Carrinho · cotação de frete",
  "title": "Exibe Grátis quando o total é R$ 200",
  "scope": "O carrinho já está disponível no simulador",
  "limit": "Uma cotação no limite, na camada de tela",
  "actions": [
    { "action": "visit", "path": "/carrinho" },
    { "action": "fill", "testId": "subtotal", "value": "200" },
    { "action": "click", "testId": "calcular-frete" }
  ]
}
```

Para a API, prepare fatos com `layer` igual a `backend` e use no roteiro um
`request` no lugar de `actions`. O objeto `request` aceita `method` (`GET`,
`POST`, `PATCH` ou `PUT`), `path` relativo à origem e `status` como
pré-requisito. Forneça `data` com JSON sintético nos métodos de escrita.
Use `setup` para listar até 20 requisições preparatórias no mesmo formato.
O cliente executa a lista em ordem e para ao receber um status diferente do
previsto. A spec compara o campo JSON da requisição final. Exemplo:

```json
{
  "setup": [
    {
      "method": "PATCH",
      "path": "/carrinho",
      "status": 204,
      "data": { "subtotal": 200 }
    }
  ],
  "request": { "method": "GET", "path": "/cotacao", "status": 200 }
}
```

A saída identifica o projeto e a decisão. A decisão `automate` produz um
arquivo com escopo, limite, critério, revisão, fonte e uma comparação de
negócio. Cada geração cria uma spec em `tests/<dominio>/<comportamento>` com a
extensão do executor. O componente de tela em `src/components/` ou cliente HTTP
em `src/clientes/` mantém os seletores e as chamadas fora da comparação.
Suítes de API novas usam `src/clientes/` e `src/suporte/`, com nomes,
comentários e cabeçalho da spec em português. Uma suíte de API que já usa
`src/clients/` e `src/support/` continua recebendo specs nessas pastas e no
formato anterior. O gerador não move nem traduz arquivos existentes.
Use um comportamento inédito ou edite uma spec existente
após revisar seu vínculo. O gerador preserva arquivos existentes e verifica
IDs duplicados nas specs do perfil.

## Comprovar gravação por releitura

Escolha a prova conforme o pedido, mesmo quando a API oferece uma consulta
para os dois casos.

- **Conferir a resposta da alteração.** Omita a propriedade `readback` nos
  fatos e no parecer. Compare o campo no corpo da resposta.
- **Conferir o estado gravado.** Informe `resource` e `initial` em
  `readback`. O estado inicial exige um escalar não nulo, diferente do
  esperado final. Preserve o tipo de valores como `false`, `0` e `""`. Se não
  for possível reler o mesmo registro, bloqueie a prova de gravação.
  Se faltar o valor inicial, use a [consulta de estado inicial](#confirmar-o-estado-inicial-sem-perder-a-releitura).

Em uma suíte nova de API com controle fixado e `reviewed`, o teste pode
verificar uma alteração de estado em um recurso conhecido. Exemplo de
fatos para a regra de avisos, com dados sintéticos. A fonte e a revisão
precisam existir no projeto real.

```json
{
  "id": "AVISOS-01",
  "product": "portal",
  "criterion": "ativar-avisos",
  "revision": "2",
  "layer": "backend",
  "subject": "avisos",
  "readback": { "resource": "/preferencias/pessoa-7", "initial": false },
  "authorization": "lab",
  "feasibility": "repeatable",
  "value": "recurring",
  "sources": [
    {
      "kind": "requirement",
      "ref": "docs/avisos.md#ativacao",
      "revision": "2",
      "status": "approved",
      "reviewer": "responsável pelo portal",
      "expected": true
    }
  ]
}
```

O roteiro abaixo pressupõe uma conta isolada com avisos desligados,
restaurada antes de cada execução. Se o laboratório autorizar preparação
por API, inclua os passos de preparação antes da última escrita em `setup`.

```json
{
  "domain": "preferencias",
  "behavior": "ativar-avisos",
  "suite": "Preferências de avisos",
  "title": "Ao ativar avisos, a próxima consulta retorna a opção ligada",
  "scope": "Conta com avisos inicialmente desligados",
  "limit": "Consulta imediata do recurso, sem verificar envio de mensagens",
  "setup": [
    {
      "method": "PATCH",
      "path": "/preferencias/pessoa-7",
      "status": 204,
      "data": { "avisos": true }
    }
  ],
  "request": { "method": "GET", "path": "/preferencias/pessoa-7", "status": 200 }
}
```

```text
GET inicial       PATCH da opção          novo GET
avisos = false →  HTTP 204              → avisos = true
    │                │                         │
pré-condição      escrita aceita          prova da opção
```

A última preparação deve ser `PUT` ou `PATCH` com status 200, 201 ou 204. A leitura final usa `GET` com status 200. Os dois caminhos devem
coincidir exatamente com `resource`, relativo à origem, com dois ou mais
segmentos simples e sem consulta. As duas leituras usam contextos
independentes. Se o estado inicial real divergir do combinado, a spec
para antes da escrita. Se o valor inicial declarado já for o esperado,
`unchanged-readback` pede um exemplo capaz de distinguir perda da alteração.

O coletor autorizado deve interpretar `probe.operation.readback` antes
de executar a última ação de `setup`. Após as preparações anteriores, abra
um leitor independente e execute o GET de `request`. Registre na mesma
tentativa a observação de `avisos` com `stage: "api"` e
`target: "/preferencias/pessoa-7"`. Confira o valor inicial. Execute a escrita,
confira o status e faça um novo GET em outro contexto. Registre o valor
final no alvo de `probe.subject`, com `stage: "persistence"`,
`target: "/preferencias/pessoa-7"` e `field: "avisos"`. A ordem importa.
As duas observações identificam o mesmo campo e o mesmo recurso. A
resposta da escrita não pode preencher o campo de observação final.

No rastro que a spec publica, a primeira observação registra o valor
inicial efetivo e a segunda, a releitura final. A comparação central
aponta para a segunda. O manifesto de [contraste e vínculo](automacao.md)
precisa conservar os fatos com `readback` e a revisão precisa reconfirmar
o recurso e o valor inicial. Um rastro anterior que só mede o retorno
não pode ser reaproveitado.

Este fluxo cobre uma releitura imediata em ambiente sintético sem cookies
de autenticação. Não demonstra durabilidade após reiniciar o serviço.
Para IDs dinâmicos, leituras com credenciais, telas ou consistência
eventual, descreva a prova e recorra à autoria direta se houver acesso
autorizado. Sem leitura confiável, mantenha o bloqueio. A CLI confere
a estrutura e os valores declarados. A equipe precisa verificar a origem
do rastro e que o recurso identifica de fato o mesmo registro.

Se aparecer `readback-support-required`, crie uma nova suíte com a versão
atual e compare seus adaptadores de captura com os da suíte existente.
Preserve as personalizações. Não copie apenas o marcador de versão.

### Confirmar o estado inicial sem perder a releitura

Na regra de avisos, suponha que o QA ainda precise descobrir o valor
salvo antes da alteração. Preserve a rota da consulta desde o início.
No exemplo anterior, troque a propriedade `readback` e inclua a pergunta.

```json
{
  "readback": { "resource": "/preferencias/pessoa-7", "initialFrom": "precondition" },
  "gaps": ["precondition"],
  "followUp": {
    "questions": {
      "precondition": "Qual é o valor de avisos salvo para a pessoa 7 antes de ativar os avisos?"
    }
  }
}
```

Rode `qa automation decide fatos.json`. Preserve o pedido original.
Adicione a resposta abaixo em `followUp.reply` com o token retornado,
a referência e o autor reais. Preserve o tipo do dado.

```json
{
  "requestToken": "substitua-pelo-token-da-pergunta",
  "ref": "preparo/pessoa-7.md",
  "revision": "2",
  "reviewer": "responsável pelos dados",
  "status": "approved",
  "answers": { "precondition": { "readbackInitial": false } }
}
```

O campo `readbackInitial` ocupa a categoria `precondition` inteira. Use
essa forma quando o valor inicial for a única pré-condição em aberto.
Outras categorias continuam aceitando texto. A resposta não define o
valor esperado. Siga a [retomada com parecer independente](automacao.md#conferir-o-que-falta-responder)
e use o `replyToken` dessa resposta. Se o valor mudar, renove o parecer.

Com a confirmação de `false` e a regra de ativar avisos, o resultado
autorizado inclui `readback` com `initial: false`. Confira essa mesma
leitura no aceite e no controle. Uma confirmação de `true` neste exemplo
mantém a decisão em `unchanged-readback`. Se faltar consulta autorizada,
mantenha a prova bloqueada.

## Conferir o efeito antes de escrever a spec

Quando existir uma versão de referência confiável, fixe-a na criação da
suíte. A conferência evita gravar um teste que rejeita a versão correta
mesmo quando duas pessoas ou agentes interpretaram a regra da mesma forma.
A equipe deve confirmar a implantação, os dados e a vigência da regra antes
da coleta. Uma entrega antiga que obedece outra regra não serve de controle.

```text
Regra revisada + dados conhecidos          Entrega de referência fixada
                │                                       │
        preview sem o esperado ───────► executor local autorizado
                │                                       │
                │                                captura do efeito
                └────────────────────► generate ◄───────┘
                                           │
                         ┌─────────────────┼─────────────────┐
                      coincide          diverge         falta prova
                         │                 │                 │
                    rascunho         investigar          bloquear
```

### Preparar a medição

Use o [manifesto da entrega](automacao.md#fixar-cada-entrega-antes-da-execução)
do produto da suíte. Os exemplos a seguir usam os fatos e o roteiro de
frete acima. Preserve o original dos fatos, a revisão independente e a
identidade escolhida fora do controle de quem mede. No PowerShell, a partir
da pasta de QA, use o workspace inicializado na primeira seção.

```powershell
$area = 'C:\QA-automacao-lab\suites'
$ref = qa automation identity controle-loja.json | ConvertFrom-Json
qa automation project create $area playwright loja-web-revisada loja controle-loja.json
$previa = qa automation project preview $area loja-web-revisada fatos.json roteiro.json | ConvertFrom-Json
$previa.probe | ConvertTo-Json -Depth 100
```

Passe o manifesto original da entrega, sem envolver o documento em
`{delivery, token}`. O projeto guarda uma cópia normalizada e confere
seu produto e identificador em cada abertura. Alterar o arquivo de
origem depois não muda a suíte. O perfil da entrega descreve a configuração
do produto. O perfil da suíte identifica o executor, como `playwright`.

Com o manifesto, a prévia inclui organização e ambiente. A captura deve
coincidir com os dois, inclusive se o lote e o rastro concordarem entre
si. Uma divergência produz `control-scope-mismatch` antes da escrita.
O controle informa `scopeVerification: manifest`. A forma antiga com
`$ref.token` continua disponível como `token-only`. Nela falta informação
para conferir esses dois campos contra a entrega. Use uma nova suíte com
manifesto para fazer essa verificação. A conferência local não autentica
quem criou o arquivo ou garante qual servidor foi acessado.

O `preview` apenas verifica os arquivos locais e devolve os dados da
operação. Se a decisão for `preview`, compartilhe apenas `probe` com o
executor. Ele contém o identificador do caso, operação, alvo, perfil e
identidade da captura. Mantém o esperado e os textos da spec fora da
medição. O número do pedido e outros dados de entrada podem, naturalmente,
dar pistas sobre o resultado. O token do cenário cobre esses dados, a
ordem das etapas, a referência e a revisão da regra. A troca do valor
esperado sem alterar a revisão exige conferência externa. O token do
cenário não protege esse valor.

### Conferir também o exemplo aprovado

Use `reviewed` em novas suítes de IA. Por exemplo, uma tarifa de 3.000
centavos recebe o maior desconto entre 20% e 300 centavos. A regra está
aprovada. O resultado de 2.400 precisa ser conferido à parte. Registre
`"expected": 2400, "expectedOrigin": "derived"` na fonte normativa.
O revisor recebe regra e entradas, sem resultado sugerido ou observado.
Se a proposta e o sistema usarem 2.700, o aceite de 2.400 ainda barra a
geração. Se todos repetirem o mesmo erro, a concordância não o detecta.

A prévia e a geração recusam valores marcados como derivados em suítes
sem revisão. A origem entra na identidade do cenário quando é derivada.
O formato antigo sem origem continua aceito por compatibilidade.
A ferramenta não lê a fórmula para detectar omissões ou marcações
incorretas. O modo `reviewed` exige conferência mesmo nesses casos.

Uma [retomada com resposta e parecer](automacao.md#retomar-um-pedido-sem-perder-o-histórico)
exige este modo. O marcador `Clarification` da spec vincula o caso à
resposta. O marcador `Ruling` identifica a referência, o tipo, a revisão e o responsável pelo parecer. Se a resposta ou esses dados mudarem, o token do cenário muda junto. Uma captura
anterior e o exemplo do cenário anterior deixam de servir.
Para casos críticos com exemplos de aceite disponíveis, crie a suíte com
`reviewed`. O modo fica registrado na criação. Use esta alternativa ao
comando `create` anterior, com uma nova pasta de suíte.

```powershell
qa automation project create $area playwright loja-web-dupla loja controle-loja.json reviewed
$previa = qa automation project preview $area loja-web-dupla fatos.json roteiro.json | ConvertFrom-Json
$previa.scenarioToken
```

Um revisor independente recebe a regra original, os dados e a operação.
Ele calcula o resultado antes de ver a proposta ou a medição. Para uma
cotação de R$ 200 com gratuidade inclusive no limite, o registro na pasta
da suíte em `docs/acceptance/<scenarioToken>.json` tem este formato.
Substitua o token no nome e no conteúdo. O revisor confere a qual cenário
o token pertence. Fonte e revisão devem coincidir com as dos fatos.

```json
{
  "schema": 1,
  "scenarioToken": "substitua-pelo-token-da-previa",
  "source": "docs/frete.md#limite",
  "revision": "7",
  "reviewer": "responsável pela cotação",
  "expected": "Grátis"
}
```

Depois da captura, use
`qa automation project generate $area loja-web-dupla fatos.json roteiro.json lote.json`.
A sequência de decisões é a seguinte.

| Exemplo aprovado            | Proposta | Medição | Resultado                  |
| --------------------------- | -------- | ------- | -------------------------- |
| Ausente ou de outro cenário | Grátis   | Grátis  | Bloquear                   |
| Grátis                      | R$ 10    | R$ 10   | Esclarecer a interpretação |
| Grátis                      | Grátis   | R$ 10   | Investigar a entrega       |
| Grátis                      | Grátis   | Grátis  | Emitir rascunho            |

Arquive o registro independente junto do hash `control.acceptanceHash`
retornado na emissão. Separe as permissões de quem fornece o exemplo,
de quem propõe o teste e de quem mede. O programa compara os valores e
seus tipos. O nome do revisor é declaratório e o hash serve à conferência
posterior. Se todos repetirem o mesmo erro, haverá concordância indevida.
Nunca preencha o exemplo copiando a proposta ou a resposta da aplicação.
Mantenha os exemplos anteriores no histórico ao revisar a regra.

Quando o resultado for o bloqueio `invalid-acceptance`, consulte
`acceptanceIssue.category`. O campo `acceptanceIssue.artifact` identifica o
aceite original (`original`) ou a correção (`correction`) quando a falha pode
ser atribuída a um dos arquivos.

| Categoria            | O que conferir                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-request`    | Caminho local da suíte e token da prévia.                                                                                                                        |
| `file-unreadable`    | Tipo, acesso, tamanho e localização do arquivo dentro da suíte.                                                                                                  |
| `file-changed`       | O arquivo deixou de corresponder à leitura anterior ou o par com correção mudou antes de gravar a spec. Preserve os registros e repita com os arquivos estáveis. |
| `invalid-content`    | Codificação UTF-8, sintaxe JSON, versão do esquema e campos exigidos.                                                                                            |
| `scope-mismatch`     | Vínculo com o cenário, a fonte e a revisão. Na correção, confira também o hash do aceite original.                                                               |
| `invalid-correction` | Presença do aceite original, divergência em cálculo derivado e papéis dos revisores.                                                                             |
| `validation-failed`  | Falha inesperada na verificação. Preserve os arquivos e encaminhe à manutenção da ferramenta.                                                                    |

Os diagnósticos usam códigos fixos. Consulte os registros na suíte para
conferir conteúdo e identificação de revisores. `acceptance-required`
continua a indicar que o aceite original precisa ser fornecido.

### Corrigir um erro de cálculo no aceite

Na suíte `reviewed`, a geração com captura confere o aceite. A prévia
prepara a coleta e não lê o aceite. A decisão `clarify` com motivo `acceptance-disagrees`
suspende a emissão. Preserve o aceite original. **Não escolha por maioria.**
A primeira pergunta é se a regra aprovada e as entradas determinam um
valor único. Se faltar uma condição ou houver conflito entre fontes,
[esclareça a regra](automacao.md#retomar-um-pedido-sem-perder-o-histórico).
Uma correção de cálculo não autoriza mudar a regra ou escolher uma leitura.

1. Envie a outro revisor somente a fonte, revisão, tarefa, entradas, alvo
   e tipo. Peça o resultado e o raciocínio. Preserve a resposta antes de
   mostrar qualquer outra opinião, proposta ou medição.
2. Peça ao revisor original que confira seu cálculo pela mesma fonte,
   sem mostrar as outras respostas. Ele pode mantê-lo, apontar uma
   lacuna ou corrigir o próprio erro com justificativa.
3. Se o revisor mantiver o valor, estiver indisponível ou não explicar a
   diferença, mantenha a pendência. Se a proposta estiver errada, revise
   os fatos e a proposta com o responsável. Não use o arquivo de correção
   para trocar a expectativa aprovada ou adaptar o teste ao produto.
4. Só para um cálculo derivado (`derivedExpectation: true` na decisão
   dos fatos), se os dois pareceres novos sustentarem o
   valor e o tipo da proposta, salve os registros juntos no arquivo
   `docs/acceptance/<scenarioToken>.correction.json`. Preserve o primeiro
   arquivo no mesmo diretório. Calcule o SHA-256 dos bytes originais.

```powershell
$token = $previa.scenarioToken
$original = Join-Path $area "loja-web-dupla/docs/acceptance/$token.json"
(Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash.ToLowerInvariant()
```

No exemplo da tarifa, o revisor inicial havia aplicado o desconto fixo
de 300 centavos e registrado 2700 como número. O exemplo abaixo pressupõe
que o próprio revisor identificou esse erro. Preencha os identificadores
a partir dos registros reais e substitua o hash e o token.

```json
{
  "schema": 1,
  "scenarioToken": "substitua-pelo-token-da-previa",
  "acceptanceHash": "substitua-pelo-sha256-do-aceite-original",
  "source": "docs/tarifas.md#desconto",
  "revision": "4",
  "independent": {
    "reviewer": "revisora de tarifas",
    "expected": 2400,
    "rationale": "20% de 3000 são 600 centavos. O maior desconto deixa 2400."
  },
  "correction": {
    "reviewer": "revisor original de preços",
    "expected": 2400,
    "rationale": "Usei 300 sem comparar as opções. Devo deduzir 600 de 3000."
  }
}
```

Repita `project generate` com os fatos, o roteiro e a captura preservados.
Se a referência divergir, a ferramenta exige investigação. Se emitir o
rascunho, arquive o retorno com `control.acceptanceHash` e
`control.correctionHash`. O primeiro identifica o aceite original e o
segundo identifica a correção. Um registro inválido, desatualizado ou
aplicado sem divergência bloqueia a emissão. Uma resposta válida que
discorda mantém o esclarecimento pendente.

Uma segunda fonte calculada pode exigir revisão da suíte sem transformar
o valor literal da fonte escolhida em cálculo. O aceite e a correção
usam os mesmos limites de texto e números dos fatos, inclusive a recusa
de zero negativo no JSON.

A ferramenta confere arquivos, identificadores e tipos. A equipe precisa
verificar quem revisou, se os pareceres foram independentes e se as
justificativas sustentam a conta. Mantenha o histórico em área de QA
com controle de alterações. Não há autenticação dos revisores no JSON.

### Capturar com o executor do laboratório

A equipe deve medir a operação pelo navegador ou cliente de API autorizado.
O comando de prévia não abre conexões. Use um adaptador de confiança que
confira a implantação, execute as ações em ordem e observe o alvo após a
conclusão da operação. A automação preventiva ainda não existe neste ponto.
Na tela leia o texto renderizado de um único elemento HTML visível.
Se o site mantém cópias do mesmo resultado para celular e computador,
conte apenas os elementos visíveis em cada leitura. Uma segunda cópia
oculta não invalida a leitura. Dois resultados visíveis são ambíguos,
mesmo quando exibem o mesmo texto. Essa regra vale para o campo de
resultado. Os botões e campos de interação ainda precisam de seletores
que identifiquem o alvo da ação.
Use `innerText` antes e depois. Um filho com `display: none` pode fornecer
o texto certo ao `textContent` sem mostrá-lo ao usuário. Se a captura
antiga usava a leitura bruta, refaça a medição e gere uma spec nova.
A leitura renderizada pode refletir quebras de linha e espaços do layout.
Não comprova contraste, ausência de sobreposições ou leitura por tecnologia
assistiva. Para a API [confira a identidade](automacao.md#conferir-de-quem-é-o-resultado)
quando a resposta puder trazer outro registro. Valide os status
de preparação e da requisição antes do campo de negócio. Em um teste de
persistência, observe a consulta posterior.

**Se o roteiro termina em clique**, a prévia inclui
`probe.operation.beforeClick`. No mesmo rastro, imediatamente antes
do último clique, observe esse alvo (`stage: "ui"`, mesmo `target`,
`field: "textBeforeClick"`). Registre o texto exato, inclusive uma
string vazia. Use `null` somente quando tiver confirmado que o alvo
está ausente ou oculto. Se a leitura falhar ou o alvo for ambíguo,
interrompa. Depois da ação, observe `probe.subject` uma única vez
com o texto final visível. Uma consulta sem clique final dispensa a
observação anterior.

Por exemplo, se a tarifa já mostrava 0 e continuou em 0, um botão
sem efeito e um recálculo correto seriam indistinguíveis. A geração
com controle fixado bloqueia esse caso. A spec gerada também aguarda
uma mudança antes de aceitar a comparação. Se o prazo terminar com
o texto inicial, a prova fica interrompida. Se a tarifa mudar de 10
para 5 quando a regra exige 0, há uma divergência a investigar.

Uma atualização em segundo plano também pode mudar o texto. Quando
isso for possível, ou quando manter o mesmo valor for o comportamento
correto, use uma prova específica ligada à operação, como conferir o
identificador do recálculo. Capture novamente os rastros antigos que
só têm o resultado final. Revise e regenere as specs em área separada
para adotar a mudança. Uma atualização de `tools/` preserva as specs.

Registre o lote no [formato do Test Doctor](automacao-diagnostico.md).
O exemplo PowerShell monta o formato a partir de uma tentativa real.
Antes da operação, fixe a lista de tentativas e o escopo. A identidade da
captura prévia é a do cenário, independente da revisão posterior da spec.

```powershell
$p = $previa.probe
$escopo = @{
  organization = $p.organization
  product = $p.product
  environment = $p.environment
  project = $p.project
  profile = $p.profile
  testRevision = $p.testRevision
}
$tentativa = @{ caseId = $p.caseId; run = 'medicao-01'; repeat = 0; retry = 0 }
```

Na saída do executor, cada rastro deve conter `scope`, `delivery`,
`attempt`, `events` e `terminal`. O evento de observação usa o
`subject` da operação e o valor efetivamente lido, no tipo original.
Uma consulta simples pode ter só a observação e terminal `passed`.
Não transcreva um número da regra para fabricar a captura. Preserve erros,
interrupções e todas as tentativas. O exemplo abaixo supõe uma única
tentativa planejada e um arquivo produzido pelo adaptador. Use arquivos
novos para uma nova rodada.

```powershell
$rastro = Get-Content -LiteralPath rastro-01.json -Raw | ConvertFrom-Json
$lote = @{
  scope = $escopo
  delivery = $ref.token
  expected = @($tentativa)
  traces = @($rastro)
}
$lote | ConvertTo-Json -Depth 100 | Out-File -NoClobber -Encoding utf8 captura-01.json
qa automation project generate $area loja-web-revisada fatos.json roteiro.json captura-01.json
```

### Interpretar a decisão

- `control-matches-rule` permite escrever o rascunho. A prova de eficácia
  ainda exige contraste e revisão do gate.
- `control-contradicts-rule` retorna `investigate`. Confira a regra, a
  interpretação dos dados, a implantação e o efeito observado. Preserve
  os arquivos originais. Não substitua o esperado pelo valor visto.
- `blocked` impede a escrita quando falta uma medição utilizável, há
  tentativas incompatíveis ou o cenário não corresponde ao plano.
- `control-click-effect-unconfirmed` bloqueia a emissão se faltar a dupla de leituras em ordem, se houver duplicação ou tipo inválido ou se o texto permanecer igual.
- `no-pinned-control` identifica o rascunho em projeto criado sem controle.
  Essa modalidade segue disponível para projetos antigos e regras sem
  entrega de referência. O gerador recusa uma captura avulsa nesse modo.

O token da entrega fica no marcador do projeto. Para avaliar outra versão
de referência, prepare outro projeto de QA isolado. Não apague a referência
para contornar um bloqueio. Preserve também a saída da CLI com a identidade
do cenário e o hash do lote. O comando confere os registros fornecidos.
A origem dos rastros, a ausência de omissões e a confirmação da versão no
servidor dependem do processo de coleta. Uma captura inventada ou um
controle errado declarado como correto ainda podem induzir erro.

## Quando a operação exigir autoria direta

Se o gerador não representar o fluxo inteiro, preserve a prova e use o padrão do repositório de QA em vez de simplificar a regra. Inclua o ID do caso, condição e efeito no título, a referência e a revisão no escopo. Nomeie a suíte. Extraia componentes de tela e clientes HTTP com responsabilidade clara. Mantenha a comparação de negócio legível na spec.

- Localize o valor no componente visível correto, de preferência por função acessível e nome. Um contêiner pode concatenar rótulos, valores antigos e texto oculto. Confira a estrutura antes de presumir separadores, quebras de linha ou espaços. Se só o contêiner tiver nome, prefira localizar o nó do valor dentro dele. Para um formato numérico, delimite pelos caracteres que poderiam alterar o valor, sem aceitar correspondências parciais. Não afrouxe a comparação para obter verde.
- Aguarde o efeito da ação por um sinal observável e correlacionado. Se o usuário precisa ver persistência, faça nova leitura. Uma espera vencida ou um recurso indisponível pode ser falha técnica. Não capture timeouts para fabricar uma divergência de negócio.
- Identificadores emitidos pelo serviço podem correlacionar etapas. Derive o resultado de uma regra externa. Para igualdade entre leituras e unicidade, explique por que a referência dinâmica é válida e confira também campos e quantidade.
- Em ambiente autorizado, rode o mesmo código congelado no controle correto e no contraste com erro. Se o controle falhar, investigue a hipótese do teste sem alterar a fonte aprovada. Mantenha cada tentativa, inclusive erros de preparação.

## Repetir sem herdar o estado anterior

Cada caso que grava dados precisa de uma preparação reproduzível no
laboratório de QA. Documente no projeto da suíte a origem da massa,
a identificação do registro, o valor inicial com seu tipo e quem pode
restaurar o cenário. Se o pedido mencionar um contrato, inclua o trecho
aplicável ou um vínculo que o leitor consiga abrir. Não deduza o estado
inicial pelo valor deixado por uma execução anterior.

| Etapa     | Exemplo para a conta de avisos                                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Preparar  | Inicie uma instância descartável da simulação com a conta `pessoa-7` e avisos desativados. Isole os dados de cada trabalhador                |
| Conferir  | Leia `/preferencias/pessoa-7` e confirme `avisos: false` como booleano. Se já vier `true`, interrompa e registre a divergência de preparação |
| Exercitar | Altere a preferência e releia a mesma conta em contexto independente. Compare o valor gravado com `true`                                     |
| Repetir   | Guarde a evidência e descarte a instância. Inicialize outra a partir da mesma massa e confirme novamente o valor inicial                     |

Se o ambiente não for descartável, documente o procedimento de reposição
já autorizado pelo projeto, inclusive para uma execução interrompida.
A CLI não cria nem restaura registros por conta própria. Se faltar uma
forma autorizada de isolar os dados, bloqueie a execução que exige
essa condição. Não invente uma rota de limpeza nem altere o produto.

Em tela, considere também o estado inicial do campo. Se o resultado
esperado for zero e o campo já exibir zero, a comparação final pode
passar sem a ação ter efeito. Use dados que partam de outro resultado
ou uma evidência independente de que o cálculo pertence à ação atual.
Se a interação exigir uma prova que o gerador não expressa, siga a
[autoria direta](#quando-a-operação-exigir-autoria-direta).

## Executar e revisar

Prepare a versão e a massa sintética do laboratório. Configure `QA_BASE_URL`
com a origem HTTP(S) em `localhost`, `127.0.0.1` ou `[::1]`. O
`npm run check` do projeto roda lint, tipos e o executor. Leia o README do
projeto para localizar as saídas e interpretar falhas. Para requisições que modificam dados,
a preparação dos dados deve garantir isolamento e repetibilidade.

Este fluxo cobre a criação de suítes novas e a geração de cenários declarativos
com um efeito central. Fluxos que exigem login, dados dinâmicos ou limpeza de
estado persistente precisam de implementação e revisão no projeto de QA. A geração usa a associação de fonte e parecer registrada
nos fatos. A equipe deve conferir a origem e vigência da regra, a semântica
do cenário, a execução e a evidência da comparação antes de promover cobertura.
Se a criação de arquivos for interrompida, verifique o diretório parcial e
retome em um diretório novo. Se uma escrita interrompida deixar
`.qa-automation-writing`, confira que o processo terminou antes de removê-lo.

## Capturar a comparação para o Test Doctor

Projetos novos incluem a captura nas specs geradas. Use-a em laboratório
autorizado e com dados sintéticos. Defina as tentativas esperadas antes de
rodar o teste e informe a revisão exata da spec e a versão do produto.
No diretório de QA, [fixe o manifesto da entrega](automacao.md) e obtenha
o token antes de iniciar a suíte. Confira previamente a versão implantada.

```powershell
$env:QA_CAPTURE = 'comparison'
$env:QA_ORGANIZATION = 'minha-equipe'
$env:QA_ENVIRONMENT = 'lab'
$env:QA_TEST_REVISION = 'revisao-da-suite'
$entrega = qa automation identity entrega.json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $entrega.token) { throw 'Entrega inválida' }
$env:QA_DELIVERY = $entrega.token
$env:QA_RUN = 'controle-01'
npm test
```

O Cypress exige um único resultado visível para evitar concatenar textos de alvos repetidos. O coletor grava um JSON em `qa-evidence/` depois do resultado final do executor.
O reporter do Playwright aguarda o encerramento da execução. No Cypress, o
plugin concilia a amostra com o resultado de `after:spec`. O arquivo identifica
organização, produto, projeto, perfil, ambiente, revisão do teste, entrega e
tentativa. O Playwright fornece os índices de repetição e retry. No Cypress,
o executor fornece o retry e `QA_REPEAT` identifica uma repetição externa
com um inteiro a partir de zero. Use um novo `QA_RUN` para uma execução
independente. A mesma identidade de tentativa não pode sobrescrever um rastro.

Em tela com Playwright, confira a [etapa da interrupção](automacao-diagnostico.md#localizar-uma-interrupção-no-playwright)
no rastro. Quando o prazo global impedir a gravação do anexo, a tentativa
pode aparecer apenas no relatório nativo. Mantenha o registro pendente
no plano original.

A spec compara o texto literal do alvo visível em web ou o campo JSON em API.
A captura registra somente o valor dessa comparação e a expectativa literal.
Para confirmar um passe, a comparação e o resultado final precisam indicar
sucesso. Para confirmar uma divergência, o executor precisa atribuir a falha à
asserção central. Falha de preparação, erro posterior e comparação sem
resultado terminal compatível deixam a tentativa inconclusiva. No Cypress
15.21, só a última tentativa traz a mensagem de erro no resultado de
`after:spec`. Uma tentativa anterior que falhou fica inconclusiva quando
falta essa atribuição, mesmo que seu valor observado divirja do esperado.
Uma tentativa pulada antes da captura ou encerrada à força pode ficar sem
arquivo. A coleta exige valores escalares representáveis e
textos de até 2.000 caracteres. Campos JSON ausentes aparecem como
`{ "kind": "missing" }`. Correlacione os arquivos com as tentativas declaradas
e use `qa automation contrast plano.json` para construir a avaliação do
Test Doctor. Veja os [formatos de diagnóstico](automacao-diagnostico.md).

Sem `QA_CAPTURE`, a spec utiliza a mesma comparação central. Ela só grava
rastros quando a captura e a integração do executor estão ativas. No Playwright,
mantenha `comparison-reporter.ts` na lista de reporters ao personalizar a
configuração.

### Migrar uma suíte com captura anterior

A versão anterior gravava rastros durante o teste. Preserve-os como histórico
e refaça o controle e o contraste antes de usá-los no Test Doctor.

1. Crie uma suíte de referência em outro workspace de QA, com o mesmo nome,
   produto e perfil. Compare os arquivos `src/support/comparison-*.ts`
   gerados com os da suíte existente. Em uma referência de API, eles ficam em
   `src/suporte/`. Leve o conteúdo para `src/support/` e mantenha as pastas da
   suíte existente.
2. Revise a atualização do suporte como um conjunto. No Playwright, combine
   também a entrada `./src/support/comparison-reporter.ts` com os reporters
   existentes. No Cypress, mantenha a chamada ao `configureComparison` no
   `setupNodeEvents` e integre os handlers de `task` e `after:spec` com as
   extensões locais. Preserve `project-identity.ts` da suíte que será executada.
3. Execute novamente as mesmas specs com a revisão atualizada da suíte em
   `QA_TEST_REVISION` e identificadores novos em `QA_RUN`. Confira o rastro
   junto com o relatório nativo. Suítes que nunca tiveram suporte de captura
   podem manter a configuração atual ou gerar specs em uma suíte com suporte.
