# Inspecionar as dependências da AXIOM

Com Node 24 e as dependências instaladas, rode `npm run inspect:architecture`
e abra `artifacts/engineering/architecture.html`. A versão JSON fica no mesmo
diretório. O painel funciona offline. Os dois arquivos registram os bloqueios
encontrados no grafo e nas decisões, e o comando termina com erro nesse caso.

Para medir a mudança desde a base do PR, use um
checkout limpo, com o histórico da base disponível. Em PowerShell, por exemplo,

```powershell
$env:QA_BASE_SHA = git merge-base HEAD origin/develop
npm run lint:architecture
npm run inspect:architecture
```

Consulte a cobertura na CI do PR para a mesma revisão. Use o SHA completo de 40 dígitos hexadecimais. Uma base informada e inválida
interrompe a análise. Sem a variável, o painel indica a falta de comparação.
Para examinar mudanças locais, lembre que o grafo inclui arquivos ainda sem
commit. A revisão e a frequência de alteração vêm do histórico Git.

## Como investigar uma mudança

1. Comece pela prioridade de revisão. Confira os motivos e as lacunas antes
   de escolher uma refatoração. Use o filtro de camada ou procure um caminho.
2. Selecione o arquivo para consultar os indicadores. A coluna da esquerda
   mostra quem usa a implementação. A da direita indica o tipo e a linha das
   referências de execução, de tipo ou de ampliação de módulo.
3. Ordene por aumento de acoplamento. O mapa compara dependências e
   consumidores diretos em execução separadamente, pelo caminho de cada
   arquivo. A maior das duas variações define a ordem. A lista de dependências
   adicionadas e removidas revela trocas mesmo quando o saldo é zero.
4. Siga os links até os consumidores afetados e confira o efeito em um teste.
   Uma referência de tipo pode afetar a compilação. Uma entrada pública,
   como a CLI, pode ter poucos consumidores diretos.

A comparação lê objetos Git em lote, sem executar código da base. Imports
repetidos de um consumidor para o mesmo destino contam uma vez. O saldo total
inclui arquivos removidos. Renomeações aparecem como remoção e adição.

## Como interpretar as prioridades

A pontuação serve para triagem. O máximo de dez pontos reflete os critérios
abaixo. Um arquivo com poucos dados pode ficar abaixo de outro melhor medido.
O painel mostra as lacunas e atribui pontos apenas aos sinais observados.

| Sinal | Quando soma pontos | Pontos |
| --- | --- | --- |
| Tamanho | Pelo menos 350 linhas não vazias, incluindo comentários | 1 |
| Complexidade estimada | Pelo menos 10 no maior escopo do arquivo | 1 |
| Frequência | Mudou pelo menos 3 vezes e em 10% ou mais de uma amostra com pelo menos 5 commits | 1 |
| Dependências | Pelo menos 8 relações diretas somando entradas e saídas de execução | 1 |
| Aumento de acoplamento | Cresceu o número de dependências ou de consumidores | 1 |
| Cobertura de linhas | Menos de 90% das linhas mapeadas no arquivo | 1 |
| Histórico de defeitos | Pelo menos um defeito confirmado com teste de regressão | 2 |
| Importância para o fluxo | Alta ou média, respectivamente | 2 ou 1 |

Em empate, a ordem favorece esforço pequeno, depois médio e por último grande
ou desconhecido. O caminho desempata em seguida. No JSON, `points` guarda a
pontuação e `rank` é a chave de ordenação. Os limites estruturais existentes
vêm do [registro de dívida](../../quality/legacy-limits.json).

O Git fornece até 50 commits de primeiro pai que tocaram `src/`. Um clone raso
pode reduzir a amostra. A contagem recomeça quando o caminho muda. A
complexidade é uma estimativa sobre a árvore sintática. Cada função começa
em um e acrescenta uma unidade por condicional, laço, `catch`, `switch` ou
operação `&&`, `||` e `??`. O escopo do arquivo começa em zero. O ESLint
continua responsável pelo limite de complexidade.

O mapa lê `coverage/coverage-final.json` do c8 e conta uma vez cada linha de
início de instrução. Uma linha está coberta quando ao menos uma instrução
dela foi executada. Cobertura indisponível, inválida ou anterior à última
alteração do arquivo fica sem medição. A data de modificação é uma verificação
parcial. Gere a cobertura no mesmo checkout e na mesma execução de integração.

Registre avaliações humanas no [registro de evidências](../../quality/architecture-evidence.json).
Use o caminho relativo a `src/`, explique a importância e o esforço e cite
cada defeito confirmado com identificador e teste de regressão existente.
Omita `confirmed` se a avaliação estiver pendente. Use `[]` somente depois de
verificar que não há defeitos confirmados no escopo analisado. Atualize
referências renomeadas junto com o código. A validação verifica a existência
dos arquivos e a unicidade dos identificadores por arquivo. A revisão humana
confere se o teste demonstra a regressão e se a estimativa continua válida.

## Regras para novos módulos

O mapa e `npm run lint:architecture` usam a mesma
[política de camadas](../../quality/architecture-policy.json). A decisão
inicial preserva as seis responsabilidades do projeto.

| Origem | Destinos locais permitidos | Motivo |
| --- | --- | --- |
| `contracts` | contracts | Compartilhar tipos sem importar implementações |
| `core` | core e contracts | Preservar políticas, sessão e armazenamento independentes de produtos |
| `context` | context, core e contracts | Coletar evidências sem iniciar operações de QA |
| `tools` | tools, core e contracts | Isolar adaptadores dos fluxos de investigação |
| `modules` | modules, context, tools, core e contracts | Coordenar regras funcionais, dados e ferramentas |
| `cli` | Todas as seis camadas atuais | Ler argumentos, delegar a operação e exibir resultados |

Ao criar ou remover uma camada ou alterar seus destinos, atualize a política e
descreva o motivo, as alternativas e o efeito na decisão correspondente. Use
este guia ou um registro `docs/arquitetura/decisoes/NNNN-assunto.md`. Para
remoção, atualize o documento citado pela política antiga. Com `QA_BASE_SHA`,
o verificador exige ao menos uma nova linha que mencione a camada pelo nome
no documento indicado. Sem base, confere a presença da referência. A revisão
independente avalia o conteúdo. Inclua testes de importação aceita e recusada.

Para restringir detalhes a um pacote, use uma subpasta `internal/`. Por exemplo,
`modules/orders/internal/` é acessível por `modules/orders.ts` e pelo próprio
pacote `modules/orders/`. Consumidores externos devem usar a entrada pública.
O verificador bloqueia pastas `product/` ou `products/` dentro de `src/core/`,
camadas desconhecidas, dependências proibidas, ciclos de execução e referências
a arquivos locais de código ausentes. Ele resolve caminhos relativos estáticos.
Caminhos calculados em execução e regras específicas de produto sob outros
nomes precisam de revisão humana.

## Alertas para revisão

O painel sinaliza arquivos dedicados a tipos exportados fora de `core` e
`contracts` quando outra camada os importa apenas como tipos. Avalie se esses
contratos são compartilhados ou pertencem ao adaptador. Na CLI, confira
`sort`, `toSorted`, `reduce` e `reduceRight` com função definida na chamada.
Uma ordenação visual pode ser apropriada, enquanto uma regra de priorização
de tarefas pertence ao módulo. Esses alertas orientam a revisão e permitem
a integração quando todos os controles obrigatórios passam.
