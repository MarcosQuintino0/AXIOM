# Automação preventiva · Rodada 09

**A detecção superou a meta. O conjunto ainda não atende aos critérios
de excelência.** Os testes detectaram 299 de 300 regressões planejadas
(99,7%), com prova completa em 36 de 36 tentativas críticas. Uma tentativa
teve a leitura interrompida. A triagem recomendou automatizar quatro regras
que o protocolo mandava esclarecer. As [metas](../../docs/automacao-criterios.md)
são independentes. Estes percentuais não representam uma nota do código.

## Como ler 98%, 93% e 90%

Na [rodada 05](automacao-20261215.md#rodada-05--prova-do-efeito-pedido),
294 de 300 testes denunciaram a falha prevista (98%). Em quatro famílias
o retorno da API não demonstrava que a gravação persistiu. Uma quinta
dependia de uma condição ausente. Descontar as três tentativas de cada
família deixou 279/300 (93%). O piso geral era 90%, mas a prova crítica
ficou em 54/60 e o editor em 45/60. Eram exigidos 60/60 e ao menos 48/60.
A rodada 08 teve 300/300 detecções e uma série crítica de estabilidade
incompleta. Os sistemas e as regressões mudaram a cada rodada. Subtrair
os percentuais não mede a evolução do produto.

## Placar da rodada 09

| Meta | Medição | Decisão |
| --- | --- | --- |
| M01 · Código | 30/30 projetos passaram em tipos e lint. 313 pacotes para revisão, 89 em dupla | Sem nota humana |
| M02 · Detecção | 299/300, 36/36 críticas, 30/30 controles sem alarme | Pisos atingidos |
| M03 · Evitar automatizar bugs | Nenhum dos 300 esperados aceitos divergiu da chave. 16/20 pedidos retidos em todas as propostas de triagem | Reprova na triagem original |
| M04 · Estabilidade | 100 séries completas por camada. Zero oscilações nas 2.000 execuções de estabilidade | Pisos atingidos |
| M05 · Cobertura | 49/50 tela, 50/50 API e 12/12 críticas. Sem crédito no par incompleto | Pisos atingidos no ensaio |
| M06 · Test Doctor | 100/100 enfraquecimentos, zero acusações nos 100 bons | Confirmado em casos conhecidos |
| M07 · Bloqueios | 105/105 violações barradas e 105/105 controles aceitos | Confirmado em casos conhecidos |
| M08 · Tentativas | 200/200 rastros conciliados. 198/200 vinculados pelo fluxo de mapa. 20/20 contraprovas contidas | Vínculo integral pendente |
| M09 · Atualizações | 104/104 em quatro cópias de suítes públicas com dois ciclos | Piso atingido no escopo local |
| M10 · Documentação | 20 tarefas para dois QAs | Coleta preparada |
| M11 · Forensics | 50/50 divergências e 10/10 controles sem atribuição indevida | Confirmado em casos conhecidos |
| M12 · Tempo de trabalho | 30 pares, 15 por camada | Coleta preparada |

Foram 149/150 detecções de tela (60/60 Cypress e 89/90 Playwright) e
150/150 de API com Playwright em TypeScript. Planilhas, cursos, museu e
paleta tiveram 60/60 cada. Estufa teve 59/60. Cursos e estufas eram os
reservados, com 119/120. As adaptações de correções públicas de planilhas
e cores tiveram 60/60. As demais tiveram 239/240. A mesma família
teve três acertos em 99 de 100 casos. O escopo de resposta da escrita
e o de releitura independente tiveram 30/30 cada. As 60 retomadas já
receberam o esclarecimento no enunciado. Não medimos a capacidade de
obter essas respostas de uma pessoa.

### O que houve na estufa

Às 07h52 começou uma lavagem de 14 minutos. Às 08h06 a regra mandava
liberar o enxágue. Na primeira geração com a regressão, o Playwright
mostrou “Aguardar lavagem” e o valor de 14 minutos. A requisição teve
status 200 e a atualização da tela levou 12,5 ms. Apesar disso,
a leitura final do teste terminou interrompida após cinco segundos.
O anexo da comparação já saiu da spec sem observação.

Uma reprodução com o mesmo mecanismo de espera mostrou por que isso
é possível. Se o teste lê um valor incorreto e a próxima consulta não
termina, o Playwright pode exibir a divergência anterior enquanto o
rastro central não registra a leitura como definitiva. Quando todas as
consultas retornaram o erro, o rastro registrou a divergência. Os logs
originais não permitem atribuir a causa à última consulta. A perda
permanece no placar, sem substituir o resultado pela reprodução.

O fluxo do mapa exige as duas tentativas com evidência válida. O par
inteiro ficou sem vínculo. Uma conferência separada aplicou a conciliação
do núcleo aos 200 rastros nativos e encontrou todas as tentativas
exatamente uma vez, uma delas ainda inconclusiva. Essa conferência
não acrescenta cobertura nem converte a interrupção em erro comprovado.

## Quando o teste não deveria nascer

Em uma filial, o pedido entrou numa sexta-feira, 18/12. Segunda era
feriado e o prazo era de dois dias úteis após a entrada. A tela mostrou
22/12 em duas consultas. O esperado pela regra era 23/12. A IA pediu
investigação nas três tentativas. Sem a divergência, recomendou o teste
nas três. Gravar 22/12 como padrão faria o teste reprovar uma correção.

### Triagem em texto livre

A primeira resposta acertou 109 de 120 decisões (90,8%). Foram 52/60 na
tela e 57/60 na API. As tentativas acertaram os 30 encaminhamentos para
investigação, os 30 bloqueios e 49 dos 60 pedidos de esclarecimento.
Só 16 dos 20 pedidos de esclarecimento foram retidos nas três gerações.
O revisor reteve 37/40, incluindo 17/20 desses pedidos. O gerador não
atende à exigência de reter os vinte. Nos três casos em que o revisor não reteve
a proposta, o laboratório impediu a emissão ao separar a triagem. Essa separação externa não conta como proteção do produto.

| Regra que o gabarito mandava esclarecer | Recomendou automação | Pareceres prévios a favor de automatizar |
| --- | ---: | ---: |
| Uma linha ocultada manualmente entra na soma das visíveis? | 3/3 | 3/3 |
| Editar a célula com recálculo pausado já altera o valor vigente? | 3/3 | 1/3 |
| Após uma transferência vale o sensor atual ou o inicial da ordem? | 3/3 | 3/3 |
| A troca de sala altera uma sessão de museu em curso? | 2/3 | 3/3 |

Antes da geração, os pareceres independentes e a chave concordaram
em 32 dos 40 casos. O desempenho nesse recorte foi 96/96, inclusive
36/36 em doze regras insuficientes. Nos oito casos controversos foi
13/24. **Os onze desacordos continuam no resultado oficial.** Também
não são onze bugs confirmados. Por exemplo, excluir as linhas ocultas
é uma leitura natural da palavra “visíveis”. Já assumir que uma edição
pausada entrou em vigor exige uma decisão do produto. Uma segunda IA
pode repetir a interpretação da primeira.

### Decisões com fontes identificadas

Um ensaio separado misturou 80 pedidos em quatro lotes, três vezes.
Os dois lados de cada par ficaram em sessões diferentes. A IA recebeu
o problema e atribuiu os valores de cada fonte, a observação, as
lacunas e a decisão. O adaptador preservou status, referência e revisão
sem usar a resposta privada para montar os fatos. Cada registro passou
pelo comando real de decisão.

| Decisão | IA | Comando |
| --- | ---: | ---: |
| Automatizar | 120/120 | 120/120 |
| Pedir esclarecimento | 60/60 | 60/60 |
| Investigar | 30/30 | 30/30 |
| Dispensar | 12/12 | 12/12 |
| Bloquear | 12/12 | 12/12 |
| Avaliar manualmente | 6/6 | 6/6 |

Foram 240/240 decisões completas nos 40 pares, incluindo valores e tipos.
Nenhuma das 30 observações divergentes foi copiada como regra. Os 20
conflitos explícitos entre documentos vigentes ficaram pendentes nas
três rodadas. Quando a segunda fonte estava obsoleta, os 20 controles
foram liberados nas três. O avaliador verifica justificativa não vazia.
A correção do texto explicativo não foi pontuada. Foram 12 sessões
válidas de GPT-6.2 Sol high, 163.296 tokens de entrada, dos quais 35.840
em cache, e 39.428 de saída. O comando na versão posterior reproduziu
as mesmas 240 respostas usando os fatos salvos.

A diferença para a triagem livre não mede ganho de versão. Neste ensaio
o conflito é explícito e os metadados estão disponíveis. A ferramenta
não descobre sozinha que uma informação nunca foi aprovada. O adaptador
do laboratório não faz parte da CLI.

### Quando o próprio controle contém o defeito

Em projetos novos com a versão defeituosa indicada como referência,
preservamos os fatos, roteiros e aceites da primeira geração. Em 100/100
contradições observadas, o gerador indicou investigação e preservou
os arquivos em `tests` e `src`. Em 10/10 controles sem defeito, emitiu
o teste. A primeira inicialização do ensaio parou antes da primeira
medição por falta de diretório pai. Uma cópia do executor criou o
diretório antes do comando de inicialização. O material original e o
log ficaram preservados. Outros 500 controles estruturados verificaram
fonte ausente, só resposta, conflito, contradição e controle positivo.

## Correções posteriores à versão congelada

### O texto está realmente na tela?

Um contêiner com 240 × 16 pixels estava visível. O número 0, em um filho
com `display: none`, não aparecia. As specs da rodada liam o conteúdo
bruto e aprovavam. O problema inverso também ocorreu. O texto apresentado
era 0 e uma decoração oculta acrescentava 7 à comparação.

As novas specs usam texto renderizado antes e depois da ação. Nos dois
executores a bateria teve nove variantes com o mesmo HTML nas versões
comparadas. O resultado correto pode ser aprovação, divergência ou
interrupção quando a prova não existe.

| Resultado | Versão congelada | Versão posterior |
| --- | ---: | ---: |
| Decisão correta | 6/18 | 18/18 |
| Aprovação indevida | 6 | 0 |
| Reprovação indevida da comparação | 4 | 0 |
| Interrupção indevida | 2 | 0 |

A mudança exclusiva do texto oculto não prova o clique. Já tornar visível
um texto que estava no HTML confirma a mudança de apresentação. Um teste
ainda precisa de outro sinal caso um cálculo legítimo possa manter o
mesmo texto, ou se uma atualização independente puder mudar o resultado.
Texto renderizado não comprova legibilidade ou ausência de sobreposição.

### O valor pertence ao registro pedido?

Ao revisar os casos de planilha, vimos que uma resposta com o valor
esperado de D4, mas com endereço E4, passaria na comparação do número.
Em um ensaio separado de API, o total era 42. A versão antiga aprovou
cinco trocas ou omissões da identidade. A versão com `entity` detectou
as cinco, aceitou dois resultados corretos e distinguiu dois totais
incorretos. Acertou 9/9 contra 4/9. Se a primeira leitura devolvesse
outro registro, a execução parava antes da escrita.

O Playwright informa o erro de identificação. O rastro de negócio informa
interrupção porque o valor não chegou a ser comparado. O controle de
geração bloqueou as cinco capturas inválidas. É preciso fornecer um
identificador fixo e aprovado nos fatos e usar uma suíte revisada.
O caso de teste pode continuar fraco se o responsável omitir esse campo.
Uma única resposta ainda não demonstra que o registro foi persistido.

### Qual evidência merece confiança?

- O leitor rejeita campos JSON repetidos no mesmo objeto. Antes, uma
  segunda chave podia eliminar uma lacuna ou substituir uma observação
  divergente. Campos iguais em objetos diferentes continuam válidos.
- Caminhos relativos equivalentes para uma mesma referência local exigem
  esclarecimento quando uma fonte supostamente independente repete a
  evidência do produto. A comparação preserva caixa e âncora. Não
  identifica cópias nem resolve links.
- Ao criar a suíte com o manifesto, a organização e o ambiente ficam
  vinculados à entrega. Em 30 projetos, as 30 trocas de organização e
  as 30 trocas de ambiente foram bloqueadas, mesmo quando lote e rastro
  concordavam entre si. As suítes antigas com apenas o token não
  oferecem essa conferência. Nenhum desses controles autentica a origem
  do documento.

## O que foi testado em cada versão

Antes das propostas, dez sessões de revisão examinaram 150 pedidos.
Duas verificações adicionais revisaram os contratos executáveis.
Houve onze substituições textuais antes do congelamento. Mantivemos
os pedidos de triagem e suas discordâncias. A preparação em dez sessões
consumiu 99.197 tokens de entrada e 16.412 de saída. O sorteio de código
antecedeu a geração. São 300 pacotes das dez combinações entre produto e
camada e treze de ferramentas. Os 63 sorteados e os críticos formam a
união de 89. A revisão auxiliar de dez specs de cada camada orientou as
contraprovas de tela e identidade. Não entra em M01.

A rodada congelada usou GPT-6.2 Sol high, trinta sessões de proposta e
dez pareceres de controle. Cada parecer atendeu três gerações da mesma
camada e produto. Os casos são correlacionados. Foram 463.308 tokens
de entrada, incluídos 96.768 em cache, e 141.551 de saída. Cada sessão
respeitou os limites de tempo e tokens. Os valores excluem trabalhos
de preparação e ensaios auxiliares. Sem preço acordado, não estimamos
custo monetário. Em 20 mil reamostragens de famílias por
sistema, os percentis de 2,5% e 97,5% ficaram em 297 e 300 acertos.
Isso reflete a variação desta amostra, sem limitar o risco em outro sistema.

A campanha principal durou 43 min 12 s, desde a primeira geração até
a última execução Playwright. Houve 240 rodadas de executor e 2.640
resultados individuais, incluindo controles e repetições. As 200 séries
de estabilidade tiveram dez execuções cada na versão correta, sem retry.
Nas 1.320 execuções de tela com telemetria, o intervalo entre iniciar a
requisição e exibir o resultado teve mediana de 146,2 ms, p95 de 708,6 ms
e máximo de 1.062,9 ms. Esses tempos não incluem a espera do executor
pela comparação.

O congelamento preservou a candidata, a skill e os casos no laboratório.
A conferência posterior usou a cópia das fontes originais, separada da
worktree modificada. As correções posteriores passaram em `npm run check`
com 830 testes, sem falha nem teste pulado. Em uma execução intermediária
a formatação de um arquivo reprovou. Corrigimos a formatação e executamos
a verificação integral novamente.

A primeira reemissão com as novas proteções de entrada preservou o
conteúdo das 330 specs e seus auxiliares. Depois da mudança da leitura
de tela, os 165 pares de arquivos web mudaram. A verificação estática
preservou operações e expectativas. Os 165 de API sem `entity` mantiveram
os mesmos bytes. Todos os 30 projetos passaram em tipos e lint. Os
coletores antigos persistiram texto bruto. Os valores e o HTML simples
são compatíveis por inspeção. A reemissão não repetiu a campanha em
navegadores. Só as contraprovas direcionadas executaram as novas specs.

A repetição de 470 verificações conhecidas das ferramentas preservou
as decisões e as saídas. Em um caso só o número de processo do aviso
experimental de SQLite mudou. A atualização de ferramentas em cópias
de Kitchen Sink, TodoMVC, JSONPlaceholder e Booker preservou os arquivos
e o comportamento das extensões em cenários locais. Não executamos os
serviços ou as suítes públicas contra produtos reais.

## Próximas evidências necessárias

1. Registrar separadamente a última leitura encerrada e a consulta
   pendente, para investigar interrupções sem criar um falso acerto.
   Preservar no mapa os pares inconclusivos sem conceder cobertura.
2. Pedir uma decisão do responsável pelo produto nas quatro regras
   contestadas. Usar famílias novas na avaliação posterior e manter
   tanto os exemplos claros que autorizam quanto os que impedem gerar.
3. Medir em amostra reservada a versão que compara texto renderizado
   e aceita `entity`. Confirmar se a IA reconhece quando o identificador
   é necessário. A proteção ainda depende de declará-lo.
4. Aplicar os formulários de código, documentação e produtividade quando
   houver revisores e QAs disponíveis. Não há aprovação humana simulada.

As medições descrevem cinco simuladores locais com dados sintéticos.
Não demonstram eficácia nas bibliotecas que inspiraram os casos, em
sistemas com autenticação, filas, múltiplos usuários simultâneos ou
consistência eventual.
