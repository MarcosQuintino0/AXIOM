# Como medir o Acervo (Knowledge Core)

Para repetir a prova de uma versão anterior e verificar cada perda, siga o [guia de regressão do Acervo](regressao-acervo.md). A rodada aberta abaixo também continua disponível.

## Rodada aberta local

Com Node e dependências instaladas, execute na raiz da AXIOM.

```sh
npm run --silent knowledge:benchmark
npm run --silent knowledge:benchmark -- --continuation
```

Cada execução monta 12 acervos sintéticos em diretórios temporários, consulta
as fontes com o fluxo de investigação e remove os diretórios. Não chama
modelos nem acessa o cadastro de produtos. A saída JSON traz o identificador
da coleção, linhas recuperadas por posição, ação sugerida, parecer por chave,
mapa, prévia de plano e tamanhos. As durações são amostras locais.
O identificador cobre os exercícios, sem incluir os algoritmos de montagem
ou pontuação. Compare apenas com a mesma versão desses arquivos e do
protocolo. O medidor foi idêntico entre `0e288a6` e `c0ac37b`.

`hit5` responde se apareceu alguma linha necessária até a quinta posição.
`complete5` exige todas as linhas necessárias. A fonte vencida fica fora
desses dois denominadores. Qualquer retorno dela interrompe o ensaio.
Confira os [resultados por versão](../../evals/results/evolucao-conhecimento.md).

## Quando registrar uma consulta

O monitor é voluntário. Encaminhe os comandos da missão ao processo
`npm run --silent knowledge:usage -- session`. Ele recebe e responde um
objeto JSON por linha. A primeira mensagem abre a missão. O operador declara
se a tarefa era elegível para consulta. Isso não concede acesso a fontes.

```jsonl
{"action":"start","eligible":true}
{"action":"context","args":["./qa","scope.json","catalog.json","investigate","Cancelar venda","--continuation"]}
{"action":"finish"}
```

Use apenas arquivos previamente autorizados e sincronizados no diretório de QA.
O exemplo usa a mesma ordem de argumentos de `knowledge context`.
Envie `abort` para registrar interrupção voluntária. Cada processo atende
uma missão. Os limites são mil comandos e 65.536 caracteres por linha.
Uma missão cega é recusada antes da leitura do catálogo.

**Não grave o fluxo inteiro.** A resposta ao comando `context` contém
o conteúdo entregue e pode trazer mensagens de erro privadas. O consumidor
deve usar a resposta em memória e separar somente `type=summary`.
Para uma sequência de laboratório que dispensa as respostas ao vivo, use
`session --summary-only`. O processo não grava arquivos de telemetria.
Retenha os resumos apenas até gerar o relatório local e conferir as perdas.
Não envie consultas, fontes, nomes de produtos ou recibos ao Git.

## Conferir a coleta

Exemplo no PowerShell que cria apenas uma sessão sintética sem consulta.
Espere duas missões de propósito para verificar a contagem ausente.

```powershell
$entrada = @('{"action":"start","eligible":true}', '{"action":"finish"}')
$resumo = $entrada | npm.cmd run --silent knowledge:usage -- session --summary-only
$resumo | npm.cmd run --silent knowledge:usage -- report --expected 2
```

O resultado esperado é uma missão elegível sem consulta e uma ausente.
Informe o total planejado por uma fonte independente. O agregador recusa
IDs repetidos, campos extras e contagens incompatíveis. Os identificadores
são aleatórios por processo. Reiniciar uma missão gera um novo ID.

| Estado | Leitura |
| --- | --- |
| `observed` | Houve consulta bem-sucedida em missão concluída sem perda detectada. |
| `partial` | Houve sucesso, mas também erro, rejeição ou interrupção. |
| `failed` | Houve tentativa perdida e nenhum sucesso. |
| `no-query` | Missão elegível concluída sem chamada encaminhada. |
| `not-eligible` | Missão declarada inelegível concluída sem chamada. |
| `unknown` | Faltou encerramento normal e não há evidência suficiente. |

Um sucesso pode trazer zero trechos. Repetição compara argumentos idênticos
na mesma sessão. O resumo conta alertas, lacunas, conflitos, omissões,
continuações e tempo do fluxo local. Não mede leitura efetiva pelo agente.
Consultas diretas fora do monitor, entregas automáticas e leituras de
arquivos ficam fora desta sessão manual. Para desligar, use a CLI habitual.
Para retirar a expansão, omita `--continuation`.

Para medir uso entre as missões elegíveis com resumo recebido, some
`eligibleCollections.observed` e `eligibleCollections.partial` e divida por
`missions.eligible`. Se o denominador for zero, informe “sem medição”.
Mostre as faltantes, falhas e interrupções ao lado da taxa. Nunca use
`collections.observed` como numerador dessa fração, pois ele também
conta consultas fora do grupo elegível.

## Comparação V5 a V10

Na raiz com dependências instaladas, rode a coleção aberta ou passe uma
lista sintética local via entrada padrão. Reserve o segundo comando para
dados de desenvolvimento fora do Git, sem produtos reais ou reserva cega.

```powershell
npm.cmd run --silent knowledge:benchmark -- --study
Get-Content -Raw -Encoding utf8 .\casos.json | npm.cmd run --silent knowledge:benchmark -- --study --external
```

Um exemplo de entrada com uma regra simples seria

```json
[{"category":"simple","query":"validade do vale","observed":"Aceitou no terceiro dia.","lines":["O vale dura dois dias."],"required":[1],"expected":"defect"}]
```

As linhas começam em 1. Use `missing` com lista vazia quando faltar regra.
O [validador](../../scripts/knowledge-benchmark/challenge-input.ts) define
os outros tipos e limites. Só o avaliador conhece o gabarito. O relatório
contém números por posição do caso e perfil, sem o texto de entrada.
Confira o identificador da coleção, versão do código e opções antes de
comparar ganhos e perdas. Para denominadores, perfis e limitações, consulte
o [estudo](../../evals/results/evolucao-conhecimento-2.md). O comando mede
a busca local. A rodada de agentes é um experimento separado.

## Entrega automática por produto

Na sessão autorizada do operador, `QA_KNOWLEDGE_USAGE=1` acrescenta
`knowledgeUsage` às respostas instrumentadas de preparo e retomada.
Não use cadastro de produto em revisão independente ou avaliação cega.
Conte uma entrega por resposta do comando. `requested` conta contextos
pedidos pela rota. `attempts` conta os envolvidos na consulta, inclusive
quando uma falha anterior à busca deixa o acervo indisponível. `errors`
conta tentativas sem resposta. Uma resposta vazia entra em `empty`.
Uma exceção que interrompe o comando pode impedir a emissão do resumo.
Conte essa falta separadamente. Um mesmo conflito pode aparecer em
dois contextos. A duração cobre a consulta antes da compactação.

A ferramenta não salva uma série histórica. Se precisar consolidar dados,
separe apenas o resumo numérico e seus rótulos fixos. A resposta completa
pode conter material privado. Entrega não demonstra leitura nem frequência
de pesquisa espontânea. Para buscas manuais use a sessão descrita acima.
Ela aceita as opções de ampliação. Seu resumo conta apoio sem espaço ou
sem vaga. Confira ambiguidades e retenções na própria resposta.
Nem o resumo da sessão nem o automático somam `omitted.withheldTerms`.

De forma independente, `QA_KNOWLEDGE_PILOT=expanded` ativa as quatro
[opções de busca](consulta-hibrida.md) na entrega automática.
`QA_KNOWLEDGE_PILOT=compact` acrescenta o transporte compacto. Se a
reconstrução falhar a entrega automática preserva o formato completo.
Use apenas com consumidores preparados. Remova as duas variáveis para
encerrar o piloto. A correção de equivalências contestadas vale sempre.

## Como localizar uma perda de prova

Use casos sintéticos de desenvolvimento no formato da comparação externa.
O diagnóstico usa o perfil V10 com cinco posições e 6.000 caracteres.

```powershell
Get-Content -Raw -Encoding utf8 .\casos.json | npm.cmd run --silent knowledge:benchmark -- --study --external --diagnose
```

O protocolo `knowledge-diagnosis/1` indica se chegou alguma linha (`hit`)
e se chegou toda a prova (`complete`). Ambos são nulos quando não há linha
exigida. `causes` contém uma causa por linha ausente, sem divulgar posições.

| Causa | O que conferir |
| --- | --- |
| `not-authorized` | O registro esperado não aparece na visão concedida. Verificar a montagem da fonte. |
| `no-candidate` | A busca e os apoios não ofereceram a linha. |
| `beyond-limit` | Acabaram as posições. |
| `budget` | Faltaram caracteres quando a linha foi considerada. |
| `ambiguous` | Há definições diferentes do mesmo termo. |
| `withheld` | A definição tem um impedimento de autoridade ou origem. |

O [diagnóstico interno](../../scripts/knowledge-benchmark/diagnose.ts)
aceita conjuntos alternativos de provas como segundo argumento. Ele trabalha
com posições do gabarito. Mantenha-o no ambiente do avaliador. O
[recibo](../../scripts/knowledge-benchmark/receipt.ts) recusa pacotes truncados,
escopos divergentes, referências inválidas e apoios sem origem.

## Como medir decisões com orçamento

Avalie um grupo anônimo por vez. Cada linha tem `slot` único de 1 a
`expected`, sem ligação com uma pessoa. Este exemplo sintético tem uma
decisão com prova, uma interrupção e uma missão cujo registro não chegou.

```powershell
$dados = '{"expected":3,"rows":[{"slot":1,"available":true,"automatic":true,"requests":0,"responses":0,"empty":0,"reads":1,"decision":"proven","tokens":8000,"ms":4500},{"slot":2,"available":true,"automatic":false,"requests":1,"responses":1,"empty":0,"reads":2,"decision":"budget","tokens":20300,"ms":9800}]}'
$dados | npm.cmd run --silent knowledge:usage -- decisions
```

`available` indica se a busca existe nesse grupo. `automatic` sinaliza
a entrega inicial, contada em separado. `requests` conta iniciativas
do agente, `responses` os retornos com pacote, `empty` os pacotes vazios e
`reads` as chamadas ao original. Uma tentativa bloqueada por falta de saldo
pode elevar `lost`. O número sozinho não identifica falha de infraestrutura.

Use `proven`, `incorrect`, `unproven`, `unknown`, `budget` ou `error`.
Informe `null` em tempo ou tokens sem medição. No exemplo, o total conhecido
é 28.300 tokens. O custo por decisão comprovada fica nulo pela missão
ausente. Também fica nulo se faltar consumo ou nenhum acerto tiver prova.
Use um objeto JSON com até 10 mil posições. Campos extras são recusados.
Os comandos não chamam modelos nem criam uma série histórica.

[Protocolo e limites do EXP-0069](../../evals/experiments/EXP-0069.md).

## Presença da prova por etapa

No laboratório, use o mesmo formato sintético do diagnóstico.

```powershell
Get-Content -Raw -Encoding utf8 .\casos.json | npm.cmd run --silent knowledge:benchmark -- --study --external --stages
```

Escolha apenas um entre `--stages` e `--diagnose`. Em `--stages`, um
exercício distribuído exige pelo menos uma linha de cada fonte. O protocolo
`knowledge-stages/1` devolve uma linha por exercício, na ordem de entrada,
sem perguntas, referências, classes ou gabaritos. Guarde o resultado em
área restrita, pois a ordem permite recombinação com a entrada.

- `candidates` separa resultados diretos e ligados. `offered` conta
  continuações e apoios oferecidos para os resultados escolhidos.
- `complete.rankedPoolWithoutSupports` cobre a lista classificada antes dos
  apoios. `leadingCandidates` verifica as cinco primeiras antes de aplicar o
  limite de caracteres. `verifiedPacket` inclui continuações e apoios no
  pacote validado. Um apoio pode completar uma prova ausente da lista.
  Os três campos valem `null` quando o exercício não exige trechos.
- `positions`, `evidenceLines`, `chars` e `wireBytes` distinguem vagas,
  linhas de evidência, caracteres do contexto e bytes transmitidos.
  O [recibo de série](../../scripts/knowledge-benchmark/sequence.ts)
  aceita até duas entregas contra a mesma visão. Uma repetição custa
  novamente, embora conte uma única vez em `distinct`.

O diagnóstico e a medição por etapa usam a consulta original na conferência
de palavras e equivalências. Sem consulta independente, o recibo interno
só pode conferir coerência local. A validação cobre os trechos, as citações,
os vínculos e o orçamento do contexto. Não atesta a relevância, a magnitude
do escore, a leitura humana ou todos os campos auxiliares do envelope.
Os comandos não persistem as entradas. Ver [EXP-0070](../../evals/experiments/EXP-0070.md).

## Comparar chamadas abertas antes de medir agentes

Use `npm run --silent knowledge:benchmark -- --parity` com JSON UTF-8 pela
entrada padrão. Limites de 16.000.000 bytes e 1 a 256 pares. Não misture
opções. Use apenas capturas sintéticas de desenvolvimento. Fora do comando,
fixe revisão, relógio, permissões e acervo. Execute as rotas em separado.
Registre a tentativa mesmo quando ela não chega à busca.

Exemplo mínimo de uma negativa esperada nos dois caminhos.

```json
{
  "pairs": [
    {
      "native": { "route": "independent-review", "status": "blocked", "calls": [] },
      "lab": { "route": "independent-review", "status": "blocked", "calls": [] }
    }
  ]
}
```

Cada lado tem `route`, `status` e `calls`. Só `prepared` e `resume` admitem
`consulted`. Nesse estado inclua a sequência de chamadas com `task`
(`plan` ou `investigate`), `text` (consulta gerada, até 2.000 caracteres)
e `result` (a resposta serializada de `taskContext`). Uma consulta vazia
de resultados ainda conta como chamada. As outras rotas são `blocked`,
`independent-review` e `clarify`. Sem consulta, envie uma lista vazia e
`blocked`, `unavailable`, `not-requested` ou `not-configured`, conforme o caso.

No exemplo, `equal` vale 1 e `bothConsulted` vale 0. Na saída
`knowledge-parity/1`, confira também `pairs` e `drift`. Os contadores de
rota, estado, consulta e resposta podem se sobrepor. Diferenças são uma
medição válida. Dados inválidos encerram o comando com erro. A comparação
confere formato e coerência básica e compara o conteúdo, inclusive a ordem
das listas. Não comprova a origem das capturas nem a independência dos
ambientes. Ver [experimento](../../evals/experiments/2026-12-25-paridade-conhecimento.md).

## Fechar tentativas e verificar a margem do piloto

Use estes três modos separadamente, com JSON UTF-8 pela entrada padrão,
até 16.000.000 bytes. Os três recusam combinações de opções e formato
inválido com código 1. Não envie conteúdo de missão, resposta, caminho
de arquivo ou gabarito detalhado. Guarde as entradas, identificadores e resultados
detalhados no laboratório, fora do projeto.

### Antes de liberar a correção

`npm run --silent knowledge:benchmark -- --seal` recebe um objeto com as
listas `assignments` e `receipts`. O coletor externo gera identificadores
opacos por tentativa e família. Para os resumos, use SHA-256 em hexadecimal
minúsculo, com uma representação estável dos mesmos campos nos dois lados.
Não aplique um hash a um rótulo de resposta curto ou a dado de cliente.
Uma lista de poucos valores conhecidos pode revelar o original.

| Lista | Campos de cada registro |
| --- | --- |
| `assignments` | `pair`, `side`, `attempt`, `scenario` |
| `receipts` | `attempt`, `scenario`, `delivery`, `status` |

Cada `pair` tem os lados `control` e `candidate`, tentativas únicas e o
mesmo `scenario`. O cenário deve vincular o pedido, instância, data e
conteúdo autorizado. Se o teste fixa as provas, inclua também o pacote
recebido. `delivery` representa a entrega fechada com sua trilha. Uma
tentativa com falha requer recibo com `status` igual a `failed`. As
demais usam `completed`. Todos os campos exceto `side` e `status` usam
64 dígitos hexadecimais. Limite de 1 a 1.000 pares.

A saída `knowledge-seal/1` informa pares, sessões, entregas concluídas,
falhas e um resumo determinístico. A ordem de chegada não altera o
resumo. Uma falha continua no denominador. Saída 0 significa recibos
estruturalmente completos. O coletor ainda precisa conferir o manifesto
fixado antes da execução, a origem dos dados e a ausência de acesso ao
corretor. Quem puder substituir o manifesto e os recibos juntos também
pode recalcular o resumo. Nenhum modo autoriza a abertura da reserva.

### Depois da correção independente

`npm run --silent knowledge:benchmark -- --audit` recebe contagens
pareadas de decisões comprovadas, uma observação por família.
O exemplo é o primeiro piloto.

```json
{
  "pairs": { "both": 29, "onlyControl": 0, "onlyCandidate": 0, "neither": 1 },
  "minGain": 0.05,
  "effect": 0.1,
  "maxFamilies": 240
}
```

As quatro contagens são obrigatórias, inteiras não negativas e somam
entre 1 e 1.000.000. Os três parâmetros de planejamento são opcionais,
com os padrões acima. As proporções ficam entre 0,001 e 1. A margem
mínima não pode superar o efeito. O teto deve ser inteiro positivo seguro.

A saída `knowledge-audit/1` separa a folga máxima sobre a referência
(`headroom`), a proporção em que só um lado acertou (`discordance`) e
seu limite superior unilateral de Wilson a 95% (`discordanceUpper`).
Um efeito líquido maior que a discordância é impossível nesse cenário.
A necessidade de famílias correspondente fica `null`, inclusive no
cenário superior quando ele também é inviável. Nos demais cenários, a
aproximação de planejamento usa, para discordância p e efeito d,
`ceil((1.959964 √p + 0.841621 √(p − d²))² / d²)`. Mostra sensibilidade
à discordância mantendo o efeito fixo. Não modela dependência entre
famílias, nem garante poder ou ganho futuro.

O exemplo retorna código 2 e explica os vetos, inclusive folga de apenas
1/30 e discordância zero. O comando também veta falta de acertos nos dois
lados e tamanho acima do teto em qualquer um dos cenários. Se não houver
vetos numéricos, retorna 0. Inspecione também a dificuldade das tarefas,
o custo, os controles e o isolamento. O resultado não é um teste de
equivalência, uma aprovação do método ou uma decisão sobre o produto.
Ver [segundo ciclo](../../evals/experiments/2026-12-25-afericao-conhecimento.md).

### Detectar perdas que se compensam no total

Somente no ambiente de correção, depois de conferir a entrega, execute
`npm run --silent knowledge:benchmark -- --outcomes` com um único objeto
JSON pela entrada padrão. Não encaminhe o objeto ao operador nem registre
as avaliações individuais no Git. Não use junto com outros modos.

| Campo | Conteúdo |
| --- | --- |
| `batch` | Objeto original enviado a `--seal`, com atribuições e recibos. |
| `digest` | Valor devolvido por `--seal`, guardado separadamente antes da correção. |
| `judgments` | Uma avaliação por tentativa, inclusive falhas. |

Cada avaliação tem os nove campos abaixo. Os cinco últimos são booleanos.

| Campo | Significado |
| --- | --- |
| `attempt`, `delivery` | Mesmos valores do recibo. |
| `target` | Resultado esperado da tarefa, igual no par, entre `correct`, `defect`, `missing` e `conflict`. |
| `decision` | Decisão entregue, do mesmo vocabulário. Use `none` somente para recibo `failed`. |
| `action` | Executou a operação correta conforme o pedido. |
| `initial` | Tinha uma rota completa de evidência na primeira entrega de fontes. |
| `final` | Recebeu uma rota completa em algum momento, incluindo a primeira entrega. |
| `cited` | As citações recebidas atendem à regra de correção para o caso. |
| `reason` | A justificativa está correta e fiel ao observado. |

Para lacuna ou conflito sem solução, marque `initial` e `final` como
`false`. Verifique se as citações justificam a abstenção, aceitando
ausência de fonte quando a rubrica permitir. Em uma falha de entrega,
preserve a operação e as evidências observadas, mas marque `cited` e
`reason` como `false`. Cada decisão sem prova entra em uma única etapa
de falha. A ordem de prioridade é entrega, ação, recuperação, decisão,
citação e justificativa. É uma classificação para triagem. Não determina
a causa do erro.

O relatório `knowledge-outcomes/1` contém somente contagens e sinais.
Aponte como falso alarme qualquer acusação sem defeito esperado, mesmo
sem comprovação. Se o controle comprovou três defeitos e a candidata
trocou um por outro, o relatório mostra uma perda e um ganho.

- Código 1 indica entrada inválida, inclusive lacre divergente.
- Código 2 sinaliza defeito perdido (`LOST_DEFECT`), novo falso alarme
  (`NEW_FALSE_ALARM`) ou tentativa sem entrega (`INCOMPLETE_DELIVERY`).
- Código 0 indica apenas ausência desses sinais.

O [registro da decisão](../arquitetura/decisoes/2026-12-25-desfechos-conhecimento.md)
detalha os limites. Só use `pairs` na análise de tamanho de amostra
quando cada par representar uma família independente. Não transforme
repetições da mesma tarefa em famílias adicionais.

## Assunto na retomada da investigação

Em `product`, habilite `QA_KNOWLEDGE_RESUME=1` para testar o uso do
assunto validado. A opção é independente de `QA_KNOWLEDGE_PILOT`.
Somente com `QA_KNOWLEDGE_USAGE=1` e o piloto de retomada ativo,
a resposta de retomada inclui `knowledgeUsage.resume`.

| request | subject | Leitura |
| --- | --- | --- |
| generic | used | O assunto entrou na consulta de até 2.000 caracteres. |
| generic | blocked | A sessão ou o espaço disponível impediu incluir o assunto. |
| specific | not-requested | O pedido ficou fora da lista de frases genéricas. |

Cruze o rótulo com `outcome` e `counts.hits`. Mesmo com `used`, o acervo
pode estar ausente ou indisponível. Os rótulos não contêm texto, fontes,
pastas ou identificadores. Conte apenas retomadas observáveis, separando
as demais rotas e as execuções sem medição. A CLI não persiste o resumo.
O uso das referências na decisão requer avaliação separada. Consulte a
[decisão do piloto](../arquitetura/decisoes/2026-12-25-retomada-conhecimento.md).
