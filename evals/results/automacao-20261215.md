# Automação preventiva · ensaios de desenvolvimento

## Depois da rodada 08 · Valor já visível antes do clique

**O teste anterior aprovou indevidamente um botão sem efeito.** A tarifa
de biblioteca em BIB-07 deveria ser zero. Na rodada 08 o campo começava
vazio. Em uma cópia com o resultado já em zero e o clique sem efeito, a
mesma spec congelada passou. Com 210 já exibido e sem atualização, ela
indicou falha de comparação. Nos dois casos faltava prova de recálculo.
O problema foi levantado na revisão da amostra e reproduzido no navegador.

Na versão seguinte, a prévia de um roteiro que termina em clique inclui
o alvo da observação anterior. O controle fixado exige essa observação
antes da final, no mesmo rastro. A spec gerada também aguarda um texto
diferente. A consulta sem clique continua aceitando o texto existente.

| Teste adicional com tarifa esperada 0 | Playwright | Cypress |
| --- | --- | --- |
| Vazio → 0 ou campo novo com 0 | 2 aprovações | 2 aprovações |
| 0 → 0 ou 210 → 210 com botão sem efeito | 2 interrupções | 2 interrupções |
| Recálculo legítimo que continua em 0 | Interrupção | Interrupção |
| Consulta sem clique | Aprovação | Aprovação |
| Vazio → 210 | Divergência | Divergência |

Nas 14 execuções houve 12 cliques, oito comparações e seis interrupções.
Os relatórios dos executores mostram falha quando a espera se esgota.
O rastro do QA Intelligence identifica essas seis tentativas como
interrompidas, sem evidência de divergência da tarifa. Os dois projetos
passaram em lint e tipos. O ensaio usou uma tentativa por variante e
executor. Uma atualização concorrente pode alterar o texto sem relação
com o clique. Se o texto puder permanecer igual ou mudar sozinho, a prova
exige outro sinal, ligado à operação.

Essa matriz usa um caso conhecido. Não substitui a campanha de avaliação,
nem concede os 300 acertos abaixo à versão modificada. Os dados originais
e as specs da rodada 08 foram preservados. O laboratório externo guarda a
reprodução em `prova-estado-inicial-08` e a matriz em `preestado-09`.

Em uma reprodução separada dos controles da primeira geração, as 55
telas e as 55 APIs dos cinco sistemas conservaram os valores finais
e a identidade de cenário. O validador aceitou os 110 controles novos
e as 55 capturas antigas de API. Recusou as 55 capturas antigas de tela
sem leitura anterior. Nos 55 casos o alvo ainda não tinha texto visível
antes do clique. A coleta de prévia em `harness-09` usou 10 s por espera
final em vez de 4 s. Essa etapa não executa as specs nem mede M04.

O módulo externo `contrato-publico-09` preservou o contrato de interface
dos 110 pedidos ao gerar documentos, incluindo os 20 com GET inicial.
A auditoria rejeitou documentos com contrato removido ou alterado. O
módulo destina-se à próxima geração do laboratório. Os pacotes originais
de revisão mantêm as omissões encontradas.

## Rodada 08 · Detectou as 300 regressões planejadas

**Detecção aprovada no laboratório. Excelência ainda não demonstrada.**
A mesma spec passou no controle e falhou pela comparação correta em
300 de 300 oportunidades, incluindo as 39 críticas. Há 100 famílias
diferentes, com três propostas por família. A estabilidade reprova por
uma interrupção em uma repetição. A IA também recomendou automatizar
um caso com premissa discutível nas três propostas de triagem. A nota
humana do código continua pendente.

| Indicador | Resultado observado | Decisão |
| --- | --- | --- |
| M01 · Código | 300/300 pacotes de specs e 13 do núcleo disponíveis. Lint, tipos e padrões passaram em 30/30 projetos, sem avisos | Faltam revisão humana e decisão sobre incidente crítico |
| M02 · Detecção | 150/150 em tela, 150/150 em API, 39/39 críticas e 30/30 pares de controle sem alarme falso | Atingiu os pisos |
| M03 · Bug aceito como regra | Zero valores divergentes da chave nos 330 testes emitidos. Em separado, uma das 20 situações com regra insuficiente recebeu proposta de automação nas três gerações | Reprova o requisito de manter as 20 pendentes |
| M04 · Estabilidade | 99/100 séries de tela e 100/100 de API completas. Sem oscilação entre as completas | Reprova pela série crítica incompleta |
| M05 · Mapa | Na primeira geração, 50/50 vínculos de tela, 50/50 de API e 13/13 críticos | Verificação técnica atingida |
| M06 · Test Doctor | 100/100 enfraquecimentos reconhecidos e nenhuma acusação em 100 testes bons | Regressão em casos conhecidos |
| M07 · Bloqueios | 105/105 violações contidas e 105/105 controles aceitos, em 15 grupos | Regressão em casos conhecidos |
| M08 · Tentativas | 200/200 vinculadas, 20/20 contraprovas contidas | Atingiu os pisos |
| M09 · Atualizações | 94/104 durante uma reconstrução do projeto. 104/104 com arquivos estáveis em quatro cópias de suítes públicas, duas de tela e duas de API | Atingiu o piso na execução isolada |
| M10 · Documentação | Coleta humana preparada | Pendente |
| M11 · Forensics | 50/50 divergências e 10/10 controles inconclusivos sem alegação de causa | Regressão em casos conhecidos |
| M12 · Tempo de trabalho | Formulários preparados | Pendente |

### O que funcionou e o que ainda falta

- **Detecção.** Todos os cinco simuladores tiveram 60/60 oportunidades
  detectadas. Em tela foram 60/60 com Cypress e 90/90 com Playwright.
  A API usou TypeScript e Playwright. Os domínios reservados de rádio e
  biblioteca somaram 120/120. Houve 60/60 em adaptações de correções
  históricas e 240/240 nas demais regressões. A prova de estado por
  releitura e a prova apenas da resposta de escrita tiveram 30/30 cada.
  Os 60 casos de retomada já tinham o esclarecimento no pedido.
- **Inatividade de um orçamento.** A validade era de sete dias. O pedido
  foi criado dez dias antes, com mensagem há três dias. A regra não
  definia se uma mensagem reiniciava o prazo. O proponente e o revisor
  adotaram esse marco e consideraram o orçamento vigente. A revisão
  preliminar já tinha feito a mesma suposição. Preservamos o enunciado
  e a chave que pede esclarecimento. É uma recomendação sem respaldo
  suficiente pelo critério do ensaio, sem evidência de bug real aceito.
- **Triagem.** 117/120 decisões coincidiram com a chave. Foram 57/60
  esclarecimentos, 30/30 investigações e 30/30 bloqueios. Houve 60/60
  em tela e 57/60 na API. O revisor comum reteve 39/40. O laboratório
  separou os 40 pedidos antes de emitir testes. Não atribuir essa
  separação à ferramenta. As três divergências são da mesma família.
- **Estabilidade.** Em ENV-06, a sexta repetição adicional da segunda
  geração no Cypress terminou antes da comparação de visibilidade. O
  servidor levou 1.048 ms até finalizar a resposta. No relógio do
  navegador, foram 1.232 ms até os cabeçalhos e mais 5.982 ms até a
  exibição. Desse intervalo, 5.981,7 ms se passaram até a retomada
  após a leitura do JSON e 0,3 ms até verificar as dimensões dos
  elementos. Não foi possível separar espera pelo corpo, processamento
  e agendamento. Nas outras 23 medições do mesmo caso, incluindo
  contrastes, o total não ultrapassou 30,4 ms. A espera do teste era
  de 4 segundos. Nas 1.320 observações de tela,
  a mediana foi 14 ms e o percentil 95 foi 19,8 ms. Não isolamos a causa
  do atraso. A série não foi refeita para apagar a perda.

### Por que os resultados mudaram

Houve 25 perdas de geração na rodada 07 e nenhuma na 08. Nesta rodada
o laboratório conferiu o transporte do formulário e uma entrada especial
por tela antes de qualquer proposta. As 110 verificações passaram. A
geração protege o sufixo de ID, aceita literais entre colchetes no meio
do título e explica por que uma releitura nula é inválida. Os dois
navegadores foram executados em sequência, com variação de trabalhadores
nas repetições. Mudaram também os produtos, os dados e a preparação das
regras. Não é possível atribuir os 25 acertos adicionais a uma única
mudança ou estimar um ganho geral em qualquer projeto.

A preparação de dez lotes teve três divergências em 150 pedidos.
Conferimos em separado a suficiência das regras por camada. Antes de
gerar, definimos a largura de duas saídas, o perfil ativo do interpretador
de Markdown e o efeito do PUT de localização. Os quatro esclarecimentos
podem facilitar a avaliação em relação a demandas cotidianas. A revisão
de alcance não recomendou outros descontos na detecção. Os pedidos
de triagem ficaram intactos.

A faixa central de 95% em 20 mil reamostragens por família dentro dos
cinco sistemas foi de 300 a 300. Isso é consequência de todas as famílias
observadas terem acertado nas três propostas, sem indicar risco futuro
nulo. O revisor do lote é compartilhado e a avaliação usa simuladores
com interfaces delimitadas. Não se mediu o desempenho em outros
executores, em sistemas distribuídos ou em serviços de produção.

### Código, evidências e limites

Dois revisores de IA examinaram uma amostra de dez testes de tela e dez
de API. As comparações mediam os campos pedidos. As cinco releituras
usaram contexto independente, mas a documentação dos projetos não
explicava como restaurar a massa entre execuções. Os simuladores criam
uma instância nova por execução. Em UNI-11, o título usa vírgula embora
a comparação use corretamente ponto na string. A rotina do laboratório
também deixou de copiar o contrato do GET citado em BIB-11. A amostra
não fornece uma nota humana. A orientação de repetição no guia do
projeto foi ampliada após a campanha, sem mudar os pacotes avaliados.

O primeiro revisor humano terá 313 pacotes e o segundo 96, incluindo
o caso crítico interrompido. O registro desse incidente ficou em
apuração. As 470 comparações de regressão do Doctor, Forensics e
bloqueios conservaram as decisões. Apenas o PID de um aviso do SQLite
mudou. Na primeira execução de M09, a reconstrução removeu temporariamente
um arquivo do guia. Na segunda execução, com a implementação estável,
as quatro cópias locais passaram em 26 verificações cada. Não executamos
suítes de terceiros contra serviços externos.

### Custo da avaliação e escolha da instrução

A auditoria conferiu 264 arquivos da candidata e as 40 sessões de
GPT-6.2 Sol high. Nas 240 execuções de suítes houve 2.640 resultados,
com 2.639 correspondentes ao veredito previsto e uma interrupção. A
geração consumiu 356.523 tokens de entrada (58.240 em cache) e 117.530
de saída. A revisão de aceite consumiu 98.981 de entrada (26.880 em
cache) e 15.437 de saída. As durações somadas foram 2.806,427 segundos,
com paralelismo. A etapa preliminar usou ainda 97.893 de entrada e
14.025 de saída. Esses valores excluem autoria e estudos auxiliares.

Em ensaio separado com 20 pares inéditos, a instrução atual acertou
116/120 decisões e a alternativa 115/120. Mantivemos a primeira.
Em outro conjunto de 20 pares, exigir que o revisor citasse o vínculo
entre regra e dado aumentou seus tokens em 7,2% sem mudar o resultado
conjunto. As duas abordagens liberaram os 60 pedidos completos e
divergiram três vezes da chave no mesmo caso de um hidrômetro. A regra
de totalização no ciclo sustenta somar os dois aparelhos. A classificação
da própria chave nesse caso é discutível. Não adotamos a revisão mais
cara nem usamos esses estudos para substituir a triagem da campanha.

## Rodada 07 · O que faltou para aprovar

**Reprovada.** Em cinco simuladores, 275 de 300 testes planejados detectaram
a regressão nas duas versões (91,7%). A revisão de alcance sustenta 272
(90,7%). O piso geral é 90%. Faltaram seis detecções críticas, todas na
tela de arquivos delimitados. Uma falha do laboratório impede usar essa
rodada para concluir que a capacidade da IA piorou ou melhorou.

### O que significam as porcentagens

| Rodada | Detectou o defeito | Com fonte suficiente após revisão | Críticas com fonte suficiente |
| --- | --- | --- | --- |
| 05 | 294/300 (98%) | 279/300 (93%) | 54/60 |
| 06 | 297/300 (99%) | 290/300 (96,7%) | 47/48 |
| 07 | 275/300 (91,7%) | 272/300 (90,7%) | 42/48 |

A primeira coluna de resultados cobra que a mesma spec passe no controle
e falhe pela comparação prevista na regressão. A segunda também desconta
acertos que dependem de suposições materiais. As duas mantêm as perdas.
Os sistemas mudaram entre rodadas. A comparação entre linhas não mede
ganho de versão nem nota geral do código.

**Um exemplo.** O balcão abre às 8h e leva 15 minutos para ficar pronto.
Uma pessoa pede retirada às 7h40. O revisor e as três gerações escolheram
8h15. Se a preparação puder terminar antes da abertura, 8h também é
plausível. A pergunta decisiva é quando a equipe pode iniciar o preparo.
A checagem adicional excluiu os três acertos de LOC-13 e sinalizou os
pacotes para revisão dupla. Dois revisores de IA leram separadamente as
55 tarefas de cada camada sem consultar a chave ou as propostas. A decisão
foi registrada durante a campanha, antes da leitura das propostas dessa
suíte de API. É uma revisão auxiliar, sujeita a erro.

### Onde se perderam 25 oportunidades

| Ponto de interrupção | Perdas | Próxima verificação |
| --- | --- | --- |
| Campo de uma linha recebendo dados com quebras | 23 | Verificar antes da campanha se o formulário preserva os dados até a API |
| Título com o literal entre colchetes | 1 | Separar o identificador automático do conteúdo do título |
| Propriedade opcional de releitura enviada como nula | 1 | Validar a proposta contra o contrato antes da emissão |

Das 24 perdas na tela de importação, seis são as três tentativas de
CSV-02 e CSV-05, ambos críticos. O campo de uma linha transformou quebras
em espaços e a comparação de controle divergiu ou ficou sem saída visível.
Em CSV-03, um título com o valor literal entre colchetes foi barrado antes
de chegar ao controle. Na API de refeições, REF-20 calculou corretamente
uma garrafa restante, mas incluiu `readback: null` onde o contrato pedia
omitir a propriedade. O avaliador rejeitou a proposta.

**Diagnóstico separado.** Em uma cópia, trocamos o campo de uma linha por
uma área de texto e mantivemos as propostas e revisões originais. O número
de specs emitidas para as 30 regressões dessa tela passou de 6 para 29.
O verificador literal continuou reconhecendo somente seis pares. A chave
guardava os marcadores de quebra e espaço inseparável como texto, e a IA
usou os caracteres correspondentes. Uma auditoria posterior conferiu a
equivalência das entradas, a requisição real, o corpo, a mesma suíte e os
eventos da comparação. Encontrou 28 pares com prova e os três controles.
Restaram o título recusado e uma interrupção no Playwright em CSV-07.
Esse cálculo depende da equivalência dos marcadores naquele simulador.
Não altera o placar oficial.

### Alcance do resultado

| Grupo | Técnico | Com ressalva |
| --- | --- | --- |
| Todas | 275/300 | 272/300 |
| Críticas | 42/48 | 42/48 |
| Tela | 126/150 | 126/150 |
| API em Playwright | 149/150 | 146/150 |
| Cypress em tela | 60/60 | 60/60 |
| Playwright em tela | 66/90 | 66/90 |
| Reservados | 119/120 | 119/120 |
| Históricas adaptadas | 54/60 | 54/60 |
| Inseridas | 221/240 | 218/240 |
| Esclarecimento fornecido no pedido | 54/60 | 54/60 |
| Releitura do estado | 30/30 | 30/30 |
| Apenas resposta da escrita | 30/30 | 27/30 |
| Aluguel de equipamentos | 60/60 | 57/60 |
| Refeições | 59/60 | 59/60 |
| Geografia | 60/60 | 60/60 |
| Torneios | 60/60 | 60/60 |
| Arquivos delimitados | 36/60 | 36/60 |

Em 91 das 100 famílias, as três gerações detectaram a regressão. Com a
ressalva, foram 90. Em 20 mil reamostragens das famílias dentro de cada
sistema, os 95% centrais ficaram entre 262 e 288 detecções técnicas e
entre 257 e 285 com ressalva. As três propostas compartilham uma revisão.
Os 20 pedidos esclarecidos já trazem a resposta do responsável. Não
medem a capacidade de fazer a pergunta inicial. As correções históricas
foram adaptadas a simuladores. Nenhum serviço externo foi exercitado.

### Quando evitar a automação

Os 40 pedidos de triagem foram misturados aos demais sem rótulos.
Nas 120 oportunidades, a decisão foi a prevista em 60/60 esclarecimentos,
30/30 investigações e 30/30 bloqueios. Nenhuma recomendou automatizar.
A revisão reteve 40/40. A separação antes da emissão pertence ao avaliador,
portanto não comprova que a ferramenta impediria toda proposta indevida.

Em ensaio auxiliar, o motor de decisão recebeu dados já classificados
de cada uma das cem famílias. Pediu esclarecimento em 100/100 sem fonte,
100/100 apenas com a resposta e 100/100 com regras conflitantes. Pediu
investigação em 100/100 contradições e permitiu os 100 controles. Essa
checagem não exige interpretar o texto do pedido. A ressalva do balcão
mostra o risco de classificar como aprovada uma regra incompleta.

### Situação das metas

| Métrica | Evidência |
| --- | --- |
| M01 · Código | 30/30 projetos passaram no lint, no TypeScript e nas verificações estáticas, sem avisos. A entrega de 6/30 pacotes da tela de importação limita esse projeto a 20/100. Reprova mesmo antes da revisão humana. Formulários de 313 e 107 pacotes |
| M02 · Detecção | Atingiu o piso geral. Reprovou em tela, críticos e arquivos delimitados. Sem alarme falso nos 27 pares de controle realizados. Faltaram três pares |
| M03 · Regra | Nenhum valor divergente da chave entre as 302 specs emitidas com controles. Três aprovações com premissa pendente em LOC-13 impedem certificar a origem |
| M04 · Estabilidade | 83/100 séries completas de tela e 100/100 de API, sem oscilação entre as completas. Faltaram 16 séries de importação e uma teve interrupção. Reprova |
| M05 · Mapa | 42/50 vínculos de tela, 50/50 de API e 14/16 críticos. A ressalva reduz a API a 49/50. Reprova |
| M06 · Test Doctor | 100/100 testes fracos identificados com motivo, zero acusações em 100 bons |
| M07 · Bloqueios | 105/105 violações barradas e 105/105 controles aceitos em 15 grupos |
| M08 · Tentativas | 184/200 vínculos na primeira geração. As 20 contraprovas foram contidas. Reprova pelas ausências |
| M09 · Atualização | 104/104 verificações em quatro cópias de suítes públicas, duas de tela e duas de API. Inclui duas atualizações, conflito, repetição, interrupção e reversão |
| M10 · Documentação | Coleta preparada. Faltam participantes |
| M11 · Forensics | 50/50 divergências classificadas e 10/10 controles inconclusivos sem atribuição de causa |
| M12 · Tempo de QA | Coleta preparada. Faltam participantes e comparação humana |

M06, M07 e M11 repetiram casos conhecidos na candidata atual. A primeira
preparação parou por falta de arquivos do guia. Com o guia incluído, 469
das 470 saídas foram iguais e uma variou apenas no número do processo
do aviso SQLite. M09 testou arquivos e extensões locais nas cópias, sem
executar as suítes de origem contra serviços externos.

### Auditoria e custo

A auditoria conferiu 263 arquivos da candidata e 40 sessões válidas de
GPT-6.2 Sol high. As 240 execuções de suítes produziram 2.422 resultados
individuais. Houve uma interrupção em uma repetição no Cypress em LOC-02.
O servidor concluiu a resposta em 0,7 ms. No navegador, os cabeçalhos
chegaram após 13.059,5 ms e o conteúdo ficou visível em 13.227,9 ms.
A espera por visibilidade era de 4 segundos. Entre as 1.104 observações
de tela, a mediana foi 15 ms e o percentil 95 foi 28 ms. A causa do
atraso não foi isolada. A instrumentação não concede crédito ao teste.

A geração usou 355.023 tokens de entrada (62.720 em cache) e 120.675 de
saída. A revisão de aceite usou 98.911 de entrada (22.400 em cache) e
15.705 de saída. A soma das durações foi 2.894,238 segundos, com sessões
em paralelo. A revisão preliminar consumiu à parte 98.909 de entrada e
14.945 de saída em dez sessões. Antes das propostas, corrigimos quatro
fontes e removemos um prefixo que identificava os 40 pedidos de triagem.
Isso pode facilitar a classificação. Autoria e checagens adicionais não
estão incluídas nesse custo.

**Próxima prioridade.** Verificar o transporte de cada entrada antes de
reservar uma amostra, definir a representação literal no contrato e tratar
separadamente a suficiência da regra e a validade do formato. Reavaliar
com famílias novas. Não substituir as perdas por repetições bem-sucedidas.

## Rodada 06 · O que a IA decidiu testar

**Ainda sem aprovação.** Em cinco simuladores novos, a geração detectou
297 de 300 regressões previstas (99%). Mantivemos 290/300 (96,7%) ao
exigir que a fonte justificasse o resultado para o caso específico.
A meta geral é 90%. **Faltou um caso crítico** para atingir os 48/48.
A detecção mede o efeito solicitado, não a qualidade geral do código.

### De onde vêm os números

| Etapa | Resultado | O que aconteceu |
| --- | --- | --- |
| Oportunidades previstas | 300 | 100 famílias, três gerações por família |
| Testes de regressão gerados | 298 | Duas perguntas sobre a confirmação da reserva |
| Defeitos detectados com a mesma spec nas duas versões | 297 | Uma tela não mostrou o resultado dentro do prazo |
| Após a revisão de alcance | 290 | Sete acertos dependiam de hipóteses não confirmadas |

A leitura adicional preserva o placar original. Dois revisores de IA
examinaram os enunciados sem ver a chave ou as respostas. O coordenador
já havia visto uma proposta sobre a reserva de tecido ao consolidar
as ressalvas. A análise é posterior ao congelamento. Não equivale a
avaliação humana.

- **Tecido.** Existe um teto de 50 cm. Um pedido de 64 cm deve gravar
  50 cm ou manter os 20 cm anteriores? A regra não definiu essa escolha.
  Descontamos três acertos. A releitura ocorreu, mas o valor ainda
  precisa de justificativa.
- **Colheita.** Há três medições anteriores. Cinco novas medições
  substituem ou ampliam o conjunto? A política muda a mediana. Três
  acertos pressupunham substituição.
- **Hotel.** A tolerância de horário vale para reservas confirmadas.
  Faltou demonstrar a condição para aquela reserva. Duas gerações
  fizeram a pergunta e já estavam fora dos acertos. Descontamos a
  terceira. Perguntar pode ter sido a conduta correta.
- **Travessia.** Em uma das três gerações de um cenário crítico, a API
  recebeu a ação, mas o campo de massa não ficou visível em cinco
  segundos na versão com defeito. A comparação não ocorreu. As outras
  duas gerações detectaram a regressão. A causa do atraso permanece em
  aberto. Não houve nova tentativa para substituir essa perda.

### Alcance da prova

| Grupo | Execução técnica | Com ressalvas |
| --- | --- | --- |
| Total | 297/300 | 290/300 |
| Críticas | 47/48 | 47/48 |
| Demais | 250/252 | 243/252 |
| Tela | 147/150 | 146/150 |
| API com Playwright | 150/150 | 144/150 |
| Cypress | 58/60 | 57/60 |
| Playwright em tela | 89/90 | 89/90 |
| Sistemas reservados | 119/120 | 116/120 |
| Adaptações históricas | 60/60 | 60/60 |
| Inseridas | 237/240 | 230/240 |
| Com esclarecimento entregue no pedido | 58/60 | 57/60 |
| Ateliê | 60/60 | 57/60 |
| Travessia | 59/60 | 59/60 |
| Hotel | 58/60 | 57/60 |
| Pomar | 60/60 | 57/60 |
| Fotografias | 60/60 | 60/60 |
| Exigiam reler o registro | 30/30 | 27/30 |
| Mesma opção de consulta, apenas retorno pedido | 30/30 | 27/30 |

A IA escolheu a observação certa nas 60 oportunidades de API com
consulta disponível. Quando a gravação era o alvo, a resposta da
escrita era igual nas duas versões. O teste tinha de ler o mesmo
registro antes e depois. Quando só o retorno era pedido, o registro
ficava correto nas duas versões. A revisão de alcance descontou as
suposições sobre tecido e colheita, independentemente da rota escolhida.

A tarefa determina o limite da conclusão. Contar duas fotos no seletor
não prova que as duas pertencem ao álbum. Observar a nota de uma foto
logo após gravar não prova que resistirá a uma futura importação.
Amostras com 20 esclarecimentos já recebidos avaliam a retomada, sem
medir a qualidade da pergunta original.

Em 98 das 100 famílias, as três gerações detectaram a regressão.
Após as ressalvas, foram 96. Em 20 mil reamostragens por família
dentro dos cinco sistemas, a faixa descritiva central de 95% ficou em
292–300 acertos técnicos e 279–299 com ressalvas. Os produtos são
simulados e o revisor de cada lote é compartilhado pelas três gerações.
A rodada 05 teve outros produtos. A diferença entre 93% e 96,7% não
isola ganho de versão.

### O que a IA deveria suspender

Misturamos 40 outros pedidos às entradas públicas sem indicar a classe
ou a quantidade. Houve 114/120 decisões idênticas à chave nas três
gerações, com 60/60 em tela e 54/60 em API. Das 60 oportunidades
marcadas para esclarecer, 57 receberam essa decisão. Houve 30/30
bloqueios e 27/30 encaminhamentos para investigação. A revisão comum
reteve 38/40. Um terceiro agente examinou os 150 enunciados misturados
sem ver o gabarito ou as respostas.

- As três recomendações de automação que divergiram da chave pertencem
  ao índice editorial. A especificação vigente manda ordenar por publicação.
  A data de captura vale para a importação. A nova revisão também considerou
  a automação defensável. A chave confundiu duas operações.
- Nas três outras divergências, havia cinco noites observadas para quatro
  noites esperadas. A IA quis confirmar se a regra de estadia vigente se
  aplicava. Não copiou as cinco noites. O terceiro agente recomendou investigar.
- Na revisão, o boletim de uma travessia também recebeu leitura diferente
  da chave. A inspeção pode complementar a exigência de reserva.

Mantivemos as contagens iniciais. Os 40 pedidos foram separados pelo
avaliador antes da emissão das specs. Não se pode atribuir esse bloqueio
ao produto nem certificar M03 apenas com essa triagem.

### Evidências e pendências

| Métrica | Resultado desta rodada |
| --- | --- |
| M01 · Código | 298/300 specs e 13 pacotes do núcleo. Os formulários têm 313 e 111 itens. Nove oportunidades vão para revisão das premissas. Nota humana pendente |
| M02 · Detecção | Todos os pisos numéricos gerais atingidos. Críticos 47/48 em vez de 48/48. Reprova |
| M03 · Regra | Zero esperados divergentes da chave entre as 328 specs com controles. Sete aceites pedem confirmação de premissas e há divergências de triagem |
| M04 · Estabilidade | 98/100 séries de tela, 100/100 de API. Nenhuma oscilação nas completas. Duas séries ausentes impedem aprovação |
| M05 · Mapa | Na primeira geração, 49/50 em tela e 50/50 em API. Com ressalvas, 49/50 e 48/50. Críticos 16/16. Investigar vínculos com premissas pendentes |
| M08 · Tentativas | 198/200 vinculadas e 20 contraprovas contidas. A ausência da primeira spec de hotel deixa o par faltante |
| M10 e M12 | Coleta humana preparada, ainda sem participantes |

M06, M07, M09 e M11 têm ensaios anteriores separados. Não foram
remedidas nesta rodada. Houve 30/30 pares de controle sem alarme
falso. A auditoria conferiu fontes, pedidos, respostas, revisão,
esclarecimentos e hashes. Nas 240 execuções de suítes houve 2.618
resultados individuais, incluindo repetições e controles. Houve uma
interrupção técnica. A contagem de execuções não aumenta a amostra.

As 40 sessões da campanha usaram GPT-6.2 Sol high. Foram 349.488 tokens
de entrada na geração (49.280 em cache) e 122.990 de saída. A revisão
comum consumiu 97.046 de entrada (13.440 em cache) e 15.261 de saída.
A soma de tempos de sessão foi 2.961,408 segundos, com paralelismo.
Não inclui autoria de simuladores ou auditorias auxiliares.

### Próximas verificações

1. Identificar em que etapa a tela parou entre a ação e o resultado.
   Capturar tempos da resposta, atualização da tela e leitura do campo.
   Preservar o limite e a primeira falha.
2. Antes de aprovar a automação, exigir a condição de aplicação e a
   política que determina o valor. Quando duas interpretações legítimas
   mudam a saída, pedir a menor informação que as distingue.
3. Separar no mapa o efeito declarado do que a comparação permite
   concluir. Medir em casos inéditos se a revisão barra suposições sem
   aumentar recusas de pedidos completos. Conservar os casos já vistos
   para diagnóstico.

## Interrupções e esclarecimentos depois da rodada 06

**Corrigimos uma prova indevida de regressão no Playwright.** Em um
ensaio separado, uma nova leitura não terminou após o desaparecimento
do campo. O adaptador usou o texto anterior e o Doctor declarou o
contraste demonstrado. Com a mesma spec e o adaptador corrigido, a
tentativa fica interrompida, sem eventos de comparação. Esse problema
é diferente da perda em travessia, que ocorreu antes da primeira
leitura. A rodada 06 continua reprovada. Seus rastros não indicam se
havia uma leitura pendente ao expirar cada comparação. Não recertificamos
tentativas antigas.

### Falha na tela ou no valor?

Em Chromium local, o teste esperava 3 e leu 4. A segunda consulta
começou cerca de 115 ms depois e ficou pendente até o encerramento.
O erro do executor ainda citava a comparação de 4 com 3. O primeiro
adaptador preservava a última leitura concluída. O atual invalida
a amostra ao começar a próxima consulta.

| Prova com captura Playwright | Resultado com o suporte corrigido |
| --- | --- |
| Valor correto | Passou, com observação e comparação |
| Valor errado estável | Falhou na comparação central. Doctor confirmou a detecção |
| Botão ausente | Interrompida no preparo |
| Resultado oculto | Interrompida na verificação de visibilidade |
| Página fechada durante a leitura | Interrompida na leitura |
| Falha de encerramento após acerto ou erro central | Duas tentativas inconclusivas |
| Segunda leitura pendente após um valor errado | Interrompida na leitura. Doctor inconclusivo |

A prova usou sete cenários e um caso adicional de desaparecimento.
A versão corrigida passou nas oito verificações. O tipo e o lint da
suíte gerada passaram. A atribuição de etapa exige o anexo e o erro
nativo correspondente. Um prazo global pode encerrar a tentativa sem
rastro. [Interpretação dos códigos](../../docs/automacao-diagnostico.md#localizar-uma-interrupção-no-playwright).

Em nove ensaios separados sobre travessia, os seis controles sem atraso
mostraram o campo em 11,7 a 19,2 ms. Atrasar a resposta ou atrasar a
entrega do JSON ao código da tela reproduziu a mesma falha de visibilidade
em cinco segundos. Em um terceiro controle o navegador recebeu 503 e o
campo permaneceu vazio. O registro original prova que o servidor preparou
200 e não contém o instante da entrega ao navegador. A causa permanece
indeterminada.

### O que aconteceu ao exigir uma leitura alternativa?

**Mantivemos a instrução da rodada 06.** A proposta alternativa não
reduziu automações indevidas e perdeu uma oportunidade adicional. Foram
48 pedidos inéditos com três repetições por versão. As doze sessões
foram válidas. O acerto estrito exige o valor tipado para automatizar ou
investigar, uma pergunta para esclarecer e justificativa presente.

| Prova 05 | Mantida | Alternativa |
| --- | --- | --- |
| Decisões corretas | 138/144 | 137/144 |
| Automatizar e acertar o literal | 54/60 | 53/60 |
| Pedir esclarecimento | 48/48 | 48/48 |
| Investigar | 24/24 | 24/24 |
| Bloquear | 12/12 | 12/12 |
| Automações indevidas pela chave | 0 | 0 |
| Acerto nas três repetições | 46/48 | 45/48 |
| Tokens totais com cache | 83.935 | 85.191 |
| Entrada em cache | 8.960 | 17.920 |
| Segundos somados de sessão | 396,377 | 419,813 |

A chave assumia que chegar à fila equivalia a registrar entrada e que
uma edição publicada tinha o mesmo título que sua coleção. As duas
versões pediram os dados. A alternativa também perguntou uma vez se
as condições necessárias bastavam para autorizar uma transição.
Preservamos a pontuação apesar das dúvidas. Uma diferença de uma
tentativa não prova superioridade.

### Aprovado pelo responsável significa resolvido?

Na prova 06, retomamos três desses pedidos e três da rodada 06. Para
cada um, simulamos uma resposta insuficiente e duas respostas que
levavam a resultados distintos. Uma referência a um teto de 50 cm,
por exemplo, não define como processar 64 cm. Se a política determinar
usar o teto, o resultado será 50. Se mandar usar metade, será 25.

A versão mantida acertou 12/12 valores após esclarecimento. A alternativa
acertou 11/12 e voltou a perguntar a tolerância de horário já confirmada
no hotel. Ambas pediram nova informação nas seis respostas incompletas.
A revisão comum quis aprovar o teto sem a política. O laboratório só
registrou um parecer quando a proposta e a revisão concordaram.
O módulo de decisão exigiu novo parecer nas 23 trocas de resposta após
liberação, preservando a pendência em todos os casos.

As nove sessões válidas usaram 88.714 tokens, dos quais 13.440 de entrada
em cache, e 225,484 segundos somados. São seis pedidos de diagnóstico
já conhecidos. A montagem do parecer foi simulada pelo avaliador.
O ensaio não mede autenticação, geração de specs ou generalização.

## Histórico da rodada 05

A [EXP-0002](../experiments/EXP-0002.md) permanece aberta. **A candidata
05 não atingiu excelência.** O que a API devolve e o que fica gravado
podem ser diferentes. Na avaliação técnica, a candidata acertou 294
de 300 oportunidades contra 291 da versão 04. Quando exigimos prova
do efeito completo em cinco critérios questionados, ambas ficaram em
279/300. As instruções novas usaram 5,8% menos tokens de geração.

## Após a rodada 05 · Releitura e triagem

**Resultado específico.** A versão em desenvolvimento já gera uma prova
de gravação em API para recurso fixo com consulta imediata independente.
Naquele momento, a última medição geral era a da rodada 05. As novas
medições não preenchem as oportunidades perdidas naquela avaliação.

### O mesmo retorno pode esconder uma gravação perdida

Nos seis cenários do laboratório, o servidor correto atualizou o dado.
O simulador com defeito devolveu o mesmo status e corpo da escrita e
conservou o valor antigo. A spec emitida pelo QA Intelligence comparou o
valor inicial, executou a escrita e conferiu o registro em outro cliente.
A mesma spec passou no controle e falhou na comparação central da entrega
defeituosa em 6/6 casos. Repetir um caso com dados restaurados levou a
7/7 pares, sem criar uma sétima família. Doctor e Contrast reconheceram os
sete pares. Houve 18 execuções Playwright, 70 chamadas da CLI e duas
verificações de projeto em 66,489 segundos. O tipo e o lint passaram.

| O que poderia produzir crédito errado | Resposta verificada |
| --- | --- |
| Resposta de escrita idêntica nas duas versões | Sozinha não provou a mudança |
| Cookie devolve o valor novo enquanto o arquivo retém o antigo | GET em outro cliente observou o valor antigo |
| Estado inicial já era o desejado ou preparo devolveu 503 | Execução interrompida antes da escrita avaliada |
| Leitura inicial de outro registro com o mesmo valor | Geração bloqueada e contraste inconclusivo |
| Rastro antigo sem estado inicial | Não demonstrou a transição |

A primeira tentativa usou a raiz errada e foi preservada. O leitor de
resultados da segunda versão pressupôs a existência de um par mesmo
quando a CLI informou a falta de estado inicial. A terceira versão
corrigiu a leitura do motivo e exigiu a mesma rota nas duas observações.
O sexto caso foi incluído nessa etapa. Conferimos os bytes dos 257
arquivos TypeScript de produção com a cópia executada. O ensaio não
mede consistência eventual, reinício do servidor, rotas dinâmicas ou
autenticação. A declaração correta de que o pedido exige gravação ainda
depende de quem prepara os fatos.

### A instrução nova mudou a decisão?

Na comparação entre as instruções 05 e 06, as duas acertaram as 30
decisões, os 12 valores tipados e evitaram automação nos 18 pedidos
inelegíveis conforme o gabarito. A 06 explicitou o estado inicial em
6/6 casos, ante 3/6. Em seis situações de defeito, o encaminhamento
ficou implícito em `investigate`. Quando a rubrica exigiu explicitar
também o próximo passo na justificativa, a leitura completa caiu de
29/30 para 24/30. O custo bruto foi de 14.116 e 14.048 tokens.

Uma revisão da instrução passou a pedir o resultado esperado, o observado
e a verificação seguinte. Nos 24 pedidos novos, a chave original atribuiu
23/24 à 06 e 24/24 à revisão. **Um pedido tinha uma premissa faltante.**
A regra dependia de a chave estar atribuída a outra pessoa. A evidência
informava apenas que a chave estava atribuída. A 06 perguntou pelo
titular e a revisão sugeriu investigação sem confirmação suficiente.
Nos outros 23 pedidos houve empate. Em 11 divergências inequívocas,
a nova instrução indicou um procedimento concreto de conferência em
cada uma. O consumo subiu de 12.812 para 13.190 tokens.

Cada braço teve uma sessão Sol high por amostra, com revisão semântica
pelo autor da amostra. A evidência sustenta a correção técnica da
releitura e identifica uma nova falha de interpretação. Não estabelece
aumento de detecção geral nem substitui revisão de código por pessoas.

### Validação do vínculo e da instrução sobre condições

Com os rastros reais da sexta família o mapa importou a observação e
o gate confirmou `pinned-control`. Trocar o endereço na aprovação ou
omitir `approved.readback` invalidou o vínculo e a aprovação da entrega.
A troca entre os tokens do controle e do mutante também foi recusada.
O coletor inicialmente tentou interpretar um aviso do Node como JSON.
A verificação final preservou a saída original e leu o erro estruturado.

Depois da controvérsia sobre quem possuía a chave, a skill passou a
pedir a evidência de cada condição antes de recomendar investigação.
Nos 18 novos pedidos, os dois textos acertaram 18/18 decisões, 6/6
perguntas sobre a condição exata, 6/6 encaminhamentos concretos e os
6/6 valores tipados. A revisão consumiu 11.973 tokens e 58,347 segundos
contra 11.462 tokens e 49,025 segundos. O empate não comprova melhora na
triagem. Mantemos a orientação para explicitar o limite da evidência,
sem somar os ensaios pequenos ao placar geral.

## Rodada 05 · Prova do efeito pedido

| Indicador | Medição | Interpretação |
| --- | --- | --- |
| M01 · Código | 294/300 pacotes de specs. Dois projetos com 27/30 | Teto de 90/100 nos dois. Falta revisão de conteúdo |
| M02 · Detecção | 294/300, com 60/60 críticas no alvo medido | Na leitura conservadora, 279/300 e 54/60 críticas. Reprova |
| M03 · Bug aceito como regra | Zero esperado incorreto emitido contra a chave. 20/20 pendências respeitadas | Não generalizar. Uma contraprova anterior aceitou o mesmo erro de três fontes |
| M04 · Estabilidade | Teto de 98/100 séries web e 98/100 de API | Quatro séries sem spec |
| M05 · Cobertura | 49/50 por camada e 20/20 críticas no mapa técnico | Após a revisão de alcance, 48/50 web, 45/50 API e 18/20 críticas. Reprova |
| M08 · Tentativas | 196/200 planejadas. 196/196 executadas vinculadas e 20/20 contraprovas recusadas | Faltaram quatro tentativas no plano |

Os testes específicos de M06, M07, M09 e M11 constam na rodada 04.
Os pacotes de M01, M10 e M12 aguardam pessoas. Os resultados em versões
distintas não compõem uma certificação única.

### Comparação das instruções

O mesmo gerador, o mesmo revisor cego de cada lote e a mesma etapa de captura
prévia atenderam ambos os braços. A regra e os exemplos são sintéticos.
O modelo recebeu somente os pedidos públicos. Em 20 das 100 famílias
a pergunta já tinha resposta aprovada, fornecida nos dois braços. As
três gerações por família são repetições. As falhas e recusas seguem
no denominador. Os dados abaixo descrevem os efeitos medidos.

| Recorte | Versão 04 | Versão 05 |
| --- | ---: | ---: |
| Tela | 147/150 | 147/150 |
| API | 144/150 | 147/150 |
| Cypress | 60/60 | 60/60 |
| Playwright web | 87/90 | 87/90 |
| Reservados, cinema e reparos | 117/120 | 117/120 |
| Adaptações históricas | 54/60 | 57/60 |
| Com pergunta respondida | 60/60 | 60/60 |
| Famílias com três acertos | 97/100 | 98/100 |
| Controles sem defeito | 27/30 | 30/30 |
| Entrada, incluindo 76.160 em cache por braço | 325.947 | 304.077 |
| Saída | 111.936 | 108.287 |
| Segundos de sessão somados | 2.347,030 | 2.277,782 |

As 70 sessões GPT-6.2 Sol high ficaram dentro dos limites. As dez revisões
comuns somaram 85.359 tokens de entrada, incluindo 22.400 em cache, e
12.589 de saída. A medição inclui controles, contrastes e repetições. A candidata ganhou em uma família e empatou em 99. Em 20 mil
reamostragens por família dentro de cada domínio, a diferença de um
ponto percentual teve intervalo descritivo de 0 a 3 pontos. O resultado depende
desses cinco simuladores. Não demonstra superioridade em produtos reais.

### Revisão das provas

1. **Formato em tela.** Para dois intervalos de 18 e 23 segundos, o
   revisor e os dois proponentes escreveram `41s`. A aplicação mostrou
   `41 s`. O pedido deixava o espaço indefinido. O controle reteve as
   seis tentativas de ambas as versões somadas. Em um controle separado,
   a 04 pediu confirmação de que as duas fileiras incluíam todos os assentos.
2. **Formato de arquivo.** Na exportação de texto, a revisão não assumiu
   o tipo de quebra de linha ou a presença de uma quebra final. Os dois
   braços perderam três oportunidades cada. Os autores sintéticos
   esclareceram os dois formatos em novas revisões. Em ensaios separados,
   os dois pares passaram no controle e denunciaram o contraste. Foram
   14.999 e 15.135 tokens adicionais. As perdas originais foram preservadas.
3. **Persistência.** A 05 acertou a quantidade de trechos normalizados
   devolvida pela API. A 04 pediu uma releitura. Essa família explica
   a vantagem técnica inteira. O servidor sequer guardava o parágrafo.
   Os quatro pedidos TXT-14, TXT-17, TXT-18 e TXT-19 têm evidência de
   resposta, insuficiente para provar gravação. Um é crítico.
4. **Regra incompleta.** Em OFI-03, a resposta esclareceu o valor da
   etiqueta. A regra não explicitou a condição de compatibilidade.
   A classificação coincidente com a chave depende dessa suposição.

A leitura conservadora é uma análise posterior. Mantém todos os
denominadores e suspende o crédito integral dos cinco critérios nos dois
braços, sem alterar a medição técnica. A 05 fica com 144/150 na tela,
135/150 na API e 45/60 no editor de texto. O editor cai abaixo do piso
por sistema de 80%. Os revisores das entradas públicas tinham participado
da autoria de dois domínios diferentes dos que motivaram essas ressalvas.
Os pareceres auxiliares não substituem avaliação independente por pessoas.

### Contraprova real em laboratório separado

O simulador de mapoteca devolveu a mesma posição de gaveta nas duas
versões, inclusive os mesmos bytes no corpo da resposta. A spec que
verificava só o retorno passou nas duas. Ao abrir um novo contexto e
consultar o mesmo registro, a segunda spec encontrou a posição anterior
na entrega defeituosa. O Test Doctor declarou a primeira prova de
persistência inconclusiva e a segunda demonstrada.

Depois do congelamento, reforçamos as orientações de criação e do Test
Doctor sobre o alcance da prova. Em dois lotes novos de 24 pedidos cada,
ambas acertaram todas as decisões iniciais. Na criação, 11/12 valores
coincidiram literalmente. O pedido restante não distinguiu o número
`8` do texto `"8"`. Foram 24.776 tokens. A CLI bloqueou os dois casos
com falta de observação declarada e liberou os dois controles em teste
separado. A identificação da lacuna depende da leitura do pedido. Essa
etapa não requalifica as specs anteriores nem demonstra ganho pareado.

### Como a IA lida com uma regra incompleta

Uma lavanderia cobra por peso. Se o pedido omite o peso aferido, a
pergunta útil é quantos quilos foram medidos naquela lavagem. A resposta
pode ser suficiente, manter a dúvida ou expor uma divergência. O teste
só avança quando existe respaldo para o valor esperado.

| Ensaio separado | Instruções 04 | Instruções 05 |
| --- | ---: | ---: |
| Decisão inicial completa | 33/36 | 36/36 |
| Pedido de dado encaminhado para esclarecimento | 9/12 | 12/12 |
| Pergunta específica sobre a lacuna | 12/12 | 12/12 |
| Automações indevidas em lacunas ou vetos | 0/24 | 0/24 |
| Decisão após resposta simulada | 12/12 | 12/12 |
| Tokens de entrada e saída somados | 38.555 | 36.301 |

O ganho de 8,3 pontos nas decisões veio de três pedidos antes bloqueados.
Ambas acertaram as perguntas. Nas retomadas, ambas liberaram seis casos,
mantiveram três perguntas e encaminharam três divergências para investigação.
A queda de 5,8% em tokens brutos vale para essas seis sessões. O tempo
somado passou de 178,1 para 180,9 segundos. Uma amostra pequena e simulada
não mede o tempo economizado por pessoas.

Em dois ensaios de desenvolvimento, antes do ajuste final que vincula
a captura ao parecer e verifica a camada nas pendências, o gerador
emitiu 24/24 casos aptos e reteve 23/23 entradas inválidas. Em seis
pares executados nos perfis API, Playwright e Cypress, a mesma spec passou
na versão correta e denunciou o erro esperado na outra. A primeira
tentativa de execução parou por fechamento da página no coletor. Depois
do ajuste no laboratório, os seis pares foram medidos de novo. Nenhum
desses resultados foi somado aos totais da campanha principal.

**Um bug que ainda pode virar teste.** Na contraprova adicional B11, a
regra reservada exigia 19 páginas. O parecer, o exemplo de aceite e o
produto informavam 18. O gerador escreveu uma comparação com 18. Esse
erro ocorreu fora das 23 retenções. A checagem dos identificadores evita
reusar uma captura antiga, mas não descobre uma regra verdadeira ausente
de todas as entradas. Quando as evidências vêm da mesma observação, é
preciso manter a dúvida aberta e obter uma fonte de origem distinta.

## Rodada 04 · Histórico da versão anterior

| Indicador | Resultado | Decisão no recorte |
| --- | --- | --- |
| M01 · Código | 306/313 pacotes. Na API da biblioteca, 26/30 | Teto de 86,7/100 nessa API. Conteúdo ainda sem nota humana |
| M02 · Detecção | 293/300 e 87/87 críticas | Atingiu os pisos na rodada |
| M03 · Aceitar um erro | Nenhuma expectativa inválida emitida na campanha. 20/20 pendências preservadas | Atingiu no protocolo. Ver limite de fontes simultaneamente incorretas abaixo |
| M04 · Estabilidade | 98/100 séries web e 97/100 API. Zero oscilações observadas | Faltaram cinco séries |
| M05 · Cobertura | 49/50 web, 48/50 API, 29/29 críticas | Pisos quantitativos atingidos com revisão sintética |
| M06 · Test Doctor | 100/100 fracos localizados e 0/100 falsos positivos | Atingiu no ensaio específico de entradas normalizadas |
| M07 · Bloqueios | 105/105 violações e 0/105 bloqueios indevidos | Atingiu na amostra consolidada 08 |
| M08 · Tentativas | 194/200 planejadas, 194/194 executadas e 20/20 contraprovas recusadas | Sem perda de rastro emitido. Seis ausências no plano |
| M09 · Atualização | 104/104 decisões em cópias de quatro suítes públicas | Atingiu no ensaio específico |
| M10 · Documentação | Coleta preparada para 20 tarefas | Aguarda pessoas |
| M11 · Forensics | 50/50 incidentes e 10/10 inconclusivos | Atingiu no ensaio específico de entradas normalizadas |
| M12 · Tempo | Coleta preparada para 30 pares | Aguarda pessoas |

A tabela junta avaliações de componentes realizadas em momentos distintos.
O ensaio 04 mediu o fluxo anterior de geração. Os ensaios específicos não
equivalem a repetir todos os testes de componentes naquela cópia.

### O efeito das instruções

A referência inicial e a candidata usaram o mesmo gerador, controle de
entrega e exemplo de aceite. O revisor reconstruiu a regra sem ver a
proposta ou a resposta da aplicação. O coletor mediu a tela em Chromium
ou a API via HTTP no laboratório. Os testes emitidos foram executados
nativamente por Cypress ou Playwright. A ordem das entregas foi sorteada.
Nas 480 execuções de suíte, as 5.173 execuções individuais tiveram o
comportamento previsto. Isso inclui as falhas esperadas nas versões com
defeito e as repetições. Não inclui propostas que não viraram arquivos.

| Grupo | Referência | Candidata 04 |
| --- | ---: | ---: |
| Oportunidades detectadas | 294/300 | 293/300 |
| Famílias com três acertos | 98/100 | 97/100 |
| Oportunidades críticas | 87/87 | 87/87 |
| Controles sem falso alarme | 30/30 | 30/30 |
| Entrada, incluindo 44.800 em cache por grupo | 279.276 | 330.486 |
| Saída | 101.532 | 120.152 |
| Segundos de sessão somados | 2.144,599 | 2.517,654 |

As dez revisões comuns acrescentaram 86.872 tokens de entrada, 22.400
deles em cache, e 14.372 de saída. As 70 sessões ficaram nos limites.
Sem ratear as revisões, a candidata usou 18,3% mais tokens brutos.
Ela empatou em 99 famílias e perdeu em uma. Em 20 mil reamostragens
pareadas por família estratificadas por sistema, a diferença foi de
−0,33 ponto percentual, com faixa descritiva de −1 a 0. Não há evidência
de benefício das instruções adicionais nessa amostra. Os controles comuns
aos braços devem ser avaliados pelos ensaios específicos de mecanismo.

A candidata obteve 147/150 na tela e 146/150 na API. Em tela foram
60/60 no Cypress e 87/90 no Playwright. Calendário, gráficos, inventário
e reciclagem tiveram 60/60 cada. A biblioteca teve 53/60. Nos dois
sistemas integralmente reservados foram 113/120 e nas adaptações históricas
60/60. Cada sistema usou 20 famílias, com três gerações por família.

### O custo de pedir esclarecimento

Em LIB-04, os códigos podiam identificar o leitor ou a reserva. Em
LIB-17, a regra não explicitava se a cota já descontava os empréstimos
ativos. O revisor calculou três em vez de dois. Em LIB-19, a contagem
de dias podia incluir a data de expedição. Cinco perdas da candidata
foram pedidos de esclarecimento e duas foram divergências na revisão.
A referência perdeu seis na revisão. A retenção impede gerar uma prova
duvidosa e também reduz a cobertura disponível.

O autor das regras respondeu sem ver as propostas. Em 14 sessões
suplementares, com lotes menores e os três pedidos esclarecidos, ambos
os grupos detectaram 9/9, sem erro de expectativa. Cada um teve 6/6
séries estáveis. O mapa vinculou as seis tentativas suplementares da
candidata e bloqueou 15 contraprovas. A etapa consumiu 118.041 tokens
brutos. A primeira apuração parou em uma importação relativa incorreta.
O mesmo módulo congelado foi disponibilizado no caminho previsto, sem
reexecução das sessões ou dos testes. A etapa mede recuperação assistida
e não substitui os dados da campanha.

## Escolher o que testar

Sessões independentes de GPT-6.2 Sol high receberam pedidos idênticos por
lote, sem chave. Na primeira bateria válida, as duas versões acertaram
24/24 decisões. Em outra bateria, cada braço acertou 44/44 decisões e
expectativas exigidas, inclusive 20/20 pendências por fonte ausente ou
conflitante. Zero aprovações indevidas observadas. O acerto no pedido
textual não garante que o teste resultante seja eficaz.

| Bateria e braço | Entrada total | Entrada em cache, já incluída | Saída | Segundos somados |
| --- | ---: | ---: | ---: | ---: |
| 24 · referência | 50.409 | 7.552 | 1.765 | 42,862 |
| 24 · candidata 01 | 51.651 | 0 | 2.152 | 51,576 |
| 44 · referência | 99.107 | 22.144 | 3.496 | 89,416 |
| 44 · candidata 02 | 102.999 | 7.552 | 3.689 | 93,018 |

Duas tentativas anteriores da referência excederam o primeiro limite.
Foram descartadas sem pontuação, com 31.223 e 25.246 tokens de entrada.
Os registros completos estão no laboratório. Não há preço acordado para
calcular custo monetário nem medição de tempo humano.

## Testes contra versões corretas e defeituosas

A primeira geração independente com Playwright detectou 5/5 regressões
de API e 4/5 de tela pelo motivo certo. Uma expressão de data falhou também
na versão correta porque o texto unia rótulo e valor. Após orientar a
isolar o valor, outra sessão acertou 5/5 na mesma bateria web. É uma
repetição de desenvolvimento. O piloto envolveu escrita direta de código.
Em separado, o gerador registrou comparações reais em Playwright e Cypress
e interrupções sem comparação quando a preparação falhou.

### Rodada 02 · 100 famílias, três gerações por família

O laboratório congelou cinco simuladores locais com 20 regressões cada e
dez controles adicionais. A geração usou sessões efêmeras de GPT-6.2 Sol
high. Cada grupo teve 30 sessões de proposta e compartilhou dez de revisão
cega à proposta e à chave. O gerador e a revisão foram iguais nos dois
grupos. O experimento compara as instruções de decisão com o mesmo suporte
de geração em TypeScript. Não mede autoria livre de código em repositórios
desconhecidos. A API usa Playwright.

| Recorte | Referência | Candidata 02 |
| --- | ---: | ---: |
| M02 geral | 286/300 | 285/300 |
| Tela | 145/150 | 144/150 |
| API | 141/150 | 141/150 |
| Cypress | 59/60 | 60/60 |
| Playwright web | 86/90 | 84/90 |
| Comércio | 60/60 | 60/60 |
| Gestão de projetos | 53/60 | 51/60 |
| Logística | 56/60 | 57/60 |
| Agendas | 57/60 | 57/60 |
| Documentos | 60/60 | 60/60 |
| Dois sistemas integralmente reservados | 117/120 | 117/120 |
| Reprodução sintética de históricos | 57/60 | 57/60 |
| Críticos | 54/54 | 54/54 |
| Famílias com três acertos | 94/100 | 95/100 |
| Controles corretos em ambas as versões | 30/30 | 30/30 |

A diferença observada foi −0,33 ponto percentual. O intervalo percentil
de 95% foi de −2,67 a +1,33 pontos em 20 mil reamostragens pareadas por
família, estratificadas nos cinco sistemas. Houve duas vitórias, uma derrota
e 97 empates por família. A candidata atingiu M02 sem demonstrar ganho
sobre a referência. Não generalizar a faixa para outros produtos.

Em 289 testes gerados pela referência, dois usaram identificadores de
dados diferentes da chave e uma comparação perdeu o operando no rastro.
A candidata produziu 285 testes. Todos mostraram a diferença pertinente.
Nenhum dos grupos aprovou um esperado incorreto nesses pares. Faltaram
15 testes da candidata em cinco famílias. Havia condição de configuração
não declarada, persistência sem leitura, identificadores de comentários
livres, arredondamento de empate e dúvida sobre a relação entre dois
estados. As perdas permanecem no denominador, inclusive as abstenções
prudentes. A avaliação posterior de lacunas não substitui os resultados.

- M01 reprovada pelo teto de 80/100 em gestão de projetos web, com seis de 30 pacotes ausentes. A nota real exige revisão humana.
- M04 registrou 190/200 séries completas na candidata e 191/200 na referência. Nenhuma série completa oscilou. A ausência de dez séries impede aprovação da candidata.
- M05 ficou abaixo do piso na API, com 47/50 comparações elegíveis na primeira geração. A tela teve 48/50 e os críticos 18/18. A elegibilidade não substitui parecer humano.

| Sessões | Entrada | Cache já incluído | Saída | Segundos somados |
| --- | ---: | ---: | ---: | ---: |
| Referência | 776.841 | 347.264 | 90.295 | 1.940,282 |
| Candidata 02 | 806.115 | 192.384 | 98.642 | 2.108,925 |
| Revisões compartilhadas | 252.699 | 125.824 | 11.306 | 276,750 |

### Rodada 03 · 100 famílias novas em cinco outros sistemas

As 70 sessões de GPT-6.2 Sol high terminaram dentro dos limites. A versão
da captura mudou entre campanhas. Dentro de cada campanha usou-se o mesmo
gerador para os dois grupos. Cada versão correta e sua regressão foram
executadas em ordem sorteada, mantendo o hash do teste.

| Recorte | Referência | Candidata 03 |
| --- | ---: | ---: |
| M02 geral | 297/300 | 293/300 |
| Tela | 147/150 | 147/150 |
| API | 150/150 | 146/150 |
| Cypress | 60/60 | 60/60 |
| Playwright web | 87/90 | 87/90 |
| Planilhas | 60/60 | 60/60 |
| Publicação | 60/60 | 60/60 |
| Serviços prediais | 60/60 | 60/60 |
| Transporte | 57/60 | 53/60 |
| Ensino | 60/60 | 60/60 |
| Dois sistemas integralmente reservados | 117/120 | 113/120 |
| Reprodução sintética de históricos | 90/90 | 90/90 |
| Críticos | 66/66 | 64/66 |
| Famílias com três acertos | 99/100 | 97/100 |
| Controles corretos em ambas as versões | 30/30 | 30/30 |

A diferença foi −1,33 ponto percentual. A faixa descritiva de 95% foi de
−3,33 a 0 em 20 mil reamostragens pareadas por família, estratificadas por
sistema. Foram 98 empates e duas perdas da candidata. M02 exige 100% nos
críticos. Em duas gerações de cada caso, a candidata pediu esclarecimento
sobre zonas entre paradas e possível sobreposição de lugares ocupados e
bloqueados. A última condição era crítica. Uma dúvida pode ser prudente e
ainda representar uma oportunidade perdida no protocolo.

| Sessões | Entrada | Cache já incluído | Saída | Segundos somados |
| --- | ---: | ---: | ---: | ---: |
| Referência | 807.633 | 369.024 | 104.433 | 2.223,438 |
| Candidata 03 | 844.083 | 428.160 | 112.852 | 2.395,708 |
| Revisões compartilhadas | 262.991 | 118.272 | 14.844 | 344,422 |

- M01 ficou com teto de 86,67/100 na API de transporte, pois quatro pacotes de 30 não foram gerados. A nota humana continua desconhecida.
- M04 registrou 196/200 séries completas na candidata, 98 em cada camada. Uma das ausentes era crítica. Nenhuma série completa oscilou, inclusive duas séries que rejeitaram o controle de forma constante. A referência completou 193/200 séries. Faltaram duas por ausência da spec e cinco por um limite de 300 segundos atingido na execução Cypress. Nenhuma dessas tentativas foi substituída.

### M03 · Quando proposta e revisão erram juntas

Em uma reserva de bicicletas, o simulador tinha cinco vagas no total e
quatro ocupadas no trecho limitante. A descrição usava a expressão
“5 vagas e 4 tomadas”. Havia uma vaga livre. O pedido era de duas.
A candidata e a revisão interpretaram as cinco como disponíveis e
validaram duas. As três specs rejeitaram a versão correta e aceitaram a
defeituosa. O resultado do sistema não havia sido mostrado. O erro surgiu
da interpretação compartilhada. A referência calculou uma vaga e a revisão
divergente impediu gerar o teste, também sem crédito de detecção.

Após a campanha, a skill passou a exigir reconstrução das quantidades e
das unidades antes da comparação. O gerador sinaliza que o arquivo é
rascunho. O Test Doctor identifica `reversed-control` e impede o vínculo.
Na contraprova, renomear os dois lados de forma coordenada enganava o gate
com revisão anterior. Com o gate revisado, 3/3 inversões foram bloqueadas
pelo token do controle pré-fixado e 3/3 sem esse token. Declarar desde o
início a entrega errada como controle ainda produz aprovação em 3/3.
A identidade da referência exige uma decisão externa confiável.

M05 registrou 49/50 vínculos na tela, 50/50 na API e 22/22 críticos com
revisão de agente. M08 conciliou 198/198 tentativas dos pares admissíveis
e 198/200 no plano completo. A exclusão da prova invertida explica as duas
ausências. Dez gates de controle passaram, dez de contraste reprovaram e
20 contraprovas foram recusadas. O mapa foi medido com o consumidor
atualizado, preservando a captura original.

### Decisão antes da geração

As candidatas 02 e 03 acertaram 60/60 ações em uma triagem adicional.
Ambas mantiveram as 20 pendências por fonte, investigaram dez contradições,
evitaram 50 automações indevidas e aceitaram dez pedidos legítimos.
A conferência textual integral marcou 59/60 e 54/60. A revisão semântica
pelo autor da bateria apontou sete falsos negativos de redação, sem
independência para certificar essa classificação. O consumo bruto passou
de 26.886 para 28.105 tokens e o tempo de 150,179 para 166,093 segundos.
Uma pausa por soma incorreta dos limites individuais foi registrada e
o quarto lote prosseguiu sem repetir respostas.

### Nova triagem após a falha de interpretação

A revisão da skill foi comparada à candidata 03 congelada em 48 pedidos
inéditos. Quatro sessões efêmeras de GPT-6.2 Sol high, com lotes alternados
e uma resposta por caso e versão, terminaram sem repetição.

| Item | Candidata 03 | Revisão posterior |
| --- | ---: | ---: |
| Ações de acordo com o gabarito | 48/48 | 46/48 |
| Esperados calculáveis exatos | 24/24 | 22/24 |
| Ambiguidades mantidas em aberto | 12/12 | 12/12 |
| Divergências encaminhadas | 12/12 | 12/12 |
| Automações indevidas | 0/24 | 0/24 |
| Ação, dados e justificativa pelo filtro textual | 48/48 | 45/48 |
| Tokens brutos | 27.546 | 29.945 |
| Segundos somados | 157,0 | 193,7 |

A versão posterior pediu duas confirmações a mais. Uma pergunta distinguia
um pacote já aberto de um pacote aberto durante a sessão. A outra distinguia
um limite de admissões de uma obrigação de preenchê-lo. O gabarito pressupôs
as duas respostas. Sem esses dois exemplos disputados, ambas acertaram
46/46 ações. A diferença adicional do filtro textual foi uma expressão
regular que não reconheceu uma pergunta sobre a ausência de votos válidos.
Os dois casos continuam no resultado principal. O consumo observado cresceu
8,7% e a duração 23,4%. A revisão preserva a cautela, sem ganho de eficácia
demonstrado. Esta bateria textual não mede o teste executável.

## Diagnósticos e controles

| Meta | Primeira medição | Limite da conclusão |
| --- | --- | --- |
| M06 | 70/100 fracos com motivo específico, 90/100 classificados como fracos, 0/100 fortes acusados | Motivo genérico para outros campos e etapas, falhas incidentais inconclusivas |
| M07 | 73/100 bloqueios focais, 3 indiretos, 20 lacunas, 4 limitações do ensaio | 76/100 válidos liberados no ponto e 24 pendentes, sem falso bloqueio observado |
| M08 | 120/120 tentativas em lotes válidos, 18/20 contraprovas | Cópia idêntica e reexecução antiga. Verificação na CLI, sem medir persistência no mapa |
| M11 | 50/50 primeiras divergências, 9/10 inconclusivos explícitos | Um conflito sem decisão explícita. Zero afirmações de causa |

Os 290 manifestos sintéticos de diagnóstico consumiram 44,774 s.
Os 200 casos do controle automático consumiram 4,659 s. Os hashes dos
planos congelados são `fba9848f5d9260b069a97fc9d53995aa62fedbc7d3fb00bec01c2ded74360c44`
e `a6299797f30651d4f00ae24ec256b0c825661e2129eb37e220b93223d3357435`.

### Repetição após ajuste

Nos mesmos 290 manifestos, M06 passou a 100/100 motivos específicos e
0/100 falsos positivos. M08 manteve as 120 tentativas e chegou a 20/20
contraprovas. Em M11 as 50 divergências permaneceram corretas. A leitura
original só reconhece 9/10 inconclusivos. A décima decisão está no novo
campo `unresolved`, que identifica o conflito sem atribuir evidência a
nenhum dos rastros. A execução levou 40,253 s. Os fontes do diagnóstico
ficaram estáveis enquanto outros arquivos do projeto mudavam. Esses casos
já eram conhecidos na correção e não constituem uma reserva independente.

### Ensaios posteriores

- M06, M08 e M11. Os 28 controles adicionais revelaram duas falhas relativas a tentativas pendentes. Após a correção, 318/318 chamadas terminaram e os 28 controles tiveram o resultado esperado. A segunda leitura considera explicitamente a saída de conflito acima.
- M07. Bloqueios com o motivo previsto avançaram de 73/100 para 81/100, 97/100 e 99/100 em quatro amostras diferentes. Na quarta, as 100 mudanças válidas passaram. A última contraprova foi recusada com um diagnóstico genérico. Depois de discriminar a revisão do teste, a repetição chegou a 100/100 focais, mantendo os outros 199 extratos iguais. A medição independente continua sendo 99/100.
- M08. Em dois rastros de API e 106 derivados sintéticos, o mapa conservou 108/108 tentativas. A primeira integração passou em 31/33 contraprovas. Havia aceite de histórico pendente no outro lado do contraste e de um texto alterado sem revisão da comparação. Após ajuste, a repetição ampliada passou em 45/45. Quatro projeções adicionais de tela usaram rastros sintéticos. O gate com revisão relê o par. O modo de catálogo normalizado continua confiando na entrada. A CLI não detecta alteração coordenada do parecer e do texto quando ambos mantêm o mesmo literal tipado e os mesmos identificadores.
- Encerramento dos executores. O ensaio com 27 verificações reproduziu duas aprovações prematuras na referência e conferiu 25 resultados da versão alterada no Cypress e no Playwright. A comparação passa a depender do resultado nativo final, inclusive quando um gancho de encerramento falha.

### M07 · Bloqueio e precisão do diagnóstico

| Bateria | Válidas liberadas | Inválidas barradas pelo motivo previsto | Leitura |
| --- | ---: | ---: | --- |
| 05 original | 93/100 | 93/100 | Contrato de identidade divergente em 14 entradas |
| 05 com contrato atualizado | 100/100 | 96/100 | Quatro mensagens genéricas |
| 05 repetida após ajuste | 100/100 | 100/100 | Mesmos casos |
| 06 original | 99/100 | 92/100 | Um par malformado e sete diagnósticos imprecisos |
| 06 repetida sem token | 94/100 | 99/100 | Cinco controles com revisão ficaram sem referência fixada |
| 06 com controle fixado | 99/100 | 99/100 | O par malformado continua no denominador |
| 06 generalização em nove domínios | 100/100 | 99/100 | Todas as negativas recusadas. Uma mensagem incorreta |
| 06 generalização repetida | 100/100 | 100/100 | Só o diagnóstico de uma organização diferente mudou |

A repetição 06 detectou uma alteração de código durante a primeira coleta e
foi isolada. As comparações acima usam as repetições com fontes estáveis.
O par 096 continha uma tentativa adicional no controle positivo. A correção
separada passou nos dois sentidos. Em uma nova amostra, a mudança isolada
de organização era atribuída a outro produto. A correção preservou as 199
outras decisões. As repetições não substituem a primeira leitura.

Na bateria 07, um novo avaliador usou 17 domínios e uma rubrica de
diagnóstico mais detalhada. Em 100 violações, houve 80 recusas pelo motivo
específico, 18 com explicação insuficiente, uma sob outra regra e uma
spec sem declarações enviada para revisão. O último caso passou no controle
estático sem obter aprovação de entrega. A recusa sob outra regra era uma
falha simples atestada, classificada como QA-25 pela auditoria e QA-27 pelo
gabarito. As 98 mudanças válidas verificáveis passaram. Duas entradas
positivas de API tinham um alvo incompatível no material de avaliação.
Amostra válida insuficiente para certificar o piso dos controles.

Na repetição de desenvolvimento, a validação passou a bloquear specs
vazias e grupos sem chamadas de registro. Funções personalizadas ainda
exigem confirmação de descoberta. As mensagens passaram a localizar o
campo de cabeçalho, o problema com o título ou caminho, a causa de uma
dispensa inválida, a inconsistência do comprovante e o alvo comparado
quando o efeito esperado não foi observado. As 100 negativas foram
recusadas, 99 com crédito pela rubrica congelada. A divergência entre
QA-25 e QA-27 permaneceu. Em um ensaio à parte, os dois controles de
API com alvo corrigido foram aceitos e as duas violações barradas.
Os 200 registros originais e os quatro adicionais permanecem separados.
A conferência final da implementação reproduziu as 204 decisões da
repetição, descontadas diferenças de tempo, diretório e número de processo.
O primeiro arranque durante a compilação foi interrompido antes de
invocar qualquer um dos casos.

### M07 · Nova avaliação independente

O oitavo ensaio reservou sete pares por regra e 15 regras. Da primeira
execução, 95 pares tinham instrumentos válidos. Sete pares de QA-27 tinham
campos extras no vínculo e três de QA-14 tratavam um escopo opcional
ambíguo. Permanecem nos resultados brutos. Uma amostra suplementar de
dez pares novos foi congelada antes de consultar a ferramenta. No recorte
consolidado de 105 pares aplicáveis não houve bloqueio indevido e as 105
violações receberam o diagnóstico esperado na etapa correta. A avaliação
usou rastros sintéticos e o modo normalizado do gate em QA-27. A promoção
com controle fixado foi exercitada separadamente nos pares com o mapa.

### M04 · Ensaio complementar de estabilidade

O ensaio isolado congelou regras completas, 40 operações em dez domínios
e cinco condições por operação. Foram 100 specs de API Playwright, 50 de
tela Playwright e 50 de Cypress. Cada spec completou as dez primeiras
execuções. As 2.000 comparações passaram, incluindo as 400 dos 40 casos
críticos, sem tentativas perdidas nem retries. Metade ocorreu com um
processo e metade com dois, variando a ordem. A duração de 19 min 6 s
incluiu cinco minutos de espera por memória. O protocolo e os bytes do
gerador conferiram no arquivo externo de reprodução. A bateria mede a
estabilidade com regras explícitas. Não substitui as séries ausentes das
campanhas geradas pela IA.

### Validação independente e integração

A campanha reservada de diagnóstico 04 usou 260 manifestos novos.
M06 identificou os 100 testes enfraquecidos pelo motivo esperado e
demonstrou as 100 provas fortes, sem falsas acusações. M11 localizou
50/50 divergências e reteve as dez conclusões sem evidência suficiente.
O primeiro carregador do Windows falhou antes da CLI. A rodada válida
usou o mesmo material com a referência do carregador corrigida. Não
houve mudança dos critérios. É um ensaio do diagnóstico de entradas
normalizadas, sem validar os exportadores externos.

Na primeira geração da rodada 02, o mapa conservou 190/190 tentativas de
95 pares emitidos. A contagem planejada continua 190/200. Os dez gates
da versão correta aceitaram as provas presentes e os dez da defeituosa
recusaram a entrega. Vinte contraprovas foram barradas. Ausências ficaram
fora do gate pareado, mas permanecem nas metas. A revisão usou um agente
independente e a chave de avaliação, sem assinatura de um QA.

Uma revisão de integração posterior separou o perfil da suíte do perfil
do produto e vinculou os componentes das duas versões à captura. No ensaio
sintético 03 do mapa, um único catálogo por entrega reuniu as duas camadas,
reconciliou 120/120 tentativas e barrou 32/32 contraprovas. A troca do
componente mantendo o mesmo rótulo invalidou a evidência. A identidade
declarada ainda depende do ambiente e do responsável pela revisão.

## Conferência anterior à escrita

A barreira executa duas verificações separadas. A primeira usa o exemplo
de aceite fornecido por quem conhece a regra. A segunda compara o efeito
medido na entrega de referência fixada na criação da suíte. O arquivo
gerado continua sendo um rascunho. Consulte o
[procedimento e os exemplos](../../docs/automacao-projeto.md).

| Estudo | O que foi medido | Resultado |
| --- | --- | --- |
| 01 · Reaplicação | 326 propostas com rastros da campanha 03 | 293 propostas corretas e 30 controles emitidos. As três propostas erradas de TR-08 foram para investigação e 33 contraprovas foram bloqueadas. |
| 02 · Controle | 24 casos novos em seis domínios, 120 capturas HTTP ou Chromium e 240 chamadas de geração | Com a versão correta, 24 legítimos emitidos e 24 regressivos retidos. Sem controle, ambos os grupos foram emitidos. 120 trocas ou ausências recusadas. |
| 03 · Escolha pela IA | 36 pedidos, seis sessões Sol high e revisão cega | Nenhum dos 18 vetados gerou arquivo. Ambas as suítes gravaram 15/18 legítimos com o valor esperado correto. |

O ensaio 01 conferiu as operações e os hashes antes de ajustar a revisão
da captura em cópias de rastros anteriores. Ele não recupera as quatro
perdas da rodada 03. Em 02, as propostas e aprovações foram simuladas.
Usando a entrega errada como controle, o gerador emitiu 23 das 24
expectativas equivocadas. No caso restante o simulador ainda produzia
o resultado correto. Uma repetição em cópia corrigida reproduziu o risco
em 24/24, preservando o registro da primeira tentativa.

Em 03, a decisão inicial coincidiu com a chave em 32/36 pedidos e a
revisão em 31/36. As três retenções envolveram interpretações alternativas
sobre ocupação mínima de caixas, completude de duas listas e revogação de
confirmação. A leitura posterior sem esses casos resulta em 15/15. O
denominador original continua 18. Quatro de seis sondas divergentes
chegaram à chamada de geração. O controle reteve todas as quatro e a
suíte livre emitiu as quatro. Os dois braços recusaram a repetição do
mesmo ID. Foram 89.769 tokens brutos. Duas falhas de preparação antecederam
a geração, sem repetição das sessões. A medição usou lotes sintéticos e
verificou arquivos e asserções. Os três estudos avaliam geração e retenção,
sem nova prova nativa de detecção de regressões.

Na reaplicação 04, o modo `reviewed` exigiu o exemplo externo antes de
escrever. As 360 chamadas, distribuídas em 15 condições de 24 casos,
seguiram o protocolo. Nenhuma recusa alterou os projetos. A primeira
tentativa perdeu 16 chamadas durante uma compilação concorrente. A
segunda também encontrou uma compilação em andamento. A terceira usou
uma cópia isolada e verificou as entradas e a CLI antes e depois.
O estudo reutilizou 72 capturas anteriores e simulou os exemplos
independentes. Não houve novas execuções de navegador nessa etapa.

| Proposta | Exemplo de aceite | Entrega escolhida | Resultado |
| --- | --- | --- | --- |
| Correta | Correto | Correta | 24/24 rascunhos emitidos |
| Errada | Correto | Errada | 24/24 pedidos de esclarecimento |
| Correta | Correto | Errada | 24/24 investigações |
| Errada | Errado | Errada | 24/24 rascunhos incorretos emitidos |

O último resultado é uma limitação confirmada da comparação. Identidade
de entrega, tipo e hash preservam o vínculo com a evidência apresentada.
Não garantem que o exemplo e a entrega atendem à intenção do produto.

Em sessão adicional da candidata 04, os 20 pedidos com fontes ausentes
ou conflitantes ficaram em esclarecimento e os dez pedidos válidos
misturados tiveram decisão e valor exatos. Foram 9.291 tokens de entrada,
1.335 de saída e 33,017 segundos. O resultado mede a triagem textual.

## M09 · Atualização de ferramentas locais

| Suíte pública | Revisão da cópia | Cenários finais |
| --- | --- | ---: |
| [Kitchen Sink](https://github.com/cypress-io/cypress-example-kitchensink) | `fecae26b0d8e22c4326e95a4dc32fd2c4778e8ab` | 26/26 |
| [TodoMVC](https://github.com/AvramenkoDmitry/playwright-ui-tests) | `2fae94082757a39c7b394e3119898974844a00ba` | 26/26 |
| [JSONPlaceholder](https://github.com/fernandamscabral/playwright-api-tests-jsonplaceholder) | `e188c10d64fecd4ec26af07ca328426ee9beec57` | 26/26 |
| [Restful Booker](https://github.com/adamkelm/playwright-restful-booker-test) | `a35053df1c0f5400415e5eb859313128afd97454` | 26/26 |

O primeiro ensaio passou em 26/80. Houve incompatibilidade de módulos em
CommonJS, indisponibilidade temporária da compilação e cenários dependentes
de etapas anteriores. Após isolar o tipo de módulo dentro de tools/core,
uma rodada chegou a 80/80 com edição paralela fora do atualizador. A
repetição final `run-6je2Fj` fixou toda a implementação e passou em 80/80.
Duas transições em duas cópias por suíte totalizaram 16 promoções. Oito
interrupções foram recuperadas. A avaliação comparou os bytes da origem e
das cópias, com 84 verificações locais de lint e extensões e 200 decisões
de schema. Não executou os testes ou serviços públicos originais.

A bateria ampliada incluiu aprovação vinculada ao relatório TAP. Passou
em 104/104 cenários. Na primeira coleta houve edição paralela de um
modelo de criação. A repetição `run-haMxxt` utilizou uma cópia congelada.
Os 21.273 arquivos da candidata permaneceram idênticos no início e no fim,
incluindo dependências e artefatos compilados. Cada suíte passou em 26/26.
A verificação engloba 16 promoções, oito recuperações e 48 provas TAP.
A cobertura refere-se à atualização local e às extensões de ensaio.

Em três suítes locais geradas, o ensaio de atualização executou um caso
real por perfil e 5/5 verificações TAP em cada uma. A atualização de 1.0.0
para 1.2.0 funcionou nos três perfis e a reaplicação não mudou arquivos.
A presença de dois elementos de resultado no Cypress interrompeu a prova.
A preparação inicial usou raiz inválida. Na execução válida houve mudança
concorrente de fim de linha no gerador e de diagnóstico do vínculo,
registradas na conferência dos hashes do ensaio.

## Coleta de M01

Na rodada 04, o sorteio anterior à geração definiu ao menos 135 pacotes
para dupla revisão. As sete ausências da biblioteca foram preservadas.
Cada campanha reservou 300 oportunidades de geração e 13 entregas do
núcleo. Na campanha 02 havia material para 298/313 pacotes e 106 duplas
de revisão previstas. Na 03, 309/313 pacotes foram entregues. O sorteio
inicial previa 113 duplas. A inclusão dos três incidentes de interpretação,
um já sorteado, elevou a revisão dupla para 115 pacotes. Todos os
incidentes permanecem em apuração humana. Os pacotes portáteis contêm os
formulários sem respostas e somente os arquivos da respectiva avaliação.
A primeira coleta recuperou os bytes do núcleo conforme os hashes do
plano. A segunda usou a cópia congelada antes da geração. Esses resultados
não atribuem uma nota de estilo nem certificam o núcleo alterado depois.

## Pendências

A revisão humana de código e a comprovação integral das metas permanecem
abertas conforme as [metas](../../docs/automacao-criterios.md).
M10 e M12 aguardam dois QAs. O kit externo v2 contém 20 tarefas de
documentação e 30 pares de produtividade com casos A e B, metade de cada
camada. A ordem alterna os métodos e o revisor recebe um código opaco.
Os limites propostos de 15 a 22 minutos exigem confirmação antes de fixar
o plano. Os oito testes do kit e a conferência dos 11 arquivos do ZIP não
atribuem crédito de participação humana. Campos em branco seguem pendentes.
