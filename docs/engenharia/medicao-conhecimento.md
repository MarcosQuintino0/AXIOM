# Como medir o Knowledge Core

## Rodada aberta local

Com Node e dependências instaladas, execute na raiz do QA Intelligence.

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
