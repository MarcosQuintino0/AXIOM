# Automação preventiva de tela e API

Decida primeiro se o risco justifica um teste. O comando `qa automation` funciona sem abrir uma sessão de investigação. Use Node 24 e o pacote compilado. No checkout de desenvolvimento, use `node src/cli.mjs` no lugar de `qa`. Execute em uma pasta de QA separada, com dados sintéticos e aplicações locais autorizadas. Nunca edite os produtos sob teste.

Para criar ou ampliar testes de API a partir de um objetivo, use o [fluxo de API](automacao-api.md).

## 1. É um bom candidato?

O catálogo da skill separa a avaliação de regressão confirmada da preventiva.
Os dois contratos usam alternativas com os mesmos títulos em entrada e
saída. O pedido escolhe uma única alternativa. Uma resposta de regressão
não atende a um pedido preventivo. O catálogo confere a forma dos dados.
O comando de decisão verifica a consistência das fontes, revisões e tokens.
No laboratório, repetir a entrada e a expectativa de desenvolvimento da
mesma skill impede usar o caso como reserva mesmo com outro título.
Também faça a revisão de similaridade de cenários com dados reescritos.

Em uma devolução de créditos, o saldo após o débito era 45. A política aprovada manda devolver integralmente 12. O extrato continua mostrando 45 após o cancelamento. A ação correta é investigar a divergência de 12 créditos. Congelar o valor exibido faria uma futura correção parecer um erro.

Prepare `fatos.json` com os fatos de um único efeito, no mesmo produto e nas mesmas condições. Execute `qa automation decide fatos.json`.

Na alternativa preventiva, use rótulos não vazios para a identidade do
caso, a referência da duplicata, os textos da entidade e as referências,
revisões e tokens das fontes e da retomada. Os espaços internos são
preservados. Rótulos com espaços nas pontas ou com os caracteres CR, LF
ou tabulação são rejeitados. Para revisor não informado, omita `reviewer`.
Um texto em branco de até 240 unidades UTF-16, sem esses três caracteres,
equivale a omitir o campo. Uma fonte normativa que exige revisão fica
incompleta nessa condição.

A CLI limita cada rótulo a 240 unidades UTF-16. Um caractere suplementar
como 🚀 ocupa duas unidades. O `maxLength` do [esquema preventivo](../skills/qa-automatizar/contracts/input.schema.json)
conta pontos de código. Assim, entradas com caracteres suplementares
podem passar pelo esquema e exceder o limite em `automation decide`.
Valores de negócio e respostas escritas têm regras próprias.

Se o comando rejeitar uma opção enumerada, a mensagem lista as opções e
indica o caminho do campo. Por exemplo, `sources[1].status` aponta para o
status da segunda fonte. O índice começa em zero. Corrija esse campo
sem alterar os fatos aprovados das demais fontes.

Se um objeto repetir um campo, como dois valores de `observed`, o leitor
de fatos rejeita o arquivo. Confira a fonte antes de corrigir o registro.
A mesma verificação se aplica a roteiros, aceites e capturas de geração.
Uma resposta e um requisito que apontam para `docs/saldo.md#regra` e
`./docs/saldo.md#regra` não são independentes. A comparação reconhece
variantes de caminhos relativos sem abrir arquivos. Mantém caixa e âncora
e não resolve links nem verifica se documentos distintos copiam a mesma origem.
O mesmo vale ao retomar uma resposta. O trecho após `#` também mantém a caixa
em referências absolutas. Em endereços HTTP e HTTPS, a retomada compara
o protocolo e o servidor sem distinguir maiúsculas. Preserva a grafia
do caminho, dos parâmetros e da âncora. Por exemplo, `docs/termos.md#Lote`
e `docs/termos.md#lote` identificam âncoras literais diferentes. Confirme
se as duas seções existem e são independentes. Para rótulos sem indicação
de arquivo, a retomada ignora caixa e espaços repetidos.

```json
{
  "id": "SALDO-04",
  "product": "clube",
  "criterion": "devolucao",
  "revision": "4",
  "layer": "backend",
  "subject": "saldo",
  "authorization": "lab",
  "feasibility": "repeatable",
  "value": "recurring",
  "sources": [
    {
      "kind": "requirement",
      "ref": "regras/cancelamento.md#devolucao",
      "revision": "4",
      "status": "approved",
      "reviewer": "Responsável pela política",
      "expected": 57
    }
  ],
  "observed": 45
}
```

| Decisão | Como agir |
| --- | --- |
| `blocked` | Obter autorização ou viabilizar dados e dependências controláveis. |
| `investigate` | Preservar a divergência e investigar. Não copiar a saída atual para a expectativa. |
| `manual` | Registrar o julgamento humano necessário. Avaliar efeitos objetivos em separado. |
| `skip` | Citar o teste equivalente ou justificar a ausência de valor recorrente. |
| `clarify` | Perguntar o que falta ou resolver o conflito de regras antes de escrever a spec. |
| `automate` | Gerar uma proposta revisável. Ainda falta comprovar eficácia. |

Use `authorization` igual a `lab`, `unknown` ou `denied`. Para `feasibility`, escolha `repeatable`, `subjective`, `uncontrolled`, `unavailable` ou `unknown`. Em `value`, indique `critical`, `recurring`, `one-off`, `duplicate` ou `unknown`. Uma duplicata precisa do ID distinto em `duplicateOf`. Uma ocorrência rara de alto risco é crítica.

Se o ambiente é sabidamente incapaz de reproduzir a condição necessária
(`unavailable` ou `uncontrolled`), uma dúvida de preparo não resolve a
limitação. O comando mantém `blocked`. Se a própria política ainda estiver
em aberto, esclareça `rule` antes de reavaliar o bloqueio do ambiente.
Use `unknown` quando a capacidade do ambiente ainda não foi verificada.

Uma referência normativa pode ser `requirement`, `contract` ou `decision`. Use `approved`, `draft`, `obsolete` ou `conflict`. Marque conflitos em aberto explicitamente. Para estabelecer um resultado, a fonte aprovada exige revisão correspondente, responsável e um valor esperado tipado. `response`, `implementation` e `snapshot` só descrevem comportamento. Informe o observado no campo `observed` sempre que disponível. Não apague uma divergência para prosseguir.

Para API, `"expected": null` declara um campo presente com valor nulo. Se a
regra ainda precisa definir o valor, mantenha a propriedade `expected`
ausente no registro da fonte e peça esclarecimento.

Em `decide`, omitir `observed` significa que não há medição registrada.
Para campo ausente na resposta, preserve `{"kind":"missing"}` no rastro de
captura e use o diagnóstico. Essa marca não é aceita como valor de
`observed` pelo planejador. Nunca substitua um campo ausente por `null`.

Se o exemplo aprovado já trouxer o valor exato, indique `expectedOrigin: "explicit"` na fonte. Se alguém tiver que calcular ou deduzir o resultado, use `"derived"`. Isso inclui regras de prioridade, datas e arredondamentos. O comando sinaliza `requiresReview` e exige [aceite independente e controle](automacao-projeto.md#conferir-também-o-exemplo-aprovado) para gerar. Uma regra incompleta permanece sem valor e sem origem até ser esclarecida. Para uma fórmula já aprovada que depende apenas de um dado ou configuração ausente, use [cálculo após a resposta](#cálculo-após-a-resposta).

Em uma fonte descritiva, o campo `expected` registra o literal citado no documento ou na resposta. A comparação considera só o mesmo efeito nas mesmas condições e revisão. Uma `response` aprovada divergente leva a `investigate`, inclusive se o campo geral `observed` parece correto. Uma divergência em `snapshot`, `implementation` ou resposta ainda sem confirmação leva a `clarify` com motivo `unverified-behavior`. Fontes obsoletas ou de outra revisão ficam fora dessa comparação de valores. O esperado da spec vem exclusivamente da regra normativa.

O comando confere a consistência dos registros declarados. Uma segunda pessoa deve verificar autenticidade, cálculo, cobertura prévia e pertinência da fonte. A ferramenta não autentica o revisor nem descobre omissões. Se o caso já estiver vinculado a um defeito confirmado e retestado, use o [fluxo de regressão existente](ciclo.md).

Quando duas regras vigentes discordam, abra um esclarecimento mesmo em
uma duplicata ou solicitação pontual. Registre o conflito antes de decidir
se o cenário merece uma nova automação.

### Quando a regra aprovada ainda é insuficiente

Para validar o estado gravado em uma API, declare o recurso e o valor
inicial em [readback](automacao-projeto.md#comprovar-gravação-por-releitura).
Um pedido para conferir somente o corpo da resposta não requer releitura.
Se a gravação for o critério e faltar acesso à consulta independente,
registre `"gaps": ["observation"]`. A CLI não interpreta o título para
escolher o efeito.

Se faltar uma condição capaz de mudar a conclusão, registre `gaps` nos fatos. Por exemplo, uma tarifa depende do plano contratado e o cadastro sintético não informa qual plano está ativo. Acrescente `"gaps": ["precondition"]` e pergunte qual plano vale para esse cadastro. Mesmo com um esperado numérico e uma resposta diferente, ainda não há base para declarar um bug.

| Lacuna | Decisão | O que obter |
| --- | --- | --- |
| `rule` | clarify | A definição que distingue dois resultados plausíveis. |
| `input` | clarify | O dado que afeta o resultado ou a identidade do teste. |
| `precondition` | clarify | Estado inicial ou configuração da operação. |
| `observation` | blocked | Um meio confiável de ler o efeito pedido. |

Use uma lista sem repetições. A impossibilidade de observar tem precedência sobre as outras lacunas. A falta de autorização sempre bloqueia. A análise da fonte e a identificação de lacunas cabem ao QA ou agente. O comando só conhece as lacunas declaradas. Para retomar, preserve a decisão original, registre a resposta e revise os fatos. A ausência do campo mantém o contrato anterior.

### Conferir de quem é o resultado

Se a resposta identifica a entidade que contém o resultado, verifique o
identificador antes de atribuir o valor. Por exemplo, um total de 37
na célula errada pode enganar uma comparação limitada a `valor`.
Inclua nos fatos de API um campo de identidade fornecido pelo contrato
e pelos dados do cenário, independente do efeito testado.

```json
{
  "subject": "valor",
  "entity": { "field": "celula", "value": "D4" }
}
```

O trecho complementa os fatos completos. Aceita um identificador textual
não vazio ou inteiro seguro, inclusive zero. Preserve o tipo. O caminho
pode incluir níveis como `pedido.id`. Não sobreponha o campo de negócio
nem um de seus pais ou filhos. A ferramenta não deduz o identificador da
resposta. Se for indispensável e estiver ausente do contrato, esclareça
a condição antes de prosseguir. Para chaves compostas, registros criados
dinamicamente e busca por chave numa coleção sem posição fixa, use autoria
direta ou bloqueie por falta de observação.

Use uma suíte atual com controle e `reviewed`. O campo e o identificador
entram no token do cenário. O revisor confere ambos na fonte antes de
vincular o aceite. A prévia fornece o alvo em `probe.operation.entity`,
sem preencher o valor que o adaptador deve ler. A operação pode conter o
identificador entre suas entradas. No mesmo corpo leia o identificador e
depois o campo de negócio. Registre cada um uma vez, nessa ordem.
Para `readback`, repita o par na consulta inicial com etapa `api` e na
final com etapa `persistence`, preservando o recurso como alvo.
Uma captura ausente, duplicada, fora de ordem ou de outra entidade
bloqueia com `control-entity-unconfirmed` se o restante estiver válido.

Na execução, a spec confere o identificador antes de comparar o resultado.
Uma troca interrompe a prova do valor. O rastro de uma comparação concluída
registra o ID **lido** antes do valor de negócio em cada consulta. O mapa
não atribui cobertura independente ao identificador. Suítes sem `entity`
continuam gerando a comparação simples.

A geração com `entity` exige o marcador `// QA entity v1` na segunda
linha dos arquivos de suporte `comparison-model.ts`, `comparison-writer.ts`
e `comparison-playwright.ts`, após `// QA readback v3`. Se aparecer
`entity-support-required`, crie uma suíte atual em outra pasta e confira
as personalizações antes de migrar. Não copie somente o marcador.

### Cálculo após a resposta

O preço por hora está aprovado, mas a duração da reserva ainda é desconhecida.
O QA precisa perguntar pela duração. Digitar um preço hipotético como
`expected` já fixaria um resultado antes de obter o dado.

No pedido original, declare a fórmula aprovada em `sources`. Registre o
responsável e a revisão. O exemplo abaixo mostra uma única entrada dessa
lista. O contrato define uma tarifa de 20 reais por hora inteira, sem
outros componentes.

```json
{
  "kind": "contract",
  "ref": "docs/reserva.md#preco-hora",
  "revision": "3",
  "status": "approved",
  "reviewer": "Responsável pela tarifa",
  "expectedOrigin": "after-reply"
}
```

1. Deixe `expected` ausente. Use `gaps: ["input"]` e pergunte em
   `followUp.questions.input` quantas horas inteiras foram contratadas.
2. Se a resposta autorizada for três, preserve o pedido e acrescente
   `followUp.reply` como no procedimento a seguir. O revisor calcula
   independentemente 60 e registra o valor no parecer `followUp.ruling`.
3. O comando exige o vínculo com a pergunta original, um parecer de
   outra pessoa e uma suíte `reviewed`. O marcador `Source` da spec aponta
   para o contrato da tarifa. Preserve a mesma referência no aceite, na
   auditoria e no mapa. O marcador `Ruling` identifica o parecer do exemplo. Se a medição for 40, investigue
   a diferença. Não altere o valor do parecer para fazer o teste passar.

Esse caminho exige uma única fonte normativa vigente, aprovada e
identificada antes da resposta. Também vale para `precondition`.
Uma fonte em rascunho não basta. Inserir a marca depois da pergunta
invalida o vínculo com a resposta antiga. Se tiver que mudar o pedido,
preserve o histórico e solicite nova confirmação. Quando a própria
fórmula é incerta, registre a lacuna `rule`.

### Retomar um pedido sem perder o histórico

Uma oficina aceita duas peças por ordem. A ficha tem três peças, uma delas
em cortesia. Falta saber se a cortesia ocupa vaga. Pergunte pela condição
que decide o caso antes de sugerir um número. A resposta orienta o cálculo
e outra pessoa confere o resultado. O exemplo usa dados e nomes simulados.

```text
Pergunta sobre a cota → resposta da oficina → parecer independente
      clarify                  clarify                  │
                                         ┌─────────────┴──────────────┐
                                  diverge da medição            tudo confere
                                      investigate             rascunho revisado
```

**1. Abra a pergunta.** Salve o exemplo como `pergunta.json` numa pasta
separada de QA e execute `qa automation decide pergunta.json`. O comando
devolve `clarify`, as perguntas, as pendências e `followUp.requestToken`.

```json
{
  "id": "OF-12",
  "product": "oficina",
  "criterion": "limite-de-pecas",
  "revision": "3",
  "layer": "backend",
  "subject": "totalAceito",
  "authorization": "lab",
  "feasibility": "repeatable",
  "value": "recurring",
  "sources": [
    {
      "kind": "requirement",
      "ref": "docs/pecas.md#cota",
      "revision": "3",
      "status": "draft"
    }
  ],
  "gaps": ["rule"],
  "followUp": {
    "questions": {
      "rule": "Na ordem com duas peças pagas e uma cortesia, a cortesia ocupa vaga no limite de duas?"
    }
  }
}
```

**2. Anexe a resposta.** Faça uma cópia chamada `resposta.json`. Acrescente
o objeto abaixo em `followUp.reply` com o token real. Preserve as fontes,
as perguntas e a lista `gaps`. Use `draft` se a resposta estiver em avaliação.
Execute `qa automation decide resposta.json`. Confira o [motivo da pendência](#conferir-o-que-falta-responder)
antes de repetir uma pergunta. Se a resposta aprovada resolver categorias
inteiras e omitir outras, consulte `followUp.pending` para as categorias
que faltam. Quando todas estiverem aprovadas, o comando
ainda devolve `clarify` e fornece `followUp.replyToken` para o parecer.

```json
{
  "requestToken": "substitua-pelo-token-da-pergunta",
  "ref": "decisoes/oficina-12",
  "revision": "3",
  "reviewer": "Responsável da oficina",
  "status": "approved",
  "answers": {
    "rule": "A cortesia pode ser incluída além do limite de peças pagas."
  }
}
```

**3. Confira a conclusão.** O revisor recebe regra, dados e resposta, sem
acesso ao resultado medido. Em outra cópia, `parecer.json`, acrescente o
parecer em `followUp.ruling`. Neste exemplo, duas peças pagas mais uma
cortesia resultam em três peças aceitas. Substitua o token pelo da resposta.

```json
{
  "replyToken": "substitua-pelo-token-da-resposta",
  "kind": "decision",
  "ref": "docs/aceite-oficina.md#pecas",
  "revision": "3",
  "reviewer": "Revisora de operações",
  "status": "approved",
  "expected": 3
}
```

Execute `qa automation decide parecer.json`. O parecer aprovado exige
outro responsável, referência distinta e a mesma revisão. Ele soma uma
fonte normativa às originais. Quando a única regra vigente aprovada
tem revisor e revisão corretos, mas falta o valor da lacuna `rule`,
o parecer pode fornecê-lo. Ele passa a ser a fonte do esperado.
A regra original continua no histórico. Se a pergunta trata apenas de um
dado ou pré-condição, o parecer precisa confirmar uma regra já aprovada
com o resultado esperado ou uma fórmula marcada desde o início com
`after-reply`. Por exemplo, a resposta que identifica o lote
correto não estabelece como calcular o saldo. Se falta também a regra,
abra a pergunta correspondente e refaça a revisão do pedido completo.
Múltiplas fontes aprovadas
com alguma incompleta ainda exigem revisão. Uma contradição entre regras continua
pendente. Se `observed` já fosse 2 na pergunta inicial, a decisão depois
do parecer seria `investigate`. Uma duplicata continua dispensada, salvo
divergência que exija investigação. Falta de autorização ou de um meio
de observar o efeito continua bloqueando o caso.

Quando obtiver `automate`, use o arquivo completo com `project preview`
e `project generate` em uma [suíte reviewed](automacao-projeto.md#conferir-também-o-exemplo-aprovado).
O `resolutionToken` vincula o rascunho à resposta. O `rulingToken` identifica o parecer sem expor o valor esperado. Se a resposta mudar,
refaça o parecer, o exemplo de aceite e a captura. Uma suíte comum não
pode emitir uma spec retomada.

O comando só lê os arquivos informados. Guarde cada etapa e a saída no
espaço de QA. Os tokens conferem a correspondência entre os registros.
Não autenticam autores, não interpretam o sentido de uma resposta e
não detectam a remoção de todo o histórico. Se o texto disser apenas
“como hoje na tela”, mantenha a resposta em `draft`.

### Conferir o que falta responder

Uma rede de oficinas precisa decidir se um equipamento recebe uma peça
gratuita. O relato dá o modelo, mas não informa qual é o prazo de garantia
nem a data de compra. O trecho dos fatos para essa consulta fica assim.

```json
{
  "gaps": ["rule", "input"],
  "followUp": {
    "questions": {
      "rule": "Qual prazo e qual critério de contagem valem para esse modelo?",
      "input": "Em que data o cliente comprou este equipamento?"
    }
  }
}
```

Quando faltar o valor salvo antes de uma alteração de API, [registre a
releitura desde o início](automacao-projeto.md#confirmar-o-estado-inicial-sem-perder-a-releitura).
A CLI confere se a resposta tipada corresponde à modalidade declarada.

Para escolher a categoria, imagine outro pedido na mesma configuração.
O prazo de garantia do modelo vale para vários pedidos (`rule`). A data
da compra muda conforme o pedido (`input`). A situação que a solicitação
precisa ter antes da ação pertence a `precondition`.

Se o sistema exigir uma solicitação aberta e uma peça reservada, evite
perguntar apenas se as duas condições estão prontas. Um “não” ainda
deixa dúvida sobre qual preparar. Peça o estado de cada uma e, quando
necessário, como obter o estado que falta.

Se a resposta aprovada trouxer só a data, o comando mantém `rule` em
`pending`. Guarde a data, obtenha o complemento e envie as duas respostas
juntas, vinculadas à mesma pergunta. `pending` indica o que ainda não tem
resposta válida. A CLI confere estrutura e vínculos. Cabe ao QA conferir
se o texto recebido resolve de fato a condição de negócio.

Se a pergunta em `rule` pede prazo e critério de contagem e a resposta
diz apenas “30 dias”, ainda falta saber quando a contagem começa.
Mantenha a resposta em `draft` e peça só esse complemento. A CLI vê um
campo preenchido e não distingue as partes da pergunta. Não marque
uma categoria como resolvida até verificar cada condição material.

| Motivo em `qa automation decide` | O que fazer |
| --- | --- |
| `follow-up-question-required` | Uma lacuna declarada está sem pergunta. Preencha a pergunta antes de consultar o responsável. |
| `follow-up-question-out-of-scope` | Há uma pergunta fora de `gaps`. Confira se a condição muda o efeito e alinhe o pedido. |
| `follow-up-answer-out-of-scope` | A resposta contém uma categoria que o pedido não abrangia. A resposta inteira segue sem efeito. Preserve-a e reconfirme o escopo. |
| `follow-up-reply-draft` | A resposta continua em rascunho. Verifique a aprovação antes de repetir as perguntas. |

Alterar as perguntas ou as lacunas muda o `requestToken`. Preserve o
pedido anterior e reconfirme os dados aplicáveis sob o novo vínculo.
Um token de pergunta identifica o registro mesmo quando ele ainda precisa
de correção. Para liberar o `replyToken` do parecer independente, a CLI
exige uma resposta aprovada, vínculos válidos e texto de pergunta e
resposta preenchido para cada categoria declarada.

### Medição recebida depois da pergunta

O pedido já foi enviado quando chega uma captura do mesmo efeito, nas
mesmas condições. No exemplo das peças, o registro mostra 2. Preserve
o pedido original e inclua este objeto em `followUp.measurement` junto
da resposta. Substitua o token pelo da pergunta.

```json
{
  "requestToken": "substitua-pelo-token-da-pergunta",
  "ref": "capturas/oficina-pecas.json",
  "revision": "3",
  "observed": 2
}
```

1. Confira a entrega, o registro, o instante e a condição da captura.
   A referência deve ser própria e distinta das fontes, da resposta e
   do parecer. Use um valor exato, inclusive `null` se foi esse o valor
   observado. Um relato aproximado exige uma nova medição.
2. Execute `qa automation decide` com o arquivo atualizado. O token da
   pergunta continua igual. Para uma resposta aprovada e completa, o
   novo `replyToken` passa a incluir a captura. Confira se a revisão e o
   token da pergunta coincidem antes de pedir o parecer.
3. Prepare para o revisor um extrato com a regra, as condições do caso,
   a pergunta e a resposta. Retire `observed`, `followUp.measurement`,
   a proposta de esperado e trechos que revelem o resultado do produto.
   Preserve os originais. O revisor calcula o esperado. Vincule o parecer
   ao token atualizado e repita a decisão. Neste exemplo, o esperado é 3.
   A captura de 2 envia o pedido para `investigate`, mesmo que o primeiro
   `observed` do pedido tenha sido 3. A ordem inversa também exige investigação.

Preserve os arquivos de cada etapa. Alterar, remover ou acrescentar essa
medição exige outro parecer e invalida o aceite anterior. O campo opcional
comporta uma medição adicional. Se surgirem outras, preserve todas e refaça
a análise com as evidências completas em um novo pedido. A CLI verifica
os vínculos declarados. Cabe ao QA confirmar a procedência e a equivalência
das condições.

## 2. Crie a automação

Use o [gerador de projetos](automacao-projeto.md) para preparar repositórios independentes. Quando uma referência confiável estiver disponível, fixe o token no projeto e confira a [medição anterior à geração](automacao-projeto.md#conferir-o-efeito-antes-de-escrever-a-spec). A decisão é recalculada ao gerar. O retorno `draft: true` identifica um rascunho executável no espaço isolado. Esse retorno não promove a spec. A IA deve ler a documentação da suíte, conferir o roteiro e mostrar a comparação que protege a regra. Para um fluxo que excede o roteiro disponível, documente a lacuna e faça revisão específica antes de acrescentar código na suíte autorizada. Nunca troque uma prova de persistência por uma verificação do status da chamada.

Para ferramentas do projeto use `qa automation tools` com qa-atualizar. Ensaiar em cópia, preservar extensões, conferir o resultado e revisar a alteração antes da promoção.

### Adotar em uma suíte existente

No espaço de QA, comece com `qa automation project init CAMINHO_ABSOLUTO_NOVO`. Selecione uma suíte Node com testes em arquivos `.spec`, `.test` ou `.cy`. Escolha material sem credenciais ou dados reais. Use uma origem de automação autorizada e uma pasta de destino fora de qualquer repositório.

```sh
qa automation adopt WORKSPACE ORIGEM api pedidos-api pedidos
qa automation adopt WORKSPACE ORIGEM api pedidos-api pedidos FINGERPRINT
```

A primeira chamada faz inventário. Confira caminho, perfil, arquivos oficiais e conflitos. A segunda recebe o `fingerprint` da prévia aprovada. A cópia inclui arquivos locais, exceto `.git` e `node_modules`. O processo recusa links e não altera a origem, scripts, pipeline ou dependências. O marcador é gravado por último. Em erro, preserve a cópia incompleta para inspeção e escolha outro destino. O próximo passo é revisar e integrar o núcleo à configuração da suíte. A cópia inicial não instala automaticamente os adaptadores de testes gerados.

Use os [padrões de automação](automacao-padroes.md) para revisar o código, o [catálogo de regras](automacao-regras.md) para ligar códigos de regra a casos e o [guia de atualização](automacao-atualizar.md) para manter as ferramentas instaladas.

## 3. Teste a prova e o diagnóstico

Use `qa automation doctor contraste.json` para conferir um controle correto e uma regressão conhecida. A comparação central deve falhar pelo efeito indicado. Use `qa automation forensics tentativas.json` para localizar a primeira divergência observável. Falta de evidência deixa o diagnóstico inconclusivo. Os comandos dependem de rastros correlacionados. Um resumo JUnit, sozinho, não demonstra que a asserção foi executada.

No checkout de desenvolvimento, há um ensaio de sensibilidade da própria ferramenta em `tests/unit/automation-sensitivity.test.ts`. Ele usa sequências sintéticas com erros deliberados e não concede crédito de promoção.

```sh
node --import tsx --test tests/unit/automation-sensitivity.test.ts
```

### Fixar cada entrega antes da execução

Antes de executar, prepare um arquivo JSON por lado com a identidade que o
responsável pelo laboratório conferiu. Use apenas o objeto `delivery` do mapa,
sem uma chave externa. Por exemplo, em `controle.json` use o objeto abaixo.

```json
{
  "organization": "qa",
  "product": "clube",
  "version": "controle",
  "environment": "lab",
  "profile": "padrao",
  "components": { "api": "rev-3" }
}
```

Copie a identidade da outra implantação para `contraste.json`. Neste exemplo,
essa entrega tem versão `contraste` e componente `api` em `rev-4`.
Confirme a versão instalada e os componentes nos dois ambientes de teste.

```powershell
$controle = qa automation identity controle.json | ConvertFrom-Json
$contraste = qa automation identity contraste.json | ConvertFrom-Json
```

Use `$controle.token` em `QA_DELIVERY` antes da primeira execução e
`$contraste.token` antes da outra. Guarde os manifestos originais. O token
inclui o perfil do produto, por exemplo `padrao`, que deve ser comum a tela
e API da mesma entrega. Já o perfil da suíte em `scope.profile` identifica
o executor, com valores `playwright`, `cypress` ou `api`. Esses perfis podem
coexistir em um único catálogo, inclusive no mesmo gate. Uma mudança de
componente exige nova captura, mesmo se o rótulo da versão for mantido.

### Montar o contraste sem transcrever resultados

Para testes gerados com captura ativa, exporte os rastros locais de controle e contraste e use `qa automation contrast plano.json`. Consulte os [formatos de diagnóstico](automacao-diagnostico.md). Declare a lista de tentativas esperadas antes de executar. Depois, associe os arquivos correspondentes, incluindo repetições e erros. Use a mesma revisão do teste e o mesmo critério em ambos os lados. O esperado vem de `fatos.json`, nunca dos arquivos observados.

```json
{
  "schema": 1,
  "facts": "fatos.json",
  "scope": {
    "organization": "qa",
    "product": "clube",
    "environment": "lab",
    "project": "clube-api",
    "profile": "api",
    "testRevision": "spec-7"
  },
  "baseline": {
    "delivery": "substitua-pelo-token-do-controle",
    "expected": [{ "caseId": "SALDO-04", "run": "R1", "repeat": 0, "retry": 0 }],
    "files": ["evidencias/controle.json"]
  },
  "contrast": {
    "delivery": "substitua-pelo-token-do-contraste",
    "expected": [{ "caseId": "SALDO-04", "run": "R2", "repeat": 0, "retry": 0 }],
    "files": ["evidencias/contraste.json"]
  }
}
```

O caso com divergência no primeiro exemplo fica em investigação. Só use o contraste com uma entrada efetivamente liberada para automação. O resultado não atualiza sozinho o mapa. A lista declarada e a identidade dos arquivos precisam de conferência com o executor. Um arquivo ausente da lista de esperados e da lista observada não pode ser detectado pela comparação dessas duas listas.

### Levar comparações revisadas ao mapa

`qa automation link catalogo.json revisao.json` devolve o catálogo completo
em JSON com observações adicionais. Salve em **outro arquivo**, preservando
a entrada original. O comando lê os rastros do plano de contraste de novo.
O catálogo de entrada deve conter o critério aprovado e o vínculo revisado
com `test` igual ao ID literal do caso, uma asserção específica, a mesma
fonte, camada e revisão e o hash da versão da suíte em `testRevision`.

Use o mesmo identificador exato de revisor em `binding.reviewer` e
`links[].reviewer`. Identifique a pessoa que aprovou a relação entre o teste
e o critério. Ela pode ser diferente de quem aprovou a regra do produto.
Antes de assinar a revisão, confronte os arquivos do executor com os da
comparação e o texto da regra. Confira o projeto, o valor esperado, o efeito,
os componentes e o responsável. No exemplo abaixo, substitua o hash pelo
`evidenceHash` devolvido por `contrast` para o par que acabou de revisar.

```json
{
  "schema": 1,
  "delivery": {
    "organization": "qa",
    "product": "clube",
    "version": "controle",
    "environment": "lab",
    "profile": "padrao",
    "components": { "api": "rev-3" }
  },
  "links": [{
    "binding": "prova-saldo",
    "reviewer": "Marta",
    "project": "clube-api",
    "side": "baseline",
    "counterpart": {
      "organization": "qa",
      "product": "clube",
      "version": "contraste",
      "environment": "lab",
      "profile": "padrao",
      "components": { "api": "rev-4" }
    },
    "plan": "plano.json",
    "evidenceHash": "substitua-pelo-hash-revisado",
    "approved": {
      "rule": "O cancelamento devolve os 12 créditos ao saldo de 45.",
      "assertion": "O campo saldo corresponde a 57 créditos.",
      "subject": "saldo",
      "expected": 57
    }
  }]
}
```

O revisor registra em `approved` o texto exato de `criterion.expected` e de
`binding.assertion`, o campo da API ou identificador da tela e o valor
esperado no tipo original. Uma mudança de texto exige nova revisão, mesmo
que o número da revisão tenha sido mantido. A CLI confere igualdade e tipos.
Para um campo de API presente com valor nulo, registre `"expected": null`
no parecer e mantenha `criterion.expected` como o texto do critério.
Cabe ao responsável verificar o significado e a correspondência com o
requisito original. Não preencha a revisão copiando os campos automaticamente.

Ao revisar uma [prova de gravação](automacao-projeto.md#comprovar-gravação-por-releitura),
inclua em `approved` também o objeto `readback` com os valores conferidos
independentemente. Por exemplo, `"readback": {"resource":"/preferencias/pessoa-7","initial":false}`.
O campo `subject` permanece o caminho do valor no JSON. A CLI exige
uma leitura inicial do recurso antes da leitura final nos dois lados
do contraste. Uma captura antiga de `api/response` não basta.
O estado inicial e o recurso são conferidos de novo no vínculo e na
revisão da entrega. Esses dois dados não são exigidos no modo de
resposta simples. O formato escalar de geração rejeita o número `-0`
porque sua serialização JSON comum perde o sinal.

Se os fatos incluírem `entity`, inclua em `approved` o mesmo identificador
revisado e seu campo, por exemplo `"entity": {"field": "celula", "value": "D4"}`.
O contraste precisa de uma observação correspondente nos dois lados, antes
do valor e, quando aplicável, antes da leitura inicial. Uma captura antiga
sem o ID não autoriza o crédito. `entity-unproven` indica a falta de prova.

Escolha `baseline` para registrar a execução correta ou `contrast` para a
entrega com a regressão. O catálogo identifica o lado escolhido e
`counterpart` contém a identidade completa do lado oposto. Ao trocar de
lado, inverta também esses dois manifestos. Os dois tokens precisam
coincidir com os dos rastros. Rastros antigos com rótulos simples só
servem para diagnóstico. Reexecute com captura final e identidade integral. Um contraste comprovado registra a falha da entrega
defeituosa e impede seu aceite. Por padrão, casos inconclusivos, repetidos, históricos ou
sem revisão permanecem no diagnóstico e impedem a importação daquele lote.
O ID da tentativa no mapa serializa a lista com execução, repetição e retry.
Por exemplo, no escopo do gate use `"runs": ["[\"R1\",0,0]"]`.
A revisão liga declarações aos rastros. A identidade do revisor e a
correspondência entre a versão declarada e os binários dependem de conferência.

Use a entrada resultante em `product-map render` e `automation document`.
Para decidir a entrega prefira reler os rastros no gate conforme a seção 4. Os três resolvem as mesmas regras de conhecimento,
sessões e inventário do catálogo original. Para fontes externas declaradas
acrescente os mesmos argumentos `alias=diretório-absoluto` ao final das
chamadas. O gate retém a aprovação se houver parte omitida, indisponível,
incompleta ou desatualizada no inventário.

### Registrar uma interrupção no mapa

Uma execução mediu o resultado correto e a segunda parou antes de concluir
a leitura. As duas tentativas existem, mas o par não comprova a regressão.
Para preservar esse histórico, use a opção explícita na importação.

```powershell
qa automation link --record-inconclusive catalogo.json revisao.json
```

Rode uma vez por entrega, usando a revisão do lado correspondente e
salvando cada saída em um arquivo novo. Em cada par interrompido as
duas observações recebem `checked: false` e `outcome: "inconclusive"`.
Um vínculo já revisado continua contando na estrutura do mapa. A tentativa
não comprova execução nem libera o gate. Pares demonstrados no mesmo lote
mantêm os resultados originais.

O modo requer os rastros completos das tentativas planejadas, inclusive
a que terminou em `interrupted`, e um pareamento válido. Uma tentativa
faltante, pulada, duplicada, histórica ou sem par continua impedindo a
importação. O hash, a entrega, a regra e a revisão permanecem obrigatórios.
A opção não se aplica a `gate`. Para comprovar o comportamento, resolva
a interrupção e conserve a nova tentativa com sua própria identidade.

## 4. Revise documentação e entrega

Use `qa automation document catalog.json` com uma exportação completa e revisada do [mapa de cobertura](mapa-cobertura.md) com os campos schema, delivery, criteria, bindings e observations. O rascunho separa escopo, fonte, provas e execução. A qa-documentar complementa o README e pede validação de reprodução. Não importe sessões implicitamente.

Fixe o escopo obrigatório antes de executar. Para uma suíte gerada, execute `qa automation gate catalogo.json escopo.json` com o catálogo **original**, sem importar antes as tentativas dessa entrega. O campo `review` manda conferir o contraste novamente. Cada tentativa exigida deve vir dos arquivos revisados. Em `delivery`, copie a identidade integral planejada. Cada entrada exige o vínculo revisado, a revisão do teste e os IDs de tentativas previstos. Cada repetição tem seu próprio ID.

```json
{
  "delivery": {
    "organization": "qa",
    "product": "clube",
    "version": "controle",
    "environment": "lab",
    "profile": "padrao",
    "components": { "api": "rev-3" }
  },
  "review": "revisao.json",
  "controlToken": "substitua-pelo-token-do-controle",
  "required": [
    {
      "id": "devolucao",
      "revision": "4",
      "layer": "backend",
      "binding": "prova-saldo",
      "testRevision": "spec-7",
      "runs": ["[\"R1\",0,0]"]
    }
  ]
}
```

### Conferir o plano anterior à geração

Se a equipe planejar dez testes e conseguir gerar nove, montar o catálogo
e o escopo só a partir dos arquivos emitidos pode dar nove aprovações sem
revelar a ausência. Antes da geração, preserve separadamente a entrega,
a lista de critérios e as tentativas previstas. Vínculos e revisões de
specs ainda não existem nessa etapa.

```json
{
  "schema": 1,
  "delivery": {
    "organization": "qa",
    "product": "clube",
    "version": "controle",
    "environment": "lab",
    "profile": "padrao",
    "components": { "api": "rev-3" }
  },
  "planned": [
    { "id": "devolucao", "revision": "4", "layer": "backend", "runs": ["[\"R1\",0,0]"] },
    { "id": "estorno", "revision": "2", "layer": "backend", "runs": ["[\"R1\",0,0]"] }
  ]
}
```

```powershell
qa automation gate catalogo.json escopo.json --plan plano-original.json
```

Use `--plan` logo após o escopo, antes das origens externas. O plano e o
escopo usam a mesma entrega. No exemplo, se o escopo exigir somente
`devolucao`, a saída terá `coveragePlan.missing: ["estorno"]` e
`passed: false`. Confira também `unexpected` para critérios acrescentados
e `changed` para revisão, camada ou conjunto de tentativas diferente.
A ordem dos critérios e das tentativas não altera o resultado.

Exija `coveragePlan.matched: true` junto das demais verificações na
automação da entrega. Sem a opção, o comando ainda avalia o escopo
recebido e não informa `coveragePlan`. Proteja o plano original contra
edições posteriores. Se nenhum teste foi gerado, a ausência de escopo
válido já impede a aprovação.

### Conferir a origem dos esperados

O gate confere a execução. Para também conferir de onde veio cada valor
esperado, passe o pedido e o selo guardado pelo operador, depois de `--plan`
e, no `api gate`, de `--cleanup`.

```powershell
qa automation gate catalogo.json escopo.json --plan plano-original.json --oracle pedido.json --seal $selo
```

A saída ganha `oracle`, e `passed` exige que cada critério do escopo tenha uma
asserção aceita. Sem a opção, o gate não informa nada sobre a origem dos
valores. Veja os formatos e limites na
[conferência dos esperados](automacao-esperados.md).

### Conferir o controle da entrega

Antes dos ensaios, um responsável independente deve verificar a entrega de referência, calcular `$controle.token` na seção 3 e gravá-lo em `controlToken`. Preserve esse escopo fora das entradas geradas. Ao avaliar a outra entrega, mantenha esse mesmo token. O comando confere a referência de todos os pares. Uma troca entre controle e contraste pode transformar um teste que aceita o bug em aparente sucesso. Se o controle estiver incorreto na origem, a ferramenta não tem como descobrir isso sozinha.

O plano confere a lista de critérios e as tentativas. A revisão independente confirma o tipo de prova, inclusive a releitura em caso de persistência. Para promover uma suíte gerada, exija `coveragePlan.matched: true`, `verification: "pinned-control"` e `passed: true`. Com revisão sem token, o resultado é `unverified-control` e `passed: false`. Um token divergente invalida a entrada. O modo `normalized` serve à avaliação de catálogos externos e não comprova o contraste do gerador.

Para catálogos externos normalizados sem plano de contraste, omitir `review` verifica apenas o retrato importado. Esse modo pressupõe uma origem confiável e não detecta edições posteriores dos rastros. Proteja o escopo prévio, a revisão e as versões do executor separadamente. A conferência local não autentica quem editou os arquivos.

Os arquivos de `decide`, `document` e `gate` são JSON relativos à raiz de QA. Entrada inválida gera erro. Para uma decisão de entrega, exija também `passed === true`. Não use só o código de saída. A ausência de um critério de alto risco do catálogo impede aprovação automática. Verificações manuais exigem revisão própria. Um mapa com uma regra falhando pode demonstrar a eficácia do teste, mas a entrega afetada permanece reprovada. O gate não certifica a autenticidade da evidência nem o conjunto de métricas de excelência.

### Parecer de promoção em observação

Depois do gate, peça um parecer sobre a suíte gerada. Use `api gate` para escopo com escrita de API e `gate` para escopo só de leitura. O parecer não confere se o gate rodou nem se passou. `ready` não substitui essa aprovação.

```powershell
qa automation promotion catalogo.json escopo.json --plan plano-original.json --cleanup limpeza.json
```

`--plan`, `--cleanup` e as origens `alias=pasta` são opcionais na chamada. A falta deles pode impedir `ready`. Se o arquivo indicado em `--plan` ou `--cleanup` não existe, a suíte fica retida, mesmo só com leituras. O comando está em observação ([ADR 0061](arquitetura/decisoes/0061-promocao-observada.md)). Ele não substitui nem altera `gate`, `api gate` ou catálogos normalizados. O código de saída não muda com a decisão. Leia o campo `decision`.

No plano original, cada item de `planned` aceita o campo opcional `proof`. Fixe `proof` e [`dataMode`](automacao-api.md#decidir-sobre-a-prova) antes de gerar.

```json
{ "id": "devolucao", "revision": "4", "layer": "backend", "runs": ["[\"R1\",0,0]"], "dataMode": "write", "proof": "persistence" }
```

Os valores são `response`, `persistence`, `screen`, `sequence`, `repetition`, `concurrency` e `manual`. O tipo observado vem do contraste revisado (resposta, releitura ou tela). A declaração e o `dataMode` não comprovam o tipo. `sequence`, `repetition`, `concurrency` e `manual` vão a revisão. Planos sem `proof` continuam válidos nos gates e o parecer os envia a revisão. Uma versão anterior da CLI recusa o campo novo.

| Campo da saída | Conteúdo |
| --- | --- |
| `schemaVersion`, `mode` | Versão do formato e `observation`. |
| `decision` | `ready`, `review` ou `hold`. |
| `humanAcceptance` | Sempre `not-recorded`. O parecer não afirma aceite humano. |
| `delivery`, `planHash` | Entrega avaliada e hash para comparar o plano com a cópia preservada. |
| `product` | `status` (`passed`, `failed` ou `incomplete`) e `results`, separados da decisão sobre a suíte. |
| `coveragePlan`, `cleanup`, `inventory` | Conferência do plano, da limpeza e do inventário. |
| `criteria` | `id`, `layer`, `binding`, `status`, `proof.planned`, `proof.observed` e `reasons`. |
| `reasons` | `code`, `ids`, `owner`, `action` e `detail`. |

`ready` exige plano anterior completo, controle fixado, revisão atual, resultado aprovado, inventário completo, tipo de prova confirmado e limpeza vinculada para toda escrita de API, inclusive a que só ocorre no preparo. Trate cada motivo com o responsável indicado em `owner`: `planner`, `author`, `reviewer`, `executor` ou `qa-owner`.

Um motivo `hold` prevalece sobre `review`. Só a ausência de motivos produz `ready`.

| `code` | Efeito | O que indica |
| --- | --- | --- |
| `plan-missing`, `plan-mismatch` | `hold` | Falta o plano anterior ou o escopo diverge dele. |
| `proof-kind-missing` | `review` | O plano não declara `proof`. |
| `data-unclassified` | `hold` | O escopo não declara `dataMode`. |
| `control-not-pinned` | `hold` | O controle não está fixado. |
| `normalized-evidence`, `review-missing` | `hold` | O escopo não cita uma revisão de contraste ou o arquivo citado não existe. |
| `missing-reviewed-contrast` | `review` | Falta contraste revisado, como na autoria direta. |
| `contrast-refused` | `hold` | O contraste revisado foi recusado. A causa fica em `detail`. |
| `contrast-outside-scope` | `hold` | A revisão tem um contraste aceito cujo `binding` ou tentativa não está no escopo, seja de resposta, releitura ou tela. O `binding` fica em `detail`. Sem critério do escopo relacionado, `ids` fica vazio. |
| `product-failed` | `hold` | Uma comparação falhou ou ficou instável no produto. |
| `delivery-not-passed` | `hold` | Critério, vínculo, revisão ou tentativas não chegaram a um resultado aprovado. |
| `high-risk-omitted`, `inventory-incomplete` | `hold` | Falta um critério de alto risco ou parte do inventário. |
| `gate-split-required` | `hold` | O escopo junta tela e escrita de API. Nenhum gate aceita essa combinação. |
| `cleanup-missing`, `cleanup-refused` | `hold` | Falta o índice de limpeza ou ele foi recusado. A conferência é conjunta e marca todas as escritas de API. O índice deve conter só essas escritas. Se o arquivo indicado em `--cleanup` não existe, `cleanup-missing` marca o escopo inteiro. |
| `cleanup-unverified` | `review` | Há recibos, mas falta um contraste de API aceito para ligá-los às tentativas. |
| `web-cleanup-review` | `review` | A limpeza da tela precisa de revisão. |
| `proof-insufficient` | `hold` | O plano pede releitura e só a resposta foi observada. |
| `proof-mismatch` | `hold` | O tipo observado difere do planejado nos demais casos. |
| `unsupported-proof` | `review` | Sequência, repetição ou concorrência, ainda sem prova suportada. |
| `write-declared-as-read` | `hold` | Uma releitura ou um recibo mostra escrita em um critério declarado como leitura. |
| `manual-review` | `review` | O critério exige revisão humana. |

O mesmo escopo aceita leituras de tela e de API. A tela não exige diário de API. Uma escrita de tela vai a revisão, pois nenhum dos gates a aceita.

Tela com escrita de API precisa ser dividida por camada. `gate` recusa a escrita e `api gate` recusa a tela. Separe catálogo, plano, escopo e revisão de contraste antes de gerar. Dividir só o escopo não basta: os gates reprovam um critério de alto risco do catálogo que falte nele. Confira que a união das partes mantém todos os critérios e rode gate e parecer em cada uma. Se a suíte já foi gerada, preserve o plano original e registre a divisão com o responsável pelo planejamento.

A revisão citada no escopo deve conter só os contrastes desse escopo. Se você dividir o escopo e reutilizar a revisão inteira, o parecer retém a suíte com `contrast-outside-scope`. Inclua o contraste no plano e no escopo ou divida também catálogo, plano e revisão. Não retire um contraste da revisão só para obter `ready`, porque ele pode ser a única prova de uma escrita.

A CLI não autentica quem revisou nem quando o plano foi criado. Ela também não descobre uma escrita não declarada no preparo, salvo se a releitura ou um recibo a revelar.

## 5. Auditar a suíte

Execute `qa automation audit PROJETO plano.json recibo.json` no espaço de QA.
O [guia de auditoria](automacao-auditoria.md) descreve como vincular
arquivos, fontes, casos e comprovantes à mesma revisão. Investigue cada
bloqueio. A ausência de bloqueios objetivos mantém a revisão humana pendente.
Para aprovar uma entrega ainda é necessário o gate da seção anterior.

## 6. Avaliar a evolução

Use os [critérios de excelência da automação](automacao-criterios.md) para medir a qualidade do ecossistema. Um teste ou uma suíte isolada não certifica a skill.
