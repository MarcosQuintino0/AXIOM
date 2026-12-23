# Diagnóstico de automação

Test Doctor avalia se a mesma spec detecta um efeito funcional conhecido em uma
versão de contraste. Forensics localiza a primeira divergência entre os pontos
observados de um incidente. Os dois comandos leem um manifesto JSON no
workspace de QA e retornam JSON no terminal, com o caminho e o SHA-256 do
texto UTF-8 lido.

~~~sh
qa automation doctor evidencias/doctor.json
qa automation forensics evidencias/forensics.json
~~~

## Preparar a evidência

Use dados sintéticos do laboratório autorizado. Antes de executar, registre a
revisão da regra aprovada, os valores esperados e a lista de tentativas. Para
cada execução, exporte as observações obtidas pelo executor e as comparações
realmente concluídas. Preserve a relação entre a ação e o registro observado.
Guarde o artefato original para revisão.

### Lote de tentativas

| Campo | Conteúdo |
| --- | --- |
| `scope` | `organization`, `product`, `environment`, `project`, `profile` e `testRevision` |
| `delivery` | Identificador da composição de versões efetivamente executada |
| `expected` | Lista planejada de identidades `{run, caseId, repeat, retry}`. `repeat` e `retry` são índices inteiros a partir de zero |
| `traces` | Uma entrada `{scope, delivery, attempt, events, terminal}` por tentativa observada, com `attempt` no formato da identidade planejada |

Declare todas as tentativas previstas e concilie as identidades com o plano
do executor. Quando entradas têm identidade e conteúdo iguais, a primeira
passa pela validação normal. As cópias ficam marcadas como `duplicate` e
impedem um lote limpo sem conferir crédito adicional. Se o conteúdo divergir, ficam como `conflict`.
Tentativas de outro produto ou organização ficam `foreign`. Uma revisão,
entrega ou contexto diferente fica `historical`. Ausências, identificadores
extras, conflitos e transcrições incoerentes deixam a reconciliação
`incomplete`. Uma entrega anterior do mesmo escopo e da mesma tentativa
fica à parte, sem invalidar o registro atual válido. O relatório conserva o índice, a identidade, o contexto e o
resultado terminal de cada entrada.

A reconciliação `complete` indica que as entradas correspondem ao conjunto
planejado. Consulte `unstableCases` para localizar casos com sucesso e falha
no mesmo contexto e `pendingTraceIndexes` para localizar interrupções,
tentativas ignoradas e entradas que exigem revisão. Esses campos também podem
estar presentes em lotes incompletos.

O Forensics separa `attempts`, com rastros válidos, de `unresolved`, com uma
decisão inconclusiva por tentativa planejada sem prova única. Um conflito
preserva as duas entradas no inventário e deixa o primeiro ponto sem prova.

No Doctor, `wrong-target` inclui o campo ou a etapa errada. Se as duas
versões comparam outro alvo e apenas o contraste falha nesse ponto,
`failed-outside-effect` identifica a falha incidental. A conclusão exige
que a versão correta também tenha omitido a comparação central. Se ela
fez a comparação e a execução ruim parou antes, a eficácia é inconclusiva.

### Observações e comparação terminal

- Um alvo tem `stage` (`request`, `api`, `persistence` ou `ui`), `target` e
  `field`. Escolha um alvo que identifique a mesma ação e localização lógica
  nas duas versões. Em chamadas concorrentes, inclua a identidade da ação ou
  da entidade em `target`.
- Um evento `{kind:"observation", sequence:1, subject, value}` registra
  uma captura. Use `null` somente quando o valor estiver presente e for
  explicitamente nulo. Registre {"kind":"missing"} quando uma captura
  comprovar que o campo não existe. A falta da própria captura deixa o
  checkpoint sem observação.
- Um evento `{kind:"comparison", sequence:2, actual:1, expected}` registra
  uma comparação dura de igualdade. `actual` aponta para a observação 1.
  `expected` é `{kind:"literal", value:0}` para um valor fixo ou
  `{kind:"observed", sequence:1}` para uma observação anterior. Os valores
  são números, textos, booleanos ou nulos. Cada campo usa sua unidade original,
  como centavos para uma taxa de entrega.
- `sequence` usa inteiros positivos em ordem crescente. As referências
  apontam para observações anteriores da mesma tentativa. A CLI recalcula
  a igualdade dos operandos e confere a consistência com o resultado terminal.
- `terminal` é `{kind:"passed"}`, `{kind:"failed", sequence:2}`,
  `{kind:"interrupted", code:"HTTP_503"}` ou
  `{kind:"skipped", code:"RUNNER_SKIP"}`. Uma falha de comparação encerra a
  tentativa no evento identificado. Uma tentativa ignorada não tem eventos.

## Localizar uma interrupção no Playwright

Se a spec web parar antes de comparar, procure a tentativa em
`reconciliation.attempts` no Forensics ou nas tentativas de `baseline`
e `contrast` do Doctor. Se o prazo global terminar antes do anexo, o
reporter pode não receber a amostra. Mantenha a tentativa no plano e
confira `unmatchedExpected` e o relatório nativo. Sem rastro, a etapa
permanece desconhecida. Quando houver `terminal.kind` igual a
`interrupted`, use `terminal.code` para escolher a primeira verificação.

| Código | Última etapa conhecida | O que conferir na mesma tentativa |
| --- | --- | --- |
| `web-preparation-failed` | Preparar a página e executar as ações | Qual visita, preenchimento ou clique falhou? |
| `web-result-not-visible` | Aguardar a visibilidade do resultado | O seletor identificou um único elemento? A resposta chegou? Quando o elemento ficou visível? |
| `web-read-interrupted` | Ler e comparar o resultado | O elemento continuou visível e identificável durante a leitura? Houve uma comparação central confirmada? |

Esses códigos localizam a interrupção. A causa exige evidência adicional.
Por exemplo, uma resposta HTTP 200 e um campo vazio no momento da espera
podem coexistir. Para distinguir atraso de resposta de atraso de exibição,
correlacione a conclusão da requisição com a atualização da tela. Registre
os tempos e a identidade da ação. Evite copiar dados de negócio e mensagens
brutas de erro para o rastro.

Se o campo mostrar um texto provisório e desaparecer na leitura
seguinte, a última mensagem de erro do Playwright ainda pode citar esse
texto. A captura atual descarta o valor anterior no início de cada
leitura. Se essa leitura ficar pendente até o prazo, a evidência fica
inconclusiva. Para suítes antigas confira o adaptador local
`src/support/comparison-playwright.ts`. Se ele reaproveitar a última
leitura concluída apesar de uma nova consulta pendente, reveja a prova
com o suporte atual em uma cópia de QA separada antes de dar crédito.

Uma interrupção não conta como detecção da regressão. Preserve a primeira
tentativa mesmo quando uma nova execução alcançar o campo. A identificação
da etapa depende da spec gerada e do reporter correspondente. Suítes antigas
podem retornar `comparison-not-reached`. Nesse caso consulte o relatório
nativo. Se o encerramento impedir a confirmação, mantenha o resultado
inconclusivo.

## Test Doctor

O manifesto contém `schema: 1`, `reference: {source, revision}`,
`effect: {subject, expected}`, `baseline` e `contrast`. Os dois últimos
campos são lotes. Use duas entregas diferentes, com o mesmo escopo de teste.
O pareamento usa `caseId`, `repeat` e `retry` entre entregas.

Exemplo para o caso de frete gratuito. A regra aprovada declara o campo
`shippingCents` da cotação como zero. Na referência, a observação é zero,
a comparação com o literal zero passa e a tentativa termina com sucesso.
No contraste, a observação é 1500 e a mesma comparação falha e encerra
a tentativa. A saída `demonstrated` inclui os operandos e os índices de ambas
as tentativas. Se a spec verificar apenas `httpStatus: 200` e a captura
independente mostrar 1500 no contraste, a saída é `weakened`, com o motivo
`transport-only`. Texto comparado em outro alvo e esperado copiado de uma
observação também têm motivos específicos.

Sem prova do efeito alterado, com erro técnico ou com tentativas sem par, a
saída é `inconclusive`. Leia os motivos de cada par. Use uma decisão de
enfraquecimento para encaminhar a spec à revisão.

### Distinguir consulta posterior de resposta de escrita

Para um teste com [releitura do recurso](automacao-projeto.md#comprovar-gravação-por-releitura),
execute `qa automation contrast plano.json` com os fatos originais e os
dois grupos de rastros. O diagnóstico simples de um alvo em `doctor`
não recebe os fatos com o valor inicial. Ele só avalia o efeito declarado.
O contraste com `readback` exige também a primeira leitura correta, na
mesma tentativa, antes da comparação do estado posterior. A ausência
dessa sequência deixa o resultado inconclusivo. Não vincule ao mapa
uma alteração durável com base apenas em um corpo de resposta.

Exemplo de observações para o campo `avisos` de uma mesma conta.

| Sequência | Estágio | Recurso | Valor na referência | Valor no contraste |
| --- | --- | --- | --- | --- |
| 1 | `api` | `/preferencias/pessoa-7` | `false` | `false` |
| 2 | `persistence` | `/preferencias/pessoa-7` | `true` | `false` |
| 3 | Comparação com `true` | Observação 2 | Passou | Falhou |

## QA Forensics

O manifesto contém `schema: 1`, `reference: {source, revision}`,
`checkpoints: [{subject, expected}]` e `batch`. Ordene os checkpoints conforme
a sequência da ação observada. Use valores independentes adequados a cada
etapa, por exemplo, requisição de 20000 centavos, frete de zero centavos na
resposta, frete de zero persistido e texto `Grátis` na interface.

A saída registra a divergência, o esperado, o observado e os checkpoints
anteriores conferidos por tentativa. Com requisição correta e resposta
de 1500 centavos, registra `divergence` na API. Se a requisição ficou sem
captura, registra `inconclusive` naquele checkpoint. Se todos os checkpoints
conferirem, retorna `no-observed-divergence` para o recorte inspecionado.
Capturas consecutivas que confirmam o mesmo esperado podem preceder um
ponto divergente. Se os valores discordam ou a sequência se sobrepõe ao
próximo ponto, a localização continua inconclusiva. Uma interrupção antes
da comparação é diferente de uma asserção no alvo certo com outro literal.
O diagnóstico localiza a divergência registrada. Uma hipótese sobre sua
causa exige evidência adicional.

## Quando o tipo do campo muda

Um teste de API espera o número `4` em `total`. O servidor agora devolve
`{"total":[4]}`. O Playwright compara a lista original com o número. Com
a falha da asserção central confirmada, a última observação registra
`{"kind":"array"}`. Um objeto no lugar do número usa `{"kind":"object"}`.
Mesmo que o objeto recebido tenha uma chave chamada `kind`, o coletor
registra somente seu tipo. Campo ausente e `null` continuam distintos.

Esses marcadores servem para comprovar divergência de tipo na resposta
da API ou na leitura do estado persistido. Só valem na comparação final
que falhou contra um literal escalar. Não podem aprovar uma comparação,
estabelecer a igualdade entre duas estruturas ou servir como regra.
Sem confirmação do executor, mantenha a tentativa inconclusiva.

O rastro resumido omite o conteúdo do objeto ou da lista. A mensagem de
falha do próprio Playwright pode mostrar o valor recebido. Use apenas
dados sintéticos autorizados. Em projetos anteriores, confira o suporte
de captura gerado antes de interpretar uma interrupção. A atualização de
`tools/` preserva os arquivos de suporte do projeto e não migra o coletor.

Para adotar a captura em uma suíte de API existente, crie um projeto de
referência em uma área de QA separada com o [mesmo perfil](automacao-projeto.md).
Compare em conjunto `src/support/comparison-model.ts`,
`src/support/comparison-playwright.ts` e `src/support/comparison-writer.ts`.
No projeto de referência, os mesmos arquivos ficam em `src/suporte/`.
Revise as diferenças antes de incorporar qualquer mudança, preserve ajustes
locais e execute o lint, a verificação de tipos e um par de testes com a
mesma spec. No controle, use o número previsto. Na outra execução, devolva
uma lista no mesmo campo. Confira a falha nativa e o rastro antes de
aceitar a atualização.

## Alcance desta versão

O contrato cobre lotes normalizados, comparações de igualdade com escalares
e os marcadores de ausência e tipo descritos acima. A conversão de relatórios Playwright, Cypress, JUnit e traces de
rede em eventos requer um exportador compatível e conferência dos artefatos
originais. O SHA-256 vincula a análise ao texto lido. A origem da captura,
a independência da referência e a correspondência entre o manifesto e o
executor continuam sujeitas a revisão. Os [ensaios de M06, M08 e M11](../evals/results/automacao-20261215.md)
cobrem cenários sintéticos com as limitações de cada rodada.

## Quando só a entrega com defeito passa

Se o controle falha na comparação esperada e a entrega com defeito passa, o diagnóstico `reversed-control` impede o crédito. Preserve o teste e as duas execuções. Um exemplo é ler capacidade total como saldo disponível. Peça a outra pessoa que reconstrua o estado inicial, confira o cálculo e confirme qual implantação é o controle. O resultado invertido, sozinho, não determina qual das fontes está errada.

Não troque os lados do plano. No [gate com revisão](automacao.md), fixe o `controlToken` antes de executar. A aprovação exige `pinned-control` e `passed: true`. Uma nova interpretação exige uma nova revisão e novas tentativas, mantendo o histórico anterior.


Quando o rastro só compara outro campo, o Doctor mantém o resultado inconclusivo e mostra em `targets` o alvo esperado e os alvos comparados em cada lado afetado. Uma prova de que o teste deixou escapar um defeito exige também observar o efeito real no alvo correto.
