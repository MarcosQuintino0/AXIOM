# Módulo de performance

O módulo mede as APIs de um backend local e as telas de um frontend local, procura a causa da lentidão, testa uma melhoria em uma cópia e entrega um painel e um chamado para o dev. Os números saem sempre da CLI. O agente interpreta, mas não calcula nem digita resultado.

Leia também os [limites](escopo.md), o [padrão do código k6](padrao-k6.md), o [padrão do chamado](padrao-chamado.md) e os [cenários do dia a dia](cenarios.md). Um agente segue a skill [qa-performance](../../skills/qa-performance/SKILL.md), que escolhe entre API, tela ou os dois.

## Pedidos comuns

| Pedido                                         | Comportamento                                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| "Analise a performance deste sistema"          | Fluxo completo com as APIs mais representativas                         |
| "Teste a API de pedidos"                       | Fluxo completo em uma API                                               |
| "Essa tela demora"                             | Fluxo da tela                                                           |
| "Essa tela, do front e do back"                | Medida da tela, ponte, os dois lados e a comparação conjunta            |
| "Leia estes relatórios e o código"             | Somente leitura. As melhorias saem como hipóteses                       |
| "Quantos usuários este endpoint aguenta aqui?" | Repete `medir` com cargas crescentes dentro do limite, sem mudar código |
| "Ficou mais lento que a versão anterior?"      | Compara duas versões                                                    |
| "O que já tentamos aqui?"                      | Lista as hipóteses que o teste não comprovou                            |
| "Vale a pena criar este índice?"               | Vai direto ao antes e depois e mede também a escrita                    |

## Comandos

```sh
qa performance conferir --missao missao.json
qa performance mapear --missao missao.json
qa performance medir --missao missao.json --teste testes/listar.teste.ts --versao original
qa performance diagnosticar --missao missao.json --versao original --requisicoes requisicoes.json
qa performance comparar --missao missao.json --teste testes/listar.teste.ts --api "GET /itens" --original original --alterada lote --pares 5 --equivalencia requisicoes.json
qa performance comparar --rapido --missao missao.json --api "GET /itens" --original original --alterada lote --equivalencia requisicoes.json
qa performance hipoteses --missao missao.json
qa performance relatorio --missao missao.json --achados achados.json
```

| Etapa          | O que faz                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------- |
| `conferir`     | Verifica autorização, período, endereço local, banco local, pasta do k6 e cópias sem remoto Git.  |
| `mapear`       | Lista os endpoints e os sinais de suspeita no código.                                             |
| `medir`        | Executa uma rodada de um teste contra uma versão.                                                 |
| `diagnosticar` | Conta as consultas por requisição, com a primeira chamada à parte, e guarda o plano dos `SELECT`. |
| `comparar`     | Testa a estabilidade, alterna pares de rodadas, compara as respostas e dá o veredito.             |
| `hipoteses`    | Lista o que já foi tentado no produto e o teste não comprovou.                                    |
| `relatorio`    | Valida os achados e gera o resultado, o resumo, o painel e os chamados.                           |

## Tela

```sh
qa performance medir-tela --missao missao.json --roteiro tela.json --versao original --id pedidos-antes
qa performance comparar-tela --missao missao.json --roteiro tela.json --original original --alterada leve --medida dados-prontos --id pedidos-leve
qa performance ponte --missao missao.json --medida-tela pedidos-antes
qa performance comparar-conjunto --missao missao.json --roteiro tela.json --api-alterada lote --tela-alterada leve --medida dados-prontos --id pedidos-juntas
```

| Etapa               | O que faz                                                                        |
| ------------------- | -------------------------------------------------------------------------------- |
| `medir-tela`        | Mede a tela no navegador: tempos, divisão do tempo, chamadas e pistas.           |
| `comparar-tela`     | Confere que a tela se comporta igual e compara duas cópias do frontend em pares. |
| `ponte`             | Diz quais rotas da API pesam na tela medida.                                     |
| `comparar-conjunto` | Mede hoje, só a API, só a tela e as duas juntas.                                 |

A missão da tela acrescenta o bloco `frontend`. Veja o [modelo e o roteiro](../../skills/qa-performance-tela/references/roteiro.md) e o [formato dos achados](../../skills/qa-performance-tela/references/achados.md). A decisão está no [ADR 0070](../arquitetura/decisoes/0070-tela-local.md).

## O painel

`painel.html` é um arquivo só, sem scripts e sem rede. Ele tem as abas **Visão geral** (quantas APIs ficaram mais rápidas, o sistema inteiro e cada API, pelo p95 ou, na prova rápida, pelo tempo típico), **Análise** (o que foi encontrado, os testes de antes e depois, o que o dev precisa conferir e os limites) e **Prints**, quando há telas. Cada achado tem uma página de detalhe. Ao imprimir, todas as partes aparecem.

Três campos de `achados.json` alimentam o painel: `nome` (o nome que uma pessoa reconhece, em cada achado e API mantida), `conjunto` (a comparação com todas as mudanças juntas, só com duas ou mais comprovadas) e a rodada ou comparação do código original citada em cada API mantida, de onde vem o tempo mostrado. Veja o [formato](../../skills/qa-performance-api/references/achados.md).

A missão descreve o sistema, as fontes, a pasta do k6, as versões e os limites. Veja o [modelo](../../skills/qa-performance-api/references/missao.md).

## Artefatos

Tudo fica em `.qa/performance/<produto>/`, fora do Git. Na pasta k6 que você indicar ficam somente código e documentação.

| Arquivo                                      | Conteúdo                                                  |
| -------------------------------------------- | --------------------------------------------------------- |
| `mapa.json`, `mapa.md`                       | Endpoints e sinais de suspeita                            |
| `rodadas/<id>/resumo.json`, `k6.log`         | Métricas e log de uma rodada                              |
| `diagnosticos/<id>.json`                     | Consultas e planos                                        |
| `comparacoes/<id>.json`                      | Pares, estabilidade, equivalência e veredito              |
| `comparacoes/<id>.diff`                      | Diferença entre as duas versões medidas, gerada pela CLI  |
| `achados.json`                               | Texto e referências escritos pelo agente                  |
| `resultado.json`, `resumo.md`, `painel.html` | A mesma fonte de dados para IA e pessoas                  |
| `chamados/<id>.md`, `chamados/imagens/`      | Um chamado curto por melhoria comprovada e os prints dele |

## O que o relatório escreve e apaga

A cada execução, o relatório apaga só os arquivos que ele mesmo escreveu antes em `chamados/` e `diffs-do-servidor/`. Outros arquivos ficam.

O diff ignora caches (como `.angular`, `.vite` e `.turbo`) e saídas de compilação e de teste (como `target`, `build`, `.next` e `coverage`). `build`, `out`, `dist`, `coverage` e `target` só ficam fora na raiz da versão ou de um projeto (pasta com `package.json`, `pom.xml` e semelhantes). Mais fundo, ou dentro de `src/`, são código. Uma comparação medida antes disso não precisa ser refeita: o relatório tira esses arquivos do diff mostrado e não altera o diff gravado.

Na tela, uma medida que não é a principal só aparece como maior ou menor quando a comparação a confirmou. Uma correção que também muda o servidor usa o campo `servidor` do achado. Ela exige a medição de tela e API juntas comprovada, que pode ser a única prova do achado, e o chamado traz os dois diffs, como foram gravados, e a ordem de publicação.

O teste de carga citado no achado só vale completo, com a carga entregue e erros dentro do limite. Em missão só de tela não há carga: o chamado sai, e o aumento de chamadas fica em "Dev precisa avaliar". As mesmas chamadas feitas juntas não pedem novo teste de carga: o chamado diz quantas passam a sair ao mesmo tempo.

## Como o antes e depois é provado

1. O original é comparado com ele mesmo. Se a diferença passar do limite, o ambiente está instável e a medição para.
2. Cada versão é aquecida e o período de aquecimento é descartado.
3. As versões alternam em pelo menos cinco pares, invertendo a ordem. Na tela, três bastam quando o ganho é grande (30% ou quatro vezes o ruído, o que for maior, em cada par) e nenhuma outra medida dá sinal de piora.
4. Massa, carga e limites de recursos são iguais, com uma versão ligada por vez.
5. As respostas são comparadas: registros, ordem, valores e erros.
6. A CLI gera o diff entre as duas pastas medidas. O relatório confere os arquivos das rodadas e refaz o veredito antes de criar um chamado.

O ganho exibido é a diferença entre a mediana das rodadas do original e a da alterada, para o leitor poder refazer a conta. A mediana dos ganhos por par também precisa atingir o mínimo.

Mudança em `POST`, `PUT`, `PATCH` ou `DELETE` não chega a `comprovado`: a CLI não compara o efeito da escrita no banco. A exceção é a chamada que só consulta, descrita na prova rápida. O resultado sai como observação, com essa pendência.

A medida principal é o p99, o tempo dentro do qual terminam 99 de cada 100 chamadas. Cada rodada precisa de pelo menos 1.000 respostas válidas. Com menos, usa-se o p95 e o chamado informa a troca.

## Campo obrigatório na comparação

Se houver uma regra aprovada que obrigue a comparar um campo da resposta,
o responsável pode vincular o critério à missão. Exemplo sintético para
`GET /orders` e a regra com `claim.key` igual a
`response-field:GET /orders#items[].total` e `claim.value` igual a
`required`. O revisor confere a operação de backend, a versão e os
componentes da entrega. Uma observação, um texto parecido ou a indicação
manual de aprovação no mapa não substituem a regra revisada.

1. Com a missão de API já conferida, obtenha as duas identificações com
   `qa performance identidade --missao missao.json`. O comando usa a
   missão validada e a mesma identificação de arquivos da versão original
   usada pelo módulo. Não edite o original.
2. Na área de QA, prepare o arquivo abaixo com as identificações reais,
   a entrega integral do mapa e os caminhos relativos à área de QA.
   O pedido identifica o critério, a revisão e o arquivo de concessão
   do mapa. Os dois devem apontar para a mesma entrega. Use somente
   concessão autorizada para o dia atual em UTC, em missão não cega.
3. Confira antes de iniciar serviços ou medir. Na comparação rápida ou
   completa, mantenha os mesmos argumentos de operação e equivalência,
   inclua `--vinculo vinculo.json` e use `--original original`.
   A comparação confere o vínculo outra vez.

```json
{
  "schema": 1,
  "blind": false,
  "missionDigest": "<missionDigest>",
  "originalDigest": "<originalDigest>",
  "delivery": {
    "organization": "north",
    "product": "orders-lab",
    "version": "3.1",
    "environment": "lab",
    "profile": "synthetic",
    "components": { "api": "api-7" }
  },
  "map": "map.json",
  "request": "request.json",
  "api": "GET /orders"
}
```

```sh
qa performance conferir-equivalencia --missao missao.json --api "GET /orders" --equivalencia requisicoes.json --vinculo vinculo.json
```

A proteção cobre um campo de uma operação GET de caminho fixo. Neste
exemplo, retire de `ignorar` o campo, `items[]`, `items` ou a raiz
vazia. Um campo volátil vizinho pode continuar excluído. Não misture
outras rotas que terminem no mesmo caminho. Se o vínculo estiver inválido,
revise a concessão e a entrega com o responsável. Um veto sinaliza um
problema de configuração. Passar nessa etapa não demonstra presença do
campo nem equivalência das respostas. Confira os resultados reais.
Sem vínculo, permanece o comportamento anterior.

### Descobrir os campos da operação

Use o vínculo de `schema: 2` quando o responsável autorizar a conferência
de todas as regras de campo visíveis para uma ou mais operações. A
concessão permite saber quais exclusões entram em conflito. Quem pode
consultar apenas um critério continua usando o vínculo de versão 1.

No exemplo acima, preserve as duas identificações, a entrega completa,
`map` e `blind: false`. Troque `schema` para 2. Substitua `request` e
`api` por `"scopeFile": "grant.json"` e
`"operations": ["GET /orders", "GET /invoices"]`. O arquivo de escopo
deve ser o mesmo do mapa. Cada execução recebe uma das operações em
`--api`. Não há ID de critério, lista de campos ou palavras de busca no
vínculo. O mapa continua precisando de cada critério e de suas referências
revisadas. O comando não deduz uma regra pela aparência da resposta.

Se a conferência recusar uma exclusão, obtenha as posições com o comando
abaixo. Use a mesma versão do arquivo de requisições nas duas etapas.

```sh
qa performance sugerir-exclusoes --missao missao.json --api "GET /orders" --equivalencia requisicoes.json --vinculo vinculo.json
```

Por exemplo, se `ignorar` contém `["updatedAt", "items", "items[].total"]`
e o total é exigido, a sugestão é `{"schema":1,"remover":[2,3]}`. A
numeração começa em 1 na lista original. Preserve `updatedAt`. O comando
não altera o arquivo. Confira o efeito de liberar um grupo inteiro e
repita a validação. Não invente novas exclusões. Se o arquivo mudou,
refaça a consulta antes de usar as posições.

O vínculo vale para GET de caminho fixo. Use uma concessão compatível
com a variante solicitada. A busca não conhece informações fora do
escopo, fontes nunca cadastradas ou regras descritas só em texto. A
falta de aprovação para uma regra visível de campo obrigatório suspende
a conferência. Corrija a origem ou o vínculo com o responsável, sem
retirar uma regra para conseguir aprovação.

Ao comparar com vínculo de versão 2, use um identificador novo. Em
respostas iguais, a operação precisa fornecer ao menos um par de sucesso.
Cada sucesso deve ser HTTP 200 e mostrar todos os campos nas duas versões.
`null` final conta como presente. Uma coleção vazia sozinha não comprova
um campo de seus itens. Uma projeção parcial ou um HTTP 202 pode ser
legítimo e ainda assim deixar a cobertura inconclusiva. Revise a massa e
a operação. Uma diferença observada continua sendo reportada. A
conferência não compara cada chamada do teste de carga nem garante
correção da regra de negócio.

## Prova rápida

`comparar --rapido` responde à pergunta "ficou mais rápido para uma pessoa?" em poucos minutos e sem k6. As versões alternam nos mesmos cinco pares. Em cada rodada há uma chamada de aquecimento e pelo menos seis chamadas cronometradas, uma por vez, durante cinco segundos ou mais. Em uma API muito lenta bastam três chamadas, depois de 15 segundos. O que decide é o tempo típico, porque poucas chamadas não dizem nada sobre as mais lentas.

As exigências são as mesmas: respostas iguais, ganho a favor nos cinco pares, pelo menos 10% ou o dobro do ruído e relevância prática. O ruído sai das próprias rodadas do original, as ímpares contra as pares, com limite de 40%. A primeira chamada de cada rodada também precisa melhorar pelo menos metade do ganho. Sem isso, a mudança pode ser só um cache, que não ajuda quem abre a página uma vez. A contagem de consultas da primeira chamada confirma isso. Um cache que não envolve o banco depende só do tempo e, em uma API rápida com partida lenta, ainda pode passar: confira no diff.

Os dados são restaurados a cada rodada. Se isso demora e o sistema só lê, sem cache externo, `--restaurar-uma-vez` restaura só no início, e a CLI recusa a opção se algo gravar no banco durante a conferência.

O painel e o chamado dizem que o tempo com muitas pessoas ao mesmo tempo não foi medido. Para isso existe o teste de carga.

Um `POST` que só consulta pode ser comprovado nas duas formas, com `"leitura": true` no [arquivo de requisições](../../skills/qa-performance-api/references/requisicoes.md). A CLI recusa a chamada que gravou ou travou registros no banco. Ela não vê gravação fora dele nem a que acontece depois da resposta.

## Hipóteses que o teste não comprovou

Tentar uma melhoria e não comprovar é um resultado útil. Ao fim de `comparar`, de `comparar-tela`, do ensaio que não valeu a pena e de `comparar-conjunto`, a CLI guarda a hipótese (a `descricao` da versão alterada), os arquivos mudados, o diff, os números e o motivo. `qa performance hipoteses` mostra a lista, e o agente a consulta antes de tentar algo novo.

O registro fica fora de qualquer repositório, em `~/.qa-intelligence/performance/<produto>/hipoteses/`. A variável `QA_PERFORMANCE_HOME` troca a pasta. Uma avaliação cega aponta essa variável para uma pasta vazia. Quando a mesma mudança é comprovada depois, ela sai da lista. A decisão está no [ADR da prova rápida](../arquitetura/decisoes/2026-12-25-prova-rapida.md).

## Quais tempos mostrar

O relatório mostra três: o **tempo típico** (mediana, ou p50), o **p95** e o **p99**. O primeiro é o uso comum, e os outros dois são as chamadas mais lentas. p30 e p70 ficam de fora: descrevem chamadas que já foram rápidas ou medianas e não mudam a decisão.

## Prova pela tela

`qa performance tela` abre a tela que usa a API em um navegador real e guarda dois prints da mesma visita: a tela e a aba Network (F12) com o tempo da chamada. Ela visita a tela algumas vezes e usa a de tempo mediano. É a prova do que o usuário sente. O ganho continua sendo decidido pelo teste de carga, porque poucas visitas oscilam muito.

## Situações de uma comparação

| Situação     | Condição                                                                                                   | Destino                           |
| ------------ | ---------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Comprovado   | Ganho de pelo menos 10% e acima do ruído, a favor em todos os pares, respostas iguais e relevância prática | Chamado                           |
| Promissor    | Ganho repetido, mas menor ou pouco perceptível                                                             | Observação no relatório           |
| Inconclusivo | Resultado oscilou ou medição instável                                                                      | Dizer o que falta                 |
| Descartado   | Não melhorou, piorou outra API ou mudou o comportamento                                                    | Registrar para não testar de novo |

Relevância prática é pelo menos uma destas: economia de 50 ms ou mais, passar a cumprir uma meta que falhava, impedir que as consultas cresçam junto com os dados, ou cortar pela metade o tempo gasto no banco (com no mínimo 5 ms a menos por chamada). Esta última existe para índices: eles fazem o banco ler menos linhas sem mudar o número de consultas. Um banco local responde quase sem atraso de rede, então a contagem de consultas aparece ao lado do tempo.

## Como a estabilidade é julgada

Antes dos pares, a CLI mede a versão original contra ela mesma. A diferença é o ruído do ambiente, e ele aumenta a exigência: para ser `comprovado`, o ganho precisa ser de pelo menos 10% **ou o dobro do ruído, o que for maior**. Com 3% de ruído, 10% já basta. Com 18%, só um ganho a partir de 36% serve de prova. Acima de 25% de ruído, a CLI faz mais uma rodada de cada lado, para a mediana descartar um pico isolado, como uma atualização do sistema. Se continuar acima, a comparação para. Na tela, a rodada extra também acontece quando as duas medições de um mesmo lado diferem mais que esse limite; depois dela, o julgamento é o mesmo.

O mínimo era 20% e passou a 10% por decisão do proprietário, em 23/12/2026: em uma API lenta ou muito usada, 10% já faz diferença. A relevância prática continua valendo, para não abrir chamado por poucos milissegundos.

Entre 10% e 20% há mais um cuidado: o tempo típico também precisa melhorar pelo menos 10%. O p99 oscila bastante e um ganho pequeno só nele pode ser sorte; o tempo típico é bem mais estável.

A regra foi calibrada no laboratório em 22/12/2026. A proposta inicial era parar com mais de 5% de diferença. Em duas execuções, com 1.200 respostas por rodada, a mesma versão variou 9,3% e 18% no p99, enquanto a mediana quase não mudou. O p99 de 1.200 respostas depende das 12 mais lentas. Um corte fixo reprovava a máquina ao acaso, sem proteger melhor a conclusão. Rodadas mais longas reduzem o ruído e permitem provar ganhos menores.

Sem vínculo ou com vínculo de versão 1, a comparação pode ser retomada com o mesmo `--id`. Com vínculo de versão 2, use sempre outro `--id` após interrupção. Mudança em script, carga, comando ou arquivo executado exige outro `--id`.
