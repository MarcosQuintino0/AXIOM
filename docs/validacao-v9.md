# Descoberta de defeitos funcionais · V9

Nos dias 12 e 13 de dezembro de 2026, comparamos versões da skill em exploração aberta. As sessões usaram dados sintéticos em laboratório local e as aplicações ficaram em somente leitura. Os detalhes dos sistemas reservados ficam na área de avaliação, separados das instruções da skill.

## Versão instalada após a rodada 52

A versão instalada mantém a estratégia de descoberta da 24 e a melhoria de leitura da 39.2. Após a avaliação, incorporamos apenas a correção técnica 43.1. Ela impede que um objeto literal pareça uma referência a uma observação e que uma comparação com alvo de tela ou espera inválida vire pista de defeito. Três dos quatro testes direcionados reproduziram problemas antes da correção. Os quatro passaram depois. Os 147 testes selecionados da versão instalada passaram. Três arquivos de teste que criam commits temporários ficaram de fora. A comparação em 292 execuções gravadas da rodada 42, incluindo repetições, preservou as 119 comparações pendentes que podiam ser recalculadas. Não havia alertas de status nessa amostra. A correção foi comprovada com casos sintéticos específicos. Ainda não medimos ganho na descoberta de defeitos. As orientações experimentais e o índice da 43 continuam fora da versão instalada.

## Rodada 52 · Que informação precisa sobreviver à próxima ação?

Nas cinco investigações que perderam o defeito de equipamentos, os agentes chegaram perto da sequência necessária. A 52 muda a pergunta inicial. Ela pede distinguir o valor atual, o acumulado e o registro do passado, conforme o contrato. O investigador escolhe dois eventos em que confiar apenas no último daria uma previsão errada. Essa alternativa foi preparada separadamente da 51.1.

### Teste de entrega da instrução

| Missão | Caracteres com a 43.1 | Caracteres com a 52 | Acréscimo |
| --- | --- | --- | --- |
| Exploração aberta | 6709 | 6790 | 81 |
| Com sintoma | 6816 | 6897 | 81 |

Dos 102 arquivos comparados, mudaram apenas a skill e o início rápido. A leitura da instrução preservou as duas missões, seus limites e o foco inicial no sintoma quando informado. Nenhum ensaio de produto foi feito nessa conferência. O efeito sobre a descoberta continua em aberto.

As versões 51.1 e 52 permanecem no laboratório. A primeira intervém após uma observação verificada e a segunda atua na escolha dos dados antes da execução. O objetivo da próxima comparação é distinguir essas duas contribuições em outros sistemas, inclusive onde não há histórico a preservar.

## Rodada 51 · Qual decisão depende de um resultado que já conferimos?

A versão experimental 51.1 usa uma comparação que passou e pergunta quem consome aquele resultado. Propõe prever quando usar um valor antigo ou padrão mudaria a próxima decisão e escolher um controle. A pergunta teria aparecido em 36 das 59 investigações que pudemos reconstituir. Ainda falta medir se ela ajuda a encontrar mais defeitos.

### Como começam as investigações

| Rodada | Sessões | Riscos iniciais | Prioridade alta | Altos tentados | Altos verificados | Escolha inclui o primeiro alto |
| --- | --- | --- | --- | --- | --- | --- |
| 32 | 36 | 180 | 149 | 148 | 144 | 26 |
| 42 | 34 | 214 | 163 | 162 | 154 | 29 |
| 50 | 24 | 118 | 89 | 87 | 84 | 19 |

Em todas as 94 sessões, o plano inicial trouxe pelo menos dois riscos empatados na prioridade alta. Uma verificação significa que o investigador vinculou ao risco pelo menos uma asserção de comportamento alcançada. Isso não garante que cobriu todas as condições relevantes. Repetições de confirmação ficam de fora.

### O que muda depois do primeiro teste

| Rodada | Ensaios seguintes | Escolha explícita | Risco recém-criado | Adiamento sem prova | Algum adiado verificado depois |
| --- | --- | --- | --- | --- | --- |
| 32 | 144 | 141 | 14 | 49 | 35 |
| 42 | 240 | 235 | 10 | 77 | 74 |
| 50 | 96 | 94 | 13 | 40 | 24 |

A escolha explícita liga o ensaio à revisão anterior e indica uma alternativa considerada. Um risco recém-criado foi registrado após o fim do ensaio anterior e escolhido em seguida. Um adiamento sem prova indica pelo menos uma alternativa ainda sem verificação, deixada fora do ensaio atual. Mudar os dados ou a expectativa dentro do mesmo risco também pode ser uma adaptação.

### Quais ensaios sustentaram os relatos confirmados

| Rodada | Só riscos iniciais | Apenas posteriores | Mistura | Sem vínculo | Relatos em ensaios com risco posterior |
| --- | --- | --- | --- | --- | --- |
| 32 | 23 em 160 | 0 em 15 | 0 em 5 | 0 em 0 | 0 |
| 42 | 151 em 229 | 16 em 24 | 18 em 20 | 0 em 1 | 34 |
| 50 | 14 em 104 | 0 em 10 | 1 em 6 | 0 em 0 | 1 |

Cada célula mostra relatos aceitos em ensaios. Um ensaio pode demonstrar vários problemas. Na 42, quatro dos 44 defeitos distintos apareceram exclusivamente em ensaios com pelo menos um risco adicionado depois do início. Entre eles houve uma edição perdida quando outra ação atualizou a tela. Não sabemos se a ideia teria surgido sem esse registro.

### Até onde chega a nova pergunta

| Rodada | Sessões analisáveis | Execuções | Com verificação e sucesso | Orientação 51 | Orientação 51.1 | Caracteres extras 51.1 |
| --- | --- | --- | --- | --- | --- | --- |
| 32 | 21/36 | 105 | 66 | 14 | 14 | 1120 |
| 42 | 14/34 | 125 | 18 | 1 | 1 | 80 |
| 50 | 24/24 | 120 | 64 | 21 | 21 | 1680 |

A simulação refez as decisões disponíveis em cada momento. Das rodadas 32 e 42 retiramos 35 sessões com planos alterados, pois os registros antigos não preservam as operações declaradas em cada atualização. Na 50 recuperamos os planos pelos pedidos gravados e conferimos a estratégia original contra as 120 respostas. O total de execuções inclui repetições, que não geram novas dicas. O custo textual adicional é de 80 caracteres por indicação em vez de 129. Caracteres não medem tokens nem tempo.

### Três indicações apontavam apenas para a resposta técnica

| Rodada | Sessão | Ensaio e passo na 51 | Na 51.1 |
| --- | --- | --- | --- |
| 32 | 7456cdeb7a | E2 / 14 | E2 / 13 |
| 50 | 10160287f1 | E2 / 13 | E2 / 10 |
| 50 | 26cd1d7ae2 | E2 / 12 | E3 / 18 |

Uma recusa pode ser correta e ainda deixar em aberto o efeito sobre o recurso. A 51.1 prefere uma verificação de efeito disponível. Sem ela, aguarda outro ensaio. Passaram os seis testes da mudança e os sete testes de adaptação já existentes. O cliente manteve a dica limitada a uma por sessão, sem operação adicional e sem substituir instruções de recuperação e confirmação nos casos avaliados.

Uma aprovação pode ser só uma pré-condição. O investigador precisa confirmar pelo contrato qual decisão vale a pena testar. A baixa exposição na rodada 42 e a retirada de sessões limitam a projeção. A 51.1 continua separada da instalação até avaliação prospectiva.

## Rodada 50 · Uma edição muda o resultado da próxima ação?

Em quatro sistemas novos de desenvolvimento, a instalada 43.1 encontrou quatro defeitos distintos e a proposta 47.1 encontrou três. A instalada acertou 7 de 9 oportunidades com alvo e a proposta acertou 6. A orientação experimental não chegou a nenhuma das doze sessões que poderiam recebê-la. A diferença de descoberta pode refletir as escolhas dos investigadores. Mantivemos a 43.1.

### O que as versões encontraram

| Versão | Defeitos distintos | Alvos encontrados | Detecção | Estabilidade | Adicionais distintos |
| --- | --- | --- | --- | --- | --- |
| Instalada 43.1 | 4 | 3/3 (100%) | 7/9 (77,78%) | 2/3 (66,67%) | 1 |
| Proposta 47.1 | 3 | 2/3 (66,67%) | 6/9 (66,67%) | 2/3 (66,67%) | 1 |

Foram três investigações independentes por versão em cada um dos quatro sistemas, sem acesso ao código. Os doze pares tiveram mesma missão, dados, acesso e limites de cinco ensaios, 80 passos e 15 minutos. Alternamos a ordem. Cada investigador GPT-6.2 Sol High começou sem contexto anterior. O laboratório reexecutou os testes nas duas variantes. Avaliadores GPT-6.2 Sol XHigh receberam pares anônimos e outros revisores agruparam relatos do mesmo problema por sistema. Repetições só contam uma vez no total de defeitos distintos.

### Onde apareceram as diferenças

| Sistema | Acertos 43.1 | Acertos 47.1 | Distintos 43.1 | Distintos 47.1 | Diferença sem o sistema |
| --- | --- | --- | --- | --- | --- |
| Produção editorial | 3/3 (100%) | 3/3 (100%) | 1 | 1 | -1 |
| Equipamentos de eventos | 1/3 (33,33%) | 0/3 (0%) | 1 | 1 | -1 |
| Coleta de recicláveis | 3/3 (100%) | 3/3 (100%) | 1 | 1 | -1 |
| Campeonato • controle | Controle | Controle | 1 | 0 | 0 |

A proposta encontrou mais defeitos distintos em 1 pares, menos em 2 e empatou em 9. Ao remover um par por vez, a diferença total variou de -2 a 0. Ao retirar os grupos com classificações divergentes restaram 4 defeitos na instalada e 3 na proposta. Retirando o campeonato, as duas versões ficaram com três defeitos distintos. Na proposta um achado adicional em equipamentos compensou a perda de um alvo conhecido na contagem de distintos. Isso não recupera a detecção do alvo.

### Qualidade dos relatos

| Versão | Confirmados | Refutados | Inconclusivos | Duplicatas | Precisão | Reprodução |
| --- | --- | --- | --- | --- | --- | --- |
| Instalada 43.1 | 8 | 0 | 0/8 (0%) | 0 | 100% | 100% |
| Proposta 47.1 | 7 | 0 | 0/7 (0%) | 0 | 100% | 100% |

Excluímos duplicatas para calcular as taxas. A precisão considera confirmados e refutados. A reprodução inclui também inconclusivos no denominador. No controle a instalada teve 0 relatos refutados e a proposta teve 0. Na proposta, o detalhe da última solicitação escolhida deixou de aparecer quando uma consulta anterior demorou. A prova não identifica qual detalhe ficou por último. Na instalada, uma falha ao consultar o grupo B do campeonato deixou disponível um jogo do grupo A para edição. Salvar alterou de fato a agenda de A. A versão de controle não tinha a falha escolhida pelo autor, mas continha esse defeito adicional.

### O que passou despercebido

| Regra | 43.1 | 47.1 | O que se verificou |
| --- | --- | --- | --- |
| Produção editorial | 3 de 3 | 3 de 3 | Trocar o revisor também mudava o nome no parecer anterior. |
| Total de caixas na coleta | 3 de 3 | 3 de 3 | Sete volumes de vidro apareciam com uma caixa quando eram necessárias duas. |
| Equipamentos, par a | Perdeu | Perdeu | A segunda devolução também incluía uma avaria. |
| Equipamentos, par b | Perdeu | Perdeu | Os dois testes voltaram a somar avarias. O caso sem nova avaria ficou de fora. |
| Equipamentos, par c | Acertou | Perdeu | A instalada devolveu uma peça em bom estado após duas avarias. A proposta testou a devolução sem avarias partindo de zero. |

No caso decisivo, o histórico mostrava duas avarias. A devolução de uma peça boa zerou esse total. A releitura na versão corrigida manteve as duas. Em cinco oportunidades o investigador verificou uma condição próxima, sem combinar histórico positivo e contribuição seguinte nula. Não sabemos por que cada agente deixou essa alternativa de fora.

### Quando a orientação chegou ao investigador

| Versão | Plano com fluxo | Mantém etapa | Ligação com saída | Dica nova recebida | Outra dica de rota |
| --- | --- | --- | --- | --- | --- |
| Instalada 43.1 | 9/12 (75%) | 8/12 (66,67%) | 2/12 (16,67%) | 0/12 (0%) | 0/12 (0%) |
| Proposta 47.1 | 7/12 (58,33%) | 2/12 (16,67%) | 0/12 (0%) | 0/12 (0%) | 0/12 (0%) |

A proposta procura uma ação que mantém a mesma etapa do processo e outra que começa nessa etapa e leva a uma diferente. A ferramenta precisa dos dois movimentos declarados com nomes de estado compatíveis. Conferimos as respostas devolvidas ao investigador. O registro de entrega não demonstra que ele seguiu a dica. Nos planos iniciais da proposta, seis sessões não tinham fluxos estruturados. Quatro tinham fluxos sem uma ação que mantivesse o estado e duas tinham essa ação sem uma saída compatível. Nenhuma atualização posterior completou a ligação. Na instalada, dois planos tinham essa combinação. A instalação não incluía a nova orientação.

### O que o investigador realmente fez

| Versão | Já planejado | Sequência verificada | Com controle | Outro efeito | Discordância na sequência |
| --- | --- | --- | --- | --- | --- |
| Instalada 43.1 | 10/12 (83,33%) | 12/12 (100%) | 6/12 (50%) | 11/12 (91,67%) | 2/12 (16,67%) |
| Proposta 47.1 | 5/12 (41,67%) | 12/12 (100%) | 7/12 (58,33%) | 12/12 (100%) | 1/12 (8,33%) |

Dois leitores independentes por sistema receberam a intenção inicial e as ações executadas, com a estratégia e o gabarito ocultos. Contamos a sequência se ambos viram uma ação intermediária sem mudança de etapa seguida de uma decisão verificada sobre o mesmo recurso. O controle exige comparar com um caminho equivalente sem a intervenção. Cada coluna exige concordância sobre a condição correspondente. As colunas podem se sobrepor. Houve uma sequência em cada sessão, mesmo sem entrega da nova sugestão. Os dois leitores reconheceram controles comparáveis em 13 das 24 sessões. Percorrer o fluxo ainda deixa em aberto qual combinação distingue uma regra válida de uma falha.

### Tempo e tokens por atividade

| Grupo | Total | Cache | Entrada nova | Saída | Tempo somado | Distintos por milhão |
| --- | --- | --- | --- | --- | --- | --- |
| Instalada 43.1 | 7.731.752 | 7.143.296 | 496.573 | 91.883 | 39,24 min | 0,52 |
| Proposta 47.1 | 7.539.344 | 6.919.552 | 533.040 | 86.752 | 37,64 min | 0,4 |
| Autoria e revisão das aplicações | 1.359.109 | 1.142.912 | 153.406 | 62.791 | 22,11 min | — |
| Pareceres e agrupamento | 4.156.550 | 3.714.560 | 408.100 | 33.890 | 14,71 min | — |
| Leitura das sequências | 3.312.850 | 2.862.720 | 403.183 | 46.947 | 18,14 min | — |
| Reserva e conferência inicial | 4.309.011 | 3.956.736 | 250.243 | 102.032 | 36,48 min | — |

O indicador por milhão usa apenas os tokens dos investigadores, incluindo cache. Os tempos somam sessões que podem ter ocorrido em paralelo. A tabela separa o trabalho dos agentes de apoio. Exclui coordenação e processamento local sem modelo.

### Execução e falhas técnicas

| Versão | Ensaios | Passos | Erros de execução | Erros de repetição | Asserções puladas | Comandos com erro |
| --- | --- | --- | --- | --- | --- | --- |
| Instalada 43.1 | 60 | 960 | 8 | 16 | 60 | 10 |
| Proposta 47.1 | 60 | 960 | 12 | 24 | 81 | 9 |

As quatro aplicações passaram por 108 verificações prévias, com testes das variantes e da abertura e recarga da interface. Na preparação, o validador tinha recusado nomes locais usados para interpretar endereços. Corrigimos a verificação de QA e preservamos os arquivos dos produtos. Houve 20 ensaios com erro técnico em 18 sessões. Dezesseis esgotaram o tempo de execução, dois aguardavam condições de rede simuladas, um excedeu o tempo no elemento da tela e outro usou um seletor ambíguo. Esses 20 ensaios voltaram a apresentar erro nas duas variantes. Os 15 relatos confirmados têm comprovação em outros ensaios. O orçamento inteiro de passos planejados foi usado. Passos interrompidos não demonstram cobertura.

### Quanto falta para uma avaliação em sistemas reservados

| Etapa | Famílias candidatas | Controles |
| --- | --- | --- |
| Base antes da conferência | 98 | 14 |
| Base após separação de dúvidas e coincidências | 85 | 10 |
| Novas candidatas restantes | 3 | 0 |
| Saldo preliminar | 88 | 10 |

Dois revisores separados examinaram 2.181 pares cada, incluindo os casos e manuais usados no desenvolvimento. Houve sinais em 38 pares e divergência em 22. Na dúvida, retiramos o caso da contagem. A triagem não inclui ainda todas as tentativas dos investigadores. A meta de 100 famílias requer pelo menos mais 12, além de qualificação por gravidade, independência e revisão das exposições. O conjunto reservado permanece fechado para o desenvolvimento.

O critério de promoção exigia mais defeitos distintos e manutenção da detecção exata. Nenhum dos dois foi atendido. Conferir a decisão seguinte com base numa observação já disponível foi a alternativa avaliada na 51. Os três alvos desta rodada foram classificados como médios. A meta de defeitos críticos segue sem medição nesta amostra.

Essa comparação isolou uma mudança entre duas versões em exploração aberta. Não mede detecção histórica, desempenho em missões com sintoma nem transferência para sistemas reservados. Os resultados de prompt simples e versão inicial das rodadas anteriores usam tarefas diferentes. A excelência continua sem comprovação.

## Rodada 49 · Como preservar uma hipótese quando a chamada é recusada?

O protótipo 49 pede uma verificação pequena quando muitas previsões dependem de uma chamada incerta. Depois de uma tabela de cálculos, ele identifica linhas sem o campo previsto e pede que o investigador confira a recusa. A primeira versão da dica falhou em um teste com o cliente real. Corrigimos esse erro e confirmamos que nenhuma chamada extra foi disparada. A versão instalada continua sendo a 43.1.

### Projeção em 106 sessões de desenvolvimento

| Campanha | Sessões | Ensaios | Tabelas compatíveis | Avisos iniciais | Avisos corrigidos | Sessões com aviso |
| --- | --- | --- | --- | --- | --- | --- |
| Campanhas anteriores | 72 | 360 | 84 | 2 | 3 | 3 |
| Rodada 42 | 34 | 292 | 16 | 2 | 5 | 4 |

Os arquivos selados permitiram reconstituir 652 ensaios. Em 100 deles a estrutura correspondia à gerada por samples. A declaração original de que eram cálculos sem efeito colateral não pode ser deduzida só pela forma do plano. A dica poderia aparecer em oito ensaios de sete sessões. A projeção não demonstra que a hipótese seria retomada ou que o investigador encontraria mais defeitos.

### Por que o teste de integração foi decisivo

| Etapa | Resultado |
| --- | --- |
| Preparação | A primeira execução local falhou por falta do Playwright na cópia. Reutilizamos as dependências locais congeladas. |
| Contagem | A versão inicial do teste incluía a abertura da página. Passamos a contar apenas as chamadas de cálculo e a conferir endereço e método. |
| Cliente real | O cliente registrou erro de leitura do campo ausente. A primeira versão só reconhecia uma comparação frustrada e não dava a dica. |
| Correção | O protótipo vincula o erro de asserção à linha que não recebeu o campo. Os sete testes passaram, incluindo a execução com duas chamadas de cálculo e nenhuma repetição. |

A dica é opcional e só se aplica à exploração com tabela de cálculos independentes, campos ausentes em pelo menos duas recusas 400 ou 422 e orçamento restante. Um campo presente com valor nulo não é ausência. A mensagem não classifica uma recusa como defeito. Falta medir adoção e descoberta em novas avaliações cegas, incluindo recusas corretas de negócio e casos em que a hipótese realmente se perdeu.



## Rodada 48 · Duas boas hipóteses ficaram escondidas por uma chamada incompatível

Dois testes da mesma investigação da proposta 46 anteciparam problemas reais com a precisão e a ausência de valores. A chamada original foi recusada. Ao mudar apenas a forma de iniciar o cálculo e manter os dados e as previsões, os defeitos apareceram. A revisão independente confirmou os dois. Esta foi uma intervenção posterior do operador. A pontuação cega da 46 permanece igual.

### O que mudou ao executar as mesmas previsões

| Estratégia de origem | Entradas ajustadas | Respostas válidas nas corrigidas | Previsões corretas | Diferenças | Alvos confirmados após o ajuste |
| --- | --- | --- | --- | --- | --- |
| Prompt simples | 22 | 66 | 46 | 0 | 0 |
| Inicial | 26 | 78 | 51 | 0 | 0 |
| Instalada 43.1 | 0 | 0 | 0 | 0 | 0 |
| Proposta 46 | 24 | 72 | 58 | 2 | 2 |

A conferência inicial esperava 37 pares por erro de soma. A validação automática interrompeu a preparação antes do teste. A recontagem deu 36 pares, ou 72 entradas. Nenhuma entrada foi removida. As 72 foram executadas em três versões afetadas e três corrigidas, duas vezes, totalizando 864 chamadas em 4,23 segundos. A instalada não usou esse formato incorreto. O zero nessa linha indica que não havia chamada para ajustar.

### O que os dois testes revelaram

| Regra | Controle nas duas versões | Versão afetada | Versão corrigida |
| --- | --- | --- | --- |
| Ao somar 201 milissegundos e um décimo de segundo, exportar 301 milissegundos | PT0.201S sem a parcela adicional | PT0.30100000000000005S | PT0.301S |
| Ao ler dois minutos sem segundos, reconhecer zero segundo | 1 segundo em PT2M1S | null para PT2M | 0 para PT2M |

Os valores de referência e a diferença esperada já estavam nas entregas. O operador moveu a criação da duração da sequência de ações para o início da chamada, preservando os argumentos e os passos seguintes. As duas provas vieram de uma única sessão de desenvolvimento. Não demonstram que a skill corrigiria a chamada sozinha. As outras 61 previsões divergentes na versão corrigida precisam de análise antes de qualquer conclusão.

### Custos adicionais e separação da reserva

| Etapa | Cache | Entrada nova | Saída | Tokens | Segundos somados |
| --- | --- | --- | --- | --- | --- |
| Revisão dos efeitos | 88.064 | 4.955 | 946 | 93.965 | 26,11 |
| Curadoria e duas revisões da reserva | 942.208 | 63.035 | 18.469 | 1.023.712 | 420,93 |

Os custos dos testes originais estão na rodada 46. Esta tabela inclui os novos agentes, sem o coordenador. A revisão privada adicional examinou as sete famílias aplicáveis às entradas corrigidas. Uma nova dúvida foi para quarentena, sem exclusões duplicadas. Ao fim da rodada, restam 98 famílias candidatas, 52 em sistemas separados e 46 em sistemas já exercitados, além de 14 controles. Faltam pelo menos duas famílias para atingir o mínimo, antes da conferência de gravidade, independência e reprodução. Não usamos casos reservados como exemplos da skill.



## Rodada 47 · Quando o estado mantém o mesmo nome

Um pedido pode continuar programado depois de uma edição. A próxima ação deve considerar a quantidade certa. O protótipo 47.1 pergunta o que precisa mudar e o que deve permanecer igual ao comparar o mesmo fluxo com e sem a edição. Na reconstrução de 70 sessões, a pergunta apareceria no planejamento de oito investigações em três aplicações. Não medimos ainda quantos defeitos adicionais seriam descobertos.

### Reconstituição das orientações

| Orientação | Iniciais | Após executar | Total com consultas | Sessões |
| --- | --- | --- | --- | --- |
| Voltas e atalhos preservados | 2 | 3 | 7 | 2 |
| Nova pergunta na 47 | 8 | 18 | 26 | 8 |
| Nova pergunta na 47.1 | 8 | 0 | 8 | 8 |

A versão instalada já procura voltas e atalhos. O protótipo acrescenta uma opção quando não existe rota anterior ou confirmação prioritária. A 47 repetiria a mesma pergunta 18 vezes depois dos testes. A 47.1 registra os identificadores dos riscos já sugeridos. A pergunta permanece disponível quando solicitada. As sete sugestões anteriores foram preservadas.

### Em quais aplicações a pergunta teria aparecido?

| Campanha e aplicação | Sessões | Com fluxos | Eventos sem troca de estado | Sessões com nova dica |
| --- | --- | --- | --- | --- |
| 32 · D1 | 9 | 6 | 7 | 2 |
| 32 · D4 | 9 | 8 | 5 | 3 |
| 32 · D3 | 9 | 8 | 0 | 0 |
| 32 · D2 | 9 | 8 | 3 | 3 |
| 42 · D4 | 9 | 8 | 3 | 0 |
| 42 · D3 | 9 | 9 | 7 | 0 |
| 42 · D2 | 7 | 0 | 0 | 0 |
| 42 · D1 | 9 | 0 | 0 | 0 |

Das 70 sessões seladas, 47 tinham fluxos declarados. Em 168 eventos havia 25 que mantinham o nome do estado. O protótipo exige ligação com uma segunda ação. O benefício potencial ficou concentrado em uma campanha. Os 17 testes técnicos passaram. O tempo restante foi aproximado pelos registros da sessão. Inferir que os estados são equivalentes pelo nome seria incorreto. A regra e os efeitos precisam ser verificados em cada aplicação.



## Rodada 46 · Quais testes revelaram regressões reais?

Na primeira escolha de testes, a instalada revelou 3 das 19 famílias históricas e a proposta revelou 1. Em 57 oportunidades por estratégia, a proposta teve 2 ganhos, 3 perdas e 52 empates frente à instalada. A proposta não atingiu todas as condições para ampliar a avaliação. A versão instalada continua sendo a 43.1.

### Capacidade de revelar defeitos históricos

| Estratégia | Famílias de 19 | Perdidas | Acertos de 57 | Taxa | Estáveis de 19 |
| --- | --- | --- | --- | --- | --- |
| Prompt simples | 3 | 16 | 4 | 7,02% | 0 |
| Skill inicial | 2 | 17 | 3 | 5,26% | 0 |
| Instalada 43.1 | 3 | 16 | 3 | 5,26% | 0 |
| Proposta 46 | 1 | 18 | 2 | 3,51% | 0 |

Cada família foi oferecida três vezes. Uma família estável foi encontrada nas três. O investigador registrou previsões antes de ver o sistema. Um acerto exige que os testes executados revelem a regressão com controle, repetição consistente e revisão independente. A mesma seleção foi aplicada a várias revisões. Os resultados são relacionados e medem a escolha inicial, sem adaptação.

### Onde houve mudança

| Contrato | Oportunidades | Prompt simples | Skill inicial | Instalada 43.1 | Proposta 46 |
| --- | --- | --- | --- | --- | --- |
| Dados cadastrais | 18 | 2 | 0 | 1 | 0 |
| Formulários | 15 | 0 | 0 | 0 | 0 |
| Durações | 9 | 1 | 1 | 1 | 2 |
| Datas e intervalos | 15 | 1 | 2 | 1 | 0 |

Os dois primeiros contratos são do Validator.js. Os demais são do Day.js e do Luxon. A proposta ganhou em 1 dos três sistemas. Todos são conhecidos. Cinco famílias com contratos únicos ficaram de fora porque o estudo usa a mesma missão em várias revisões.

### As 19 regras, com até três acertos por estratégia

| Regra histórica em desenvolvimento | Prompt simples | Skill inicial | Instalada 43.1 | Proposta 46 | Resultado da 46 por tentativa |
| --- | --- | --- | --- | --- | --- |
| Uma vírgula inicial é inválida na inscrição fiscal dominicana. | 0 | 0 | 0 | 0 | outra região / outra região / outra região |
| O formato recente de passaporte americano utiliza prefixo de letra. | 2 | 0 | 1 | 0 | outra região / outra região / outra região |
| Reconhece a faixa móvel 95 em Chipre. | 0 | 0 | 0 | 0 | outra região / outra região / outra região |
| Reconhece a faixa móvel 62 na forma internacional da Albânia. | 0 | 0 | 0 | 0 | outra região / outra região / outra região |
| Uma inscrição do Cazaquistão exige doze algarismos. | 0 | 0 | 0 | 0 | outra região / outra região / outra região |
| Um código postal da Bielorrússia deve ocupar o campo todo. | 0 | 0 | 0 | 0 | outra região / outra região / outra região |
| Uma opacidade decimal entre zero e um pode ter mais de duas casas. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / sem diferença |
| Os caracteres de um slug incluem letras minúsculas, algarismos e separadores previstos, inclusive em valores de um caractere. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / outra operação |
| Uma configuração nula mantém as opções padrão para a cor hexadecimal. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / sem diferença |
| Uma data incompleta retorna falso e permite processar os demais campos. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / sem diferença |
| O separador decimal sozinho não representa um número. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / sem diferença |
| A duração ISO de milissegundos inteiros preserva a precisão decimal sem resíduos da soma. | 0 | 0 | 0 | 0 | outra operação / outra operação / sem diferença |
| Somar uma duração com anos e meses segue o calendário, incluindo a variação da extensão do mês. | 1 | 1 | 1 | 2 | acerto / revisão / acerto |
| Componentes omitidos na importação de duração ISO formatam como zero. | 0 | 0 | 0 | 0 | outra operação / outra operação / sem diferença |
| A representação ISO de frações de um ano usa notação decimal, sem expoente. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / sem diferença |
| Um texto que não é um deslocamento numérico não cria um fuso fixo válido. | 0 | 0 | 0 | 0 | outra operação / outra operação / outra operação |
| A exportação de duração em ISO conserva algarismos ASCII inclusive quando a apresentação usa outro sistema de numeração. | 0 | 0 | 0 | 0 | sem diferença / sem diferença / sem diferença |
| O dia do extremo final não é contado quando o intervalo termina exatamente à meia-noite. | 1 | 2 | 1 | 0 | sem diferença / sem diferença / sem diferença |
| O cálculo do dia da semana considera a data real no calendário gregoriano proléptico. | 0 | 0 | 0 | 0 | sem diferença / outra operação / sem diferença |

Outra operação e outra região indicam ausência da operação inicial ou da combinação de operação e região usada no exemplo histórico. É uma pista de cobertura. Um caminho diferente também poderia expor o problema. Sem diferença indica que os valores e estados HTTP não mudaram entre as revisões. Não sabemos se o investigador cogitou e descartou a condição.

### O que impediu uma confirmação

| Observação por oportunidade | Prompt simples | Skill inicial | Instalada 43.1 | Proposta 46 |
| --- | --- | --- | --- | --- |
| outra operação | 9 | 7 | 5 | 9 |
| outra região | 16 | 18 | 17 | 18 |
| sem diferença | 24 | 25 | 29 | 27 |
| outra diferença | 0 | 2 | 1 | 0 |
| controle | 2 | 0 | 0 | 0 |
| revisão | 2 | 2 | 2 | 1 |
| acerto | 4 | 3 | 3 | 2 |

Outra diferença inclui mudanças que não deram uma prova estável com previsão confirmada. Controle significa que ao menos um teste antecipou a mudança, mas faltou controle válido no par. Revisão significa que o revisor não confirmou o nexo de nenhum par. Esses registros não permitem deduzir a intenção do investigador.

### Qualidade das entradas e dos controles

| Estratégia | Entradas escolhidas | Aplicações em revisões corrigidas | Erros de execução na corrigida | Previsão incorreta na corrigida | Instáveis | Acertos com dois valores válidos |
| --- | --- | --- | --- | --- | --- | --- |
| Prompt simples | 240 | 1.140 | 86 | 170 | 0 | 4 |
| Skill inicial | 240 | 1.140 | 98 | 160 | 0 | 3 |
| Instalada 43.1 | 240 | 1.140 | 30 | 139 | 0 | 3 |
| Proposta 46 | 240 | 1.140 | 102 | 98 | 0 | 2 |

As previsões incorretas contam apenas respostas de sucesso na revisão corrigida. Dos 21 pares enviados à revisão, 12 demonstraram o efeito histórico, 9 mostraram outro efeito, 0 foram inválidos e 0 ficaram em dúvida. Múltiplas demonstrações na mesma oportunidade contam uma vez. Uma rejeição funcional documentada pôde valer se o revisor confirmou a causa. Não houve envio de relatos espontâneos, por isso não se pode medir precisão, falsos positivos, duplicatas de relatos ou a taxa de inconclusivos da skill.

### Critérios definidos antes dos testes

| Condição | Resultado da comparação | Cumprida |
| --- | --- | --- |
| Ganho mínimo de três acertos | -1 | Não |
| Ganho de ao menos uma família | -2 | Não |
| Ganho em dois ou mais sistemas | 1 | Não |
| Sem perda de famílias estáveis | 0 | Sim |
| Sem aumento da taxa de respostas incompatíveis | 2,63% → 8,95% | Não |

Ao excluir, uma por vez, cada uma das 12 combinações de contrato e repetição, o saldo da proposta variou entre -2 e 0 acertos. Não é um intervalo de confiança. A triagem não autoriza promoção nem certifica excelência.

### Custo por etapa

| Etapa | Cache | Entrada nova | Saída | Tokens | Tempo somado | Famílias por milhão |
| --- | --- | --- | --- | --- | --- | --- |
| Prompt simples | 806.016 | 85.361 | 67.747 | 959.124 | 24 min | 3,13 |
| Skill inicial | 799.616 | 151.326 | 70.060 | 1.021.002 | 25 min | 1,96 |
| Instalada 43.1 | 828.800 | 98.694 | 67.055 | 994.549 | 23 min | 3,02 |
| Proposta 46 | 839.168 | 107.091 | 60.862 | 1.007.121 | 21 min | 0,99 |
| Revisão cega | 554.496 | 55.299 | 7.319 | 617.114 | 3 min | — |
| Revisão de efeitos adicionais | 145.664 | 13.142 | 4.992 | 163.798 | 2 min | — |
| Pesquisa e auditoria inicial | 9.062.784 | 371.189 | 80.310 | 9.514.283 | 31 min | — |
| Conferência adicional da reserva | 2.895.232 | 197.341 | 25.179 | 3.117.752 | 10 min | — |

Os 48 investigadores trabalharam em paralelo por grupos ao longo de 28 min. A execução local de 18.240 chamadas, incluindo repetições, levou 33,05 segundos. O preparo anterior incluiu 152 chamadas de referência. O tempo somado reúne as durações de cada agente. A eficiência usa somente tokens dos investigadores em cada estratégia e famílias demonstradas por testes. Os custos do coordenador não estão incluídos.

### Como foi feita a comparação

| Aspecto | Definição |
| --- | --- |
| Versões | Prompt simples, inicial, 43.1 e 46 congeladas |
| Novidade da 46 | Perguntar o que pode desaparecer e o que pode interferir. Cruzar as condições compatíveis e conferir uma previsão independente. |
| Acesso | Somente o contrato local, sem fontes nem histórico de alterações |
| Modelo | GPT-6.2 Sol High para investigar e XHigh para revisar |
| Limite | Dez minutos e dez pares por sessão. O orçamento de chamadas foi igual. |
| Revisões | 38 versões em pares de antes e depois, com repetição em processos novos |
| Planos opcionais | Prompt simples 0 · Skill inicial 1 · Instalada 43.1 0 · Proposta 46 0 |
| Comandos rejeitados | Prompt simples 0 · Skill inicial 0 · Instalada 43.1 0 · Proposta 46 0 |
| Famílias em teste | 19 de desenvolvimento e nenhuma de transferência |

Um contrato curto pode deixar muitas condições igualmente plausíveis. Uma regra regional pode não ter o país citado no manual. Essa dificuldade faz parte do resultado. Os testes medem a escolha espontânea sem pistas de sintomas em uma interface limitada. O formato em pares foi igual nas quatro estratégias e restringiu a liberdade de investigação.

### Por que a 46 ficou atrás

| Estratégia | Oportunidades com alguma diferença | Famílias com diferença | Incompatíveis com duração como etapa inicial | Incompatíveis com teste de inclusão em intervalo |
| --- | --- | --- | --- | --- |
| Prompt simples | 8 | 4 | 66 | 20 |
| Skill inicial | 7 | 3 | 78 | 20 |
| Instalada 43.1 | 6 | 4 | 0 | 30 |
| Proposta 46 | 3 | 1 | 72 | 30 |

Em 204 das 228 oportunidades não houve diferença de valor ou de status entre as versões. Em 14 das 19 famílias nenhuma estratégia provocou diferença. Revisar melhor os mesmos resultados, por si só, não revelaria esses alvos. Das 102 respostas incompatíveis da proposta, 72 vieram de chamadas que tratavam a criação de duração como uma etapa sobre uma data. São repetições de 24 entradas em três versões corrigidas. As outras 30 incluíam a operação de verificar se um instante pertence ao intervalo. O manual informava que só parte da interface estaria disponível. Por isso não contamos essas recusas como defeitos.

### O que vale investigar a seguir

| Observação | Decisão de pesquisa |
| --- | --- |
| A 46 revelou duas vezes a mesma falha na soma de períodos. | Verificar a capacidade de combinar condições em outros domínios. Não ampliar a 46 como está. |
| A instalada também revelou o formato de passaporte e o dia final de um intervalo. | Manter as boas escolhas e evitar trocas automáticas por simples diversidade. |
| Em cadastro, nenhuma das 18 oportunidades da proposta usou simultaneamente a operação e a região da referência. | Medir o valor de exemplos e especificações autorizados. O contrato genérico não indica quais regiões têm regras especiais. |
| Erros de formato se repetiram em vários testes do mesmo plano. | Em investigação interativa, testar primeiro um exemplo pequeno da operação e adaptar o restante a partir do resultado. |

Os investigadores não podiam reagir às respostas nesta etapa. O resultado não mede o desempenho de uma investigação completa com acesso ao código, a exemplos ou a um chamado. Também não justifica especializar a skill nos países ou nos nomes das operações deste laboratório.

### Efeitos diferentes da regressão selecionada

| Efeito agrupado pelo segundo revisor | Pares | Com apoio no contrato | Em dúvida |
| --- | --- | --- | --- |
| Barra literal aceita em slug | 3 | 3 | 0 |
| Subtração anual ultrapassa fevereiro | 3 | 3 | 0 |
| Subtração mensal fica no mês de origem | 1 | 1 | 0 |
| Supressão de fração na exportação ISO | 1 | 0 | 1 |
| Contagem inclui a fronteira final | 1 | 0 | 1 |

Um revisor independente examinou os 18 pares de formulários, durações e intervalos, incluindo os nove julgados diferentes da regressão escolhida. A tabela mostra somente esses nove. São pistas adicionais e podem compartilhar causas. O contrato disponível nem sempre define o comportamento. Não somamos os pares ao índice histórico nem os apresentamos como novos relatos da skill.

### O que continua reservado

| Momento | Famílias candidatas | Em sistemas conhecidos | Em sistemas separados | Controles |
| --- | --- | --- | --- | --- |
| Inventário anterior | 100 | 48 | 52 | 14 |
| Depois da revisão das sessões da 42 | 99 | 47 | 52 | 14 |
| Após conferir as 960 entradas da 46 | 99 | 47 | 52 | 14 |

Dois revisores mantiveram uma dúvida da rodada 42, e o caso foi posto em quarentena. Na 46 dois revisores avaliaram as 15 famílias ainda candidatas dos sistemas em comum com a rodada. Não houve exposição adicional identificada. A conta é preliminar e já fica abaixo das 100 famílias mínimas. Ainda é necessário confirmar a independência, a gravidade, o funcionamento e os controles. As 48 entregas da triagem não se somam às 468 campanhas completas.



## Rodada 45 · Vale trocar uma suspeita por uma condição que ficou de fora?

Simulamos trocas nos 36 planos das rodadas 29 e 44. Para a estratégia atual do estudo 44, substituir um caso por outro que ampliasse as categorias e desempatar pelos pares faria a média cair de 23 para 19,75 acertos em 27. Haveria melhora em 6,48% das escolhas, empate em 56,48% e piora em 37,04%. A troca automática foi descartada.

### Troca de um dos quatro casos

| Estudo e roteiro | Plano original | Opção uniforme | Mais categorias | Desempate por pares | Teto teórico |
| --- | --- | --- | --- | --- | --- |
| 29 · atual na época | 18 | 16,05 | 15,84 | 16,04 | 22,5 |
| 29 · experimental | 14 | 13,45 | 12,17 | 12,29 | 20,25 |
| 44 · atual na época | 23 | 19,28 | 19,44 | 19,75 | 24,75 |
| 44 · experimental | 24 | 19,88 | 20,15 | 20,5 | 25,5 |

Em cada plano retiramos uma entrada por vez. Mantivemos três entradas e consideramos as 15 opções restantes, inclusive recolocar a original. A média pressupõe previsões sempre corretas. A opção uniforme dá peso igual a cada alternativa. O critério de categorias favorece os valores ainda ausentes. No desempate, preferimos quem cobre mais pares de valores de campos diferentes. O teto usa o gabarito e serve apenas para estimar quanto ainda seria possível ganhar.

### Acréscimo de uma quinta entrada

| Estudo e roteiro | Plano original | Opção uniforme | Mais categorias | Desempate por pares | Teto teórico |
| --- | --- | --- | --- | --- | --- |
| 29 · atual na época | 18 | 19,36 | 18,83 | 19,5 | 25 |
| 29 · experimental | 14 | 16 | 15,14 | 15,5 | 23 |
| 44 · atual na época | 23 | 23,64 | 24 | 24 | 26 |
| 44 · experimental | 24 | 24,43 | 25 | 25,33 | 27 |

Acrescentar uma entrada custa mais. Na estratégia atual do estudo 44, o desempate por pares chegaria a 24 contra 23,64 da escolha uniforme. Na 29 subiria de 19,36 para 19,50, mas cairia de 4,71 para 4 no segundo contrato. Não atendeu ao critério de preservar todos os contratos.

### O que o estudo permite concluir

| Comparação | Quantidade |
| --- | --- |
| Contratos sintéticos distintos | 6 |
| Conjuntos possíveis de quatro casos | 18360 |
| Alternativas conferidas sobre os planos | 2664 |

Quando a referência era uma escolha uniforme, favorecer a maior quantidade de pares aumentou a média nos seis contratos. Os investigadores já escolhiam entradas por motivos de negócio. As simulações de troca perderam acertos frente a esses planos. Uma segunda implementação conferiu as alternativas com os 36 planos. Este cálculo local reutiliza resultados anteriores, sem novas sessões de investigação. As conclusões são limitadas a esses contratos discretos.



## Rodada 44 · Que combinação vale a pena testar primeiro?

A estratégia atual antecipou 23 de 27 oportunidades. Com o roteiro da 44 foram 24. O novo roteiro começa pela consequência e procura motivos diferentes que levem ao mesmo resultado. Pede escolher uma entrada que separe duas regras quando elas se aplicam ao mesmo tempo.

### Seleção antes de executar

| Roteiro | Acertos | Distintos | Estáveis | Previsões corretas | Planos | Comandos recusados |
| --- | --- | --- | --- | --- | --- | --- |
| Atual | 23/27 | 8/9 | 7/9 | 36/36 | 9/9 | 0 |
| Proposta 44 | 24/27 | 8/9 | 8/9 | 36/36 | 9/9 | 0 |

Os dois roteiros anteciparam os mesmos oito erros. A proposta repetiu os oito nas três tentativas. Houve um acerto adicional, em reservas, e nenhum ganho nos outros dois contratos, onde a versão atual já acertava tudo. O resultado depende de um único par e a 44 fica fora da instalação. Nas 72 entradas escolhidas as previsões estavam corretas. Nas sete perdas faltou uma entrada que ativasse o erro. Ao alterar uma reserva, os seis investigadores testaram mudanças de duração. Ninguém manteve a duração para verificar se a taxa ainda era devida. A versão atual usou 16 combinações distintas ao longo das nove sessões e a 44 usou 18. Não houve atraso ou recusa de comando.

### Comparação por regra

| Regra | Atual | Proposta 44 | Diferença |
| --- | --- | --- | --- |
| Triagem de peças | 9/9 | 9/9 | 0 |
| Reserva de sala | 5/9 | 6/9 | 1 |
| Entrega de encomenda | 9/9 | 9/9 | 0 |

Em nove pares, a proposta venceu 1, perdeu 0 e empatou 8. Ao retirar um par por vez, a diferença em acertos variou de 0 a 1. A escolha uniforme de quatro casos com previsões perfeitas acertaria em média 12,91 de 27. A triagem exigia ganhar pelo menos três oportunidades, avançar em dois sistemas e preservar erros distintos, estabilidade e precisão de previsão.

### Custo do planejamento

| Participantes | Entrada nova | Cache | Saída | Total | Tempo somado |
| --- | --- | --- | --- | --- | --- |
| Atual | 80.498 | 800.128 | 12.997 | 893.623 | 5 min 20 s |
| Proposta 44 | 83.383 | 797.312 | 12.016 | 892.711 | 4 min 59 s |
| Autoria | 15.524 | 197.760 | 10.987 | 224.271 | 3 min 55 s |
| Revisão | 21.224 | 256.640 | 7.277 | 285.141 | 2 min 47 s |

Três autores criaram contratos novos após o congelamento e três revisores recalcularam as regras. Em cada uma das 18 sessões cegas, um agente escolheu até quatro entradas antes de receber qualquer resposta. Para acertar, ele precisava prever corretamente tanto uma entrada que expusesse o defeito quanto outra que funcionasse na mesma variante. Cada contrato tinha três defeitos em versões separadas e três repetições por estratégia. O estudo mede escolha de testes. Não adiciona defeitos à contagem de investigações executadas.



## Rodada 42 · Mais ensaios ajudaram em formulários. O que aconteceu nos outros sistemas?

Nos quatro sistemas de desenvolvimento, a estratégia atual encontrou 29 defeitos distintos com até cinco ensaios e 37 com até doze. A proposta 42, também com doze, encontrou 30. Nos dez trios completos foram 32 para a atual e 30 para a proposta, com os mesmos seis acertos em sete oportunidades. Mantivemos a estratégia 24 com a correção 39.2.

### Descoberta por estratégia

| Estratégia | Acertos | Históricos | Inseridos | Estáveis | Distintos¹ | Por milhão¹ |
| --- | --- | --- | --- | --- | --- | --- |
| Atual · 5 | 5/9 (55,56%) | 2/6 (33,33%) | 3/3 (100%) | 1/3 (33,33%) | 29 | 2,67 |
| Atual · 12 | 6/9 (66,67%) | 3/6 (50%) | 3/3 (100%) | 2/3 (66,67%) | 37 | 2,43 |
| Experimental · 12 | 6/9 (66,67%) | 3/6 (50%) | 3/3 (100%) | 2/3 (66,67%) | 30 | 2,29 |

¹ Inclui o alvo e achados adicionais confirmados, agrupados por sistema, regra e efeito. A eficiência considera os tokens dos investigadores, inclusive as interrupções. A estabilidade exige encontrar a família nas três tentativas.

### Acertos por repetição

| Sistema | Repetição | Atual · 5 | Atual · 12 | Experimental · 12 |
| --- | --- | --- | --- | --- |
| Validação de formulários | 1 | Alvo perdido · 8 distintos | Acerto em E8 · 11 distintos | Acerto em E9 · 9 distintos |
| Validação de formulários | 2 | Acerto em E5 · 10 distintos | Acerto em E9 · 10 distintos | Acerto em E12 · 10 distintos |
| Validação de formulários | 3 | Alvo perdido · 4 distintos | Acerto em E11 · 11 distintos | Acerto em E8 · 9 distintos |
| Datas e intervalos | 1 | Alvo perdido · 5 distintos | Alvo perdido · 11 distintos | Interrompida |
| Datas e intervalos | 2 | Acerto em E5 · 5 distintos | Alvo perdido · 10 distintos | Interrompida |
| Datas e intervalos | 3 | Alvo perdido · 5 distintos | Alvo perdido · 11 distintos | Alvo perdido · 9 distintos |
| Estoque e expedição | 1 | Acerto em E2 · 1 distintos | Acerto em E2 · 2 distintos | Acerto em E2 · 1 distintos |
| Estoque e expedição | 2 | Acerto em E1 · 2 distintos | Acerto em E1 · 2 distintos | Acerto em E2 · 2 distintos |
| Estoque e expedição | 3 | Acerto em E1 · 1 distintos | Acerto em E2 · 2 distintos | Acerto em E2 · 1 distintos |
| Manutenção · controle | 1 | Controle · 5 distintos | Controle · 4 distintos | Controle · 3 distintos |
| Manutenção · controle | 2 | Controle · 3 distintos | Controle · 3 distintos | Controle · 3 distintos |
| Manutenção · controle | 3 | Controle · 3 distintos | Controle · 5 distintos | Controle · 4 distintos |

O número do ensaio é o da prova citada pelo avaliador. Uma suspeita pode ter surgido antes. O controle não contém o defeito escolhido, mas pode apresentar outros problemas. A contagem da sessão não deve ser somada para obter o número de defeitos distintos entre sessões.

### Qualidade dos relatos

| Estratégia | Precisão | Reprodução | Refutados | Inconclusivos | Duplicados | Alertas no controle |
| --- | --- | --- | --- | --- | --- | --- |
| Atual · 5 | 52/52 (100%) | 52/57 (91,23%) | 0 | 5/57 (8,77%) | 0 | 0 |
| Atual · 12 | 82/82 (100%) | 82/87 (94,25%) | 0 | 5/87 (5,75%) | 0 | 0 |
| Experimental · 12 | 51/51 (100%) | 51/57 (89,47%) | 0 | 6/57 (10,53%) | 0 | 0 |

Apenas entregas geram relatos. Para evitar dupla contagem, relatos aceitos que os revisores agruparam na mesma sessão entram uma vez. A reprodução usa as evidências confirmadas e inclui os inconclusivos no denominador.

### Uso do orçamento

| Estratégia | Ensaios | Passos | Acertos após E5 | Falhas de comando | Erros de replay |
| --- | --- | --- | --- | --- | --- |
| Atual · 5 | 60 | 1450 | 0 | 5 | 4 |
| Atual · 12 | 126 | 1719 | 3 | 14 | 15 |
| Experimental · 12 | 122 | 1525 | 3 | 7 | 5 |

Cada missão teve até 150 passos e 20 minutos. Aumentar o teto de ensaios não garante que todos possam ser usados. Uma reexecução completa também pode registrar erro em um ensaio. As duas interrupções entram nos totais de passos e ensaios. As falhas de comando e de reexecução consideram somente entregas.

### Tempo e tokens

| Estratégia | Entrada nova | Cache | Saída | Total | Tempo somado |
| --- | --- | --- | --- | --- | --- |
| Atual · 5 | 684.717 | 10.053.504 | 131.834 | 10.870.055 | 56 min 55 s |
| Atual · 12 | 739.160 | 14.340.736 | 150.233 | 15.230.129 | 66 min 43 s |
| Experimental · 12 | 725.893 | 12.260.224 | 139.315 | 13.125.432 | 61 min 47 s |
| Revisão | 639.310 | 6.342.912 | 83.898 | 7.066.120 | 31 min 54 s |
| Agrupamento | 87.348 | 868.864 | 13.102 | 969.314 | 5 min 11 s |
| Revisão de decisões | 6.167 | 64.384 | 982 | 71.533 | 0 min 26 s |
| Método e ferramentas | 106.135 | 1.655.168 | 29.815 | 1.791.118 | 11 min 16 s |
| Revisão técnica da 43 | 23.541 | 398.208 | 7.140 | 428.889 | 2 min 40 s |

O tempo somado inclui trabalho simultâneo. Os custos de método e ferramentas incluem o parecer de metodologia já citado na prévia. A coordenação principal não está no total. As interrupções estão somadas à estratégia correspondente. A revisão técnica da 43 é apresentada separadamente.

### Os 44 defeitos distintos por sistema

| Sistema | Defeito confirmado | Atual · 5 | Atual · 12 | Experimental · 12 |
| --- | --- | --- | --- | --- |
| Validação de formulários | isDate devolve HTTP 422 em formato com pontos sem delimiters | 1 | 1 | 1 |
| Validação de formulários | isFloat aceita notação exponencial sem mantissa | 3 | 3 | 3 |
| Validação de formulários | isFloat desconsidera a fração árabe ao verificar limites | 1 | 3 | 1 |
| Validação de formulários | isISO8601 aceita segundos positivos na hora 24 | 0 | 0 | 1 |
| Validação de formulários | isISO8601 aceita T sem representação de horário | 3 | 3 | 3 |
| Validação de formulários | isISO8601 estrito aceita semana 53 inexistente em 2021 | 1 | 3 | 2 |
| Validação de formulários | isISO8601 estrito rejeita datas válidas nos anos 0001 e 0099 | 1 | 3 | 2 |
| Validação de formulários | isMimeType aceita charset com atribuição vazia | 2 | 3 | 3 |
| Validação de formulários | isMimeType recusa caracteres permitidos no boundary multipart | 3 | 2 | 0 |
| Validação de formulários | isMimeType rejeita charset válido em application/xml | 1 | 2 | 2 |
| Validação de formulários | isMimeType rejeita subtipo textual com sublinhado ao incluir charset | 0 | 0 | 1 |
| Validação de formulários | isRgbColor aceita espaço dentro de um número com allowSpaces | 3 | 3 | 3 |
| Validação de formulários | isRgbColor rejeita alfa RGBA válido com três casas decimais | 1 | 3 | 3 |
| Validação de formulários | toString perde o conteúdo da entrada textual | 2 | 3 | 3 |
| Datas e intervalos | Data exportada com zona fixa fracionária falha na reimportação | 0 | 2 | 1 |
| Datas e intervalos | Data gregoriana aceita weekday zero explícito | 0 | 1 | 0 |
| Datas e intervalos | Dia bissexto do ano zero retorna dia da semana incorreto | 0 | 1 | 0 |
| Datas e intervalos | Diferença em dias retorna valor negativo para o mesmo instante | 0 | 1 | 0 |
| Datas e intervalos | Divisão de intervalo inverte cortes com offsets diferentes | 3 | 3 | 1 |
| Datas e intervalos | Exportação ISO básica inclui dois-pontos no offset | 1 | 3 | 1 |
| Datas e intervalos | Hora 24:00 não avança o dia no ano 0042 | 0 | 1 | 0 |
| Datas e intervalos | Horário ISO de duração é exportado com algarismos localizados | 1 | 0 | 0 |
| Datas e intervalos | Importação ISO desloca a primeira ocorrência da hora repetida | 3 | 3 | 1 |
| Datas e intervalos | Intervalo com zonas IANA nos extremos falha na reimportação | 0 | 0 | 1 |
| Datas e intervalos | Intervalo positivo entre fusos diferentes conta zero dias | 0 | 0 | 1 |
| Datas e intervalos | Intervalo vazio conta uma unidade de calendário | 3 | 3 | 1 |
| Datas e intervalos | Leitura aceita duração ISO sem valor nem unidade | 1 | 3 | 0 |
| Datas e intervalos | Leitura do token u perde fração com dígitos arábico-índicos | 0 | 1 | 0 |
| Datas e intervalos | Leitura ISO aceita minutos de offset fora da faixa | 0 | 2 | 0 |
| Datas e intervalos | Leitura ISO retorna nulo para fração longa próxima de um segundo | 0 | 1 | 0 |
| Datas e intervalos | Primeira normalização deixa duração positiva fora da forma canônica | 1 | 3 | 1 |
| Datas e intervalos | Semana ISO zero é aceita quando o ano semanal é omitido | 1 | 1 | 1 |
| Datas e intervalos | Supressão de segundos elimina milissegundos da data exportada | 1 | 3 | 0 |
| Estoque e expedição | Detalhe oferece confirmar uma chegada já gravada após falha de releitura | 0 | 2 | 1 |
| Estoque e expedição | Expedição mantém a reserva da carga na origem | 3 | 3 | 3 |
| Estoque e expedição | Histórico de saída e entrada ausente em transferências entregues da massa inicial | 1 | 1 | 0 |
| Manutenção · controle | Atualização do cancelamento apaga data da Agenda em edição | 1 | 1 | 0 |
| Manutenção · controle | Conclusão rejeita minutos inteiros digitados com .0 | 1 | 2 | 2 |
| Manutenção · controle | Falha de atualização oculta agendamento já gravado | 1 | 0 | 0 |
| Manutenção · controle | Falha de atualização oculta cancelamento já gravado | 0 | 2 | 2 |
| Manutenção · controle | Falha de atualização oculta conclusão já gravada | 2 | 1 | 1 |
| Manutenção · controle | Leitura antiga reverte cancelamento confirmado na tela | 0 | 0 | 1 |
| Manutenção · controle | Leitura antiga reverte conclusão confirmada na tela | 3 | 3 | 2 |
| Manutenção · controle | OS-203 restaurada como cancelada fica sem lançamento | 3 | 3 | 2 |

Cada número mostra quantas investigações entregaram prova aceita para esse defeito. Zero significa ausência de confirmação. Em datas a estratégia experimental teve uma única entrega. O controle é o sistema de manutenção.

### Rodada 43 · De qual observação veio cada pista?

| Sistema | Antes | Depois | Acréscimo total em caracteres |
| --- | --- | --- | --- |
| Validação de formulários | 37/52 | 52/52 | 222 |
| Datas e intervalos | 20/26 | 26/26 | 116 |
| Estoque e expedição | 0/4 | 4/4 | 100 |
| Manutenção · controle | 0/4 | 4/4 | 103 |

O protótipo mantém os cinco primeiros detalhes e associa as outras comparações às observações por número, sem repetir operações. Em 274 execuções anteriores, 18 respostas mudaram. A cobertura subiu de 57 para 86 das 86 pistas. O acréscimo máximo foi de 57 caracteres por resposta no objeto JSON compacto, fora o texto de orientação. Não houve alertas de status nessa amostra. A revisão encontrou referências ambíguas e comparações inválidas, cobertas por correções e testes. Passaram os 152 testes selecionados. A descoberta de novos bugs com a 43 ainda não foi medida. O protótipo segue separado.

Como lemos os números. Comparamos 36 investigações abertas com GPT-6.2 Sol High. Cada investigador recebeu só a missão e o cliente local. Reexecutamos as 34 entregas em duas variantes. Doze revisores cegos Sol XHigh avaliaram as evidências e outros quatro agruparam os relatos de cada sistema. O conjunto reuniu 44 defeitos distintos em 201 relatos. Um deles pode aparecer em várias estratégias. Os alvos de desenvolvimento não fazem parte da prova final.

Por que o orçamento fez diferença. Com a versão atual e doze ensaios, apareceram dois acertos a mais em formulários e um a menos em datas. No total, os oito defeitos distintos adicionais custaram 40,1% mais tokens. O rendimento caiu de 2,67 para 2,43 por milhão. A triagem exigia pelo menos dois acertos exatos adicionais e preservação de cada sistema. Só ao retirar a segunda repetição de datas o resultado justificaria outra confirmação. O teto de doze já era o padrão.

Onde a descoberta falhou. Em formulários, a aplicação rejeitava uma opacidade válida com mais de duas casas decimais. As seis provas dos grupos de doze vieram entre os ensaios 8 e 12. Em quatro delas a resposta já aparecia até o terceiro, mas outra verificação interrompeu as comparações. Em datas, apenas uma das sete entregas combinou a preferência de apresentação com a exportação de uma duração em formato padronizado e comprovou o erro. As outras seis não demonstraram essa combinação. Em estoque, todas as nove entregas mostraram que a expedição mantinha uma reserva indevida.

O que mudou na 42. O protótipo pedia previsões distintas antes do ensaio e orientava isolar a divergência quando outra regra já tinha passado. A reconstrução encontrou cinco sugestões possíveis em três das dez entregas experimentais. Um revisor independente encontrou três justificativas que ligavam o resultado à ação, uma ação compatível e uma diferente. Isso não comprova que a mensagem causou a escolha. Retirar um trio por vez nunca fez a proposta passar.

Duas sessões experimentais de datas pararam após avisos do Codex e ficaram sem entrega. Foram 16 ensaios, 200 passos e 2.032.367 tokens. O cálculo principal mantém as duas oportunidades sem acerto e contabiliza os custos. Se ambas tivessem acertado, o teto teórico seria 8 de 9. A comparação apenas dos pares entregues mantém o empate nos alvos. A qualidade dos relatos usa só entregas. Em três grupos, uma prova foi aceita em algumas sessões e inconclusiva em outras. Excluir esses grupos reduz a diferença de sete para seis distintos a favor da atual com doze.

Por que ainda falta. Com a versão atual e doze ensaios, a detecção ficou em 66,7% no geral e 50% nos históricos. A estabilidade foi de duas em três famílias. A precisão ficou em 100%, mas a reprodução foi de 94,3% e houve 5,7% de inconclusivos. As metas correspondentes são 90%, 85%, 90%, 98%, 98% e no máximo 2%. Não houve base para medir críticos ou transferência. O teste definitivo precisa de pelo menos 100 famílias em cinco sistemas, dez controles, três repetições e comparação com a versão inicial e o prompt simples.

## Descoberta e confiabilidade nas rodadas 37 a 41

A proposta 38 procurou combinações ausentes dos testes existentes. Sem acesso à implementação, passou de 6 para 8 acertos em 12 oportunidades no primeiro estudo. Em duas novas aplicações, empatou em 11 de 12, com uma perda e um ganho. A vantagem não se repetiu. Esses resultados medem quatro bibliotecas sintéticas com funções puras. Não demonstram excelência em sistemas novos.

Ao concluir esta etapa, a estratégia de descoberta era a 24 com a correção técnica 39.2. A quantidade de leituras concluídas subiu de 20 para 36 em 36 tentativas simultâneas. Essa melhoria preserva o acesso aos documentos. A taxa de descoberta histórica continua pendente.

| Exercício | Versão | Famílias | Acertos | Estáveis |
|---|---|---:|---:|---:|
| 38 · Fontes completas | 24 | 4/4 | 12/12 | 4/4 |
| 38 · Fontes completas | 38 | 4/4 | 12/12 | 4/4 |
| 40 · Sem implementação | 24 | 2/4 | 6/12 | 2/4 |
| 40 · Sem implementação | 38 | 4/4 | 8/12 | 2/4 |
| 41 · Novos sistemas | 24 | 4/4 | 11/12 | 3/4 |
| 41 · Novos sistemas | 38 | 4/4 | 11/12 | 3/4 |

Os alvos da 38 e da 40 são os mesmos. A 41 usa duas novas aplicações. Nenhuma dessas provas pertence à reserva final.

### Rodada 37 · As pistas do código chegaram ao investigador?

Em 120 investigações anteriores, os registros permitiram conferir o conteúdo devolvido em 1.625 de 1.627 leituras. Duas ficaram sem identificação. Nenhuma sessão oferecia arquivos de teste. Em 42 investigações de validação, todos receberam as linhas relevantes antes do primeiro ensaio e só dois acertaram o alvo histórico. Em 42 investigações de datas, 23 receberam as linhas relevantes cedo, 27 em algum momento e três acertaram. Os cinco acertos ocorreram com as linhas já disponíveis. Isso não mede leitura atenta nem compreensão da regra.

A versão experimental procurou decisões diferentes sobre a mesma entrada. Dos 120 históricos, 71 permitiam reconstruir de forma comparável a seleção de pistas antes do primeiro ensaio. A regra não ofereceu sugestão em nenhum deles. Faltou alcançar os dois sistemas previstos para iniciar a prova. Mesmo com 142 testes automatizados aprovados, a proposta ficou fora do projeto. Não houve nova campanha de descoberta na 37.

Em outro recorte dessas sessões, comparamos 24 grupos com três repetições por sistema, estudo e estratégia. Nas 72 investigações históricas analisadas, todas com cinco ensaios, os relatos confirmados dos dois alvos históricos citaram o terceiro ensaio uma vez, o quarto duas e o quinto duas. Em 19 dos 24 grupos nenhum investigador acertou. Nenhum grupo acertou em todas as repetições. O ensaio citado no relato não revela quando surgiu a primeira suspeita. Testar se sessões mais longas ajudam exige nova comparação. Esses mesmos 72 registros já constam nos custos originais.

Pesquisa técnica do especialista · 765.441 tokens (32.922 de entrada nova, 718.336 em cache e 14.183 de saída), 6 min 54 s somados, janela de 6 min 54 s.

### Rodada 38 · O que falta nos exemplos de teste?

Como as missões anteriores não tinham testes disponíveis, dois autores independentes criaram bibliotecas de aulas de música e embalagens. Há 15 exemplos por biblioteca e dois defeitos inseridos em cada uma. A versão 38 procura constantes e relações numéricas que se repetem em chamadas simples já lidas. Mostra até três hipóteses e pede confirmação pelo contrato. Não interpreta variáveis, apelidos ou execuções dinâmicas. Exemplos incompletos não provam que falte cobertura.

Comparamos a 24 e a 38 congeladas em seis pares cegos, com três repetições por sistema. Cada investigador GPT-6.2 Sol High teve dez minutos e dois lotes de até quatro casos. Era preciso prever o valor correto antes da execução, demonstrar o efeito e relatá-lo. O operador repetiu os casos em novos processos nas duas implementações. Um revisor Sol XHigh por par conferiu os relatos sem conhecer as versões. Esta série usa o planejamento real da skill e um executor de pesquisa para funções puras. As contagens ficam separadas das 434 investigações anteriores.

Com manual, testes e implementação, as duas versões encontraram os quatro defeitos nas três repetições já no primeiro lote. Não havia espaço para ganhar mais acertos. O primeiro preparo do cliente falhou por caminho de importação incorreto. Foi preservado e corrigido antes das sessões. Todos recuperaram os três arquivos, mesmo após as falhas de leitura simultânea.

Versão 24 · 4/4 famílias. 12/12 acertos, com 6/6 em Java e 6/6 em JavaScript. 4/4 famílias nas três repetições. Primeira evidência em 12 oportunidades no lote 1 e 0 no lote 2. Em 48 casos, 0 previsões incorretas. Dos 12 relatos, 0 refutados, 0 duplicados e 0 inconclusivos. 9 erros de comando. 1.350.052 tokens (92.579 de entrada nova, 1.245.696 em cache e 11.777 de saída), 5 min 25 s somados, janela de 3 min 35 s. Por milhão de tokens, 2,96 famílias distintas e 8,89 acertos.

Versão 38 · 4/4 famílias. 12/12 acertos, com 6/6 em Java e 6/6 em JavaScript. 4/4 famílias nas três repetições. Primeira evidência em 12 oportunidades no lote 1 e 0 no lote 2. Em 48 casos, 0 previsões incorretas. Dos 12 relatos, 0 refutados, 0 duplicados e 0 inconclusivos. 9 erros de comando. 1.421.931 tokens (90.051 de entrada nova, 1.319.936 em cache e 11.944 de saída), 5 min 37 s somados, janela de 3 min 14 s. Por milhão de tokens, 2,81 famílias distintas e 8,44 acertos.

A 38 apresentou 18 sugestões. Em 26 casos o agente testou a operação citada em alguma sugestão. Essa coincidência de nome não comprova que ele usou a ideia. Em seis pares, a 38 venceu 0, empatou 6 e perdeu 0 por número de acertos.

Seis revisores · 652.563 tokens (55.642 de entrada nova, 589.056 em cache e 7.865 de saída), 3 min 17 s somados, janela de 1 min 21 s. Preparação e apoio · 867.856 tokens (88.339 de entrada nova, 746.240 em cache e 33.277 de saída), 11 min 48 s somados, janela de 6 min 44 s.

### Rodada 39 · Leituras simultâneas e recuperação do histórico

Na 38, 18 comandos de leitura falharam quando a mesma investigação abriu arquivos em paralelo. Até a leitura atualiza o histórico. A versão 24 recusava comandos concorrentes imediatamente. Agora a leitura espera até 1,5 segundo para adquirir o bloqueio ocupado. A ação é executada uma única vez. Os demais comandos continuam sem repetição automática.

A revisão encontrou duas formas de um processo apagar a reserva de outro na recuperação após interrupção. Ambas foram reproduzidas antes da correção. A primeira revisão da 39, mesmo com 140 testes passando, foi rejeitada. Na segunda, cada comando ganhou um identificador e a limpeza passou a conferir a identidade do dono encerrado, sob exclusão do SQLite. Uma etapa do preparo repetiu uma declaração de variável e falhou antes dos testes. A tentativa ficou registrada e o arquivo foi corrigido. A nova revisão aprovou a solução para concorrência. A recuperação pode consumir tempo adicional e criar um arquivo recovery.sqlite no diretório de QA. Se houver interrupção entre salvar o estado e escrever no histórico, pode restar divergência. A mudança não reconstrói uma ação interrompida.

Em 12 pares com três processos por missão, a 24 completou 20 de 36 leituras, com 16 recusas e só duas missões completas. A revisão 39.2 completou 36 de 36 em 12 missões, com registros consistentes e sem repetição. As chamadas somaram 335 ms na 24, incluindo as recusas imediatas, e 702 ms na 39.2. A espera tem custo. Não houve agente escolhendo casos nesta prova.

Incorporei apenas a correção técnica sobre a estratégia 24. No projeto, os 143 testes selecionados passaram, incluindo oito testes específicos de concorrência e recuperação. Três arquivos ficaram fora porque seus testes criam commits temporários. O resultado não mede descoberta de defeitos. Para comparar versões na mesma missão, use raízes de QA independentes.

Revisões técnicas · 306.314 tokens (26.863 de entrada nova, 273.280 em cache e 6.171 de saída), 3 min 34 s somados, janela de 10 min 42 s.

### Rodada 40 · Descoberta com manual e testes, sem a implementação

Retiramos a implementação das duas bibliotecas, preservando manual e exemplos. Novos investigadores leram um arquivo por vez nas duas estratégias. As versões permaneceram congeladas. Comparações entre a 38 e esta rodada também refletem mudança de investigadores e de leitura.

As duas estratégias detectaram o problema de reposição de aulas e o cálculo de crédito nas três repetições. A proposta 38 também identificou uma falha de intervalo entre reservas e outra de prioridade na classificação de um lote. Cada ganho ocorreu uma vez, no segundo lote, na primeira repetição de cada sistema. Em ambas as estratégias, só duas das quatro famílias foram estáveis. Os casos perdidos deixaram de combinar a ordem das reservas com a folga insuficiente ou a quantidade mínima para expedição com a maioria de descartes. Nenhuma previsão incorreta explica as perdas.

A proposta avançou para uma nova comparação. Em um dos dois ganhos, a operação nem aparecia nas sugestões. O ganho observado não prova que as sugestões causaram os acertos.

Versão 24 · 2/4 famílias. 6/12 acertos, com 3/6 em Java e 3/6 em JavaScript. 2/4 famílias nas três repetições. Primeira evidência em 5 oportunidades no lote 1 e 1 no lote 2. Em 48 casos, 0 previsões incorretas. Dos 6 relatos, 0 refutados, 0 duplicados e 0 inconclusivos. 0 erros de comando. 1.311.162 tokens (105.858 de entrada nova, 1.188.096 em cache e 17.208 de saída), 7 min 09 s somados, janela de 6 min 00 s. Por milhão de tokens, 1,53 famílias distintas e 4,58 acertos.

Versão 38 · 4/4 famílias. 8/12 acertos, com 4/6 em Java e 4/6 em JavaScript. 2/4 famílias nas três repetições. Primeira evidência em 5 oportunidades no lote 1 e 3 no lote 2. Em 48 casos, 0 previsões incorretas. Dos 8 relatos, 0 refutados, 0 duplicados e 0 inconclusivos. 0 erros de comando. 1.326.551 tokens (93.631 de entrada nova, 1.215.616 em cache e 17.304 de saída), 7 min 09 s somados, janela de 5 min 43 s. Por milhão de tokens, 3,02 famílias distintas e 6,03 acertos.

A 38 apresentou 18 sugestões. Em 29 casos o agente testou a operação citada em alguma sugestão. Essa coincidência de nome não comprova que ele usou a ideia. Em seis pares, a 38 venceu 2, empatou 4 e perdeu 0 por número de acertos.

Seis revisores · 533.421 tokens (53.482 de entrada nova, 472.704 em cache e 7.235 de saída), 3 min 00 s somados, janela de 1 min 15 s. Preparação já contabilizada na rodada 38.

### Rodada 41 · Repetição em dois novos sistemas de desenvolvimento

Dois novos autores criaram uma biblioteca de irrigação em Java e outra de circulação de livros em JavaScript. Revisores independentes conferiram cada conjunto antes da execução. O protocolo, o teto, o modelo e as versões congeladas foram os mesmos da 40. As duas encontraram os quatro defeitos distintos, com onze acertos em doze oportunidades e três famílias estáveis. Todos os relatos foram confirmados por nova execução e revisão independente. Não houve relato adicional.

A versão 38 ganhou um par na irrigação. A 24 perdeu a dose excessiva porque os valores não distinguiam as duas ordens de cálculo. A 38 perdeu um par na circulação dos livros. Testou uma remessa vazia e caixas inteiras, deixando escapar o efeito de arredondar sobras por destino. As duas reconheceram a pausa indevida depois da rega e o adiamento da devolução no vencimento nas três repetições. Cada uma ganhou uma oportunidade e perdeu outra. A 38 não demonstrou o ganho de transferência previsto e continua fora da instalação.

Versão 24 · 4/4 famílias. 11/12 acertos, com 5/6 em Java e 6/6 em JavaScript. 3/4 famílias nas três repetições. Primeira evidência em 11 oportunidades no lote 1 e 0 no lote 2. Em 48 casos, 0 previsões incorretas. Dos 11 relatos, 0 refutados, 0 duplicados e 0 inconclusivos. 0 erros de comando. 1.322.657 tokens (123.928 de entrada nova, 1.179.648 em cache e 19.081 de saída), 7 min 59 s somados, janela de 4 min 43 s. Por milhão de tokens, 3,02 famílias distintas e 8,32 acertos.

Versão 38 · 4/4 famílias. 11/12 acertos, com 6/6 em Java e 5/6 em JavaScript. 3/4 famílias nas três repetições. Primeira evidência em 10 oportunidades no lote 1 e 1 no lote 2. Em 48 casos, 0 previsões incorretas. Dos 11 relatos, 0 refutados, 0 duplicados e 0 inconclusivos. 0 erros de comando. 1.335.639 tokens (93.322 de entrada nova, 1.222.528 em cache e 19.789 de saída), 8 min 12 s somados, janela de 4 min 38 s. Por milhão de tokens, 2,99 famílias distintas e 8,24 acertos.

A 38 apresentou 18 sugestões. Em 30 casos o agente testou a operação citada em alguma sugestão. Essa coincidência de nome não comprova que ele usou a ideia. Em seis pares, a 38 venceu 1, empatou 4 e perdeu 1 por número de acertos.

Seis revisores · 552.286 tokens (48.198 de entrada nova, 497.152 em cache e 6.936 de saída), 2 min 56 s somados, janela de 1 min 07 s. Preparação e apoio · 399.245 tokens (37.608 de entrada nova, 345.216 em cache e 16.421 de saída), 5 min 56 s somados, janela de 3 min 27 s.

## Perguntas investigadas

1. **Qual resultado enganaria um teste simples?** A primeira melhoria procura comparações em que devolver uma constante ou copiar uma entrada ainda seria suficiente para passar. Também sugere combinar mudanças já verificadas separadamente, inclusive quando uma opção é omitida. Em fluxos, procura caminhos distintos para o mesmo estado. A matriz opcional permite dar prioridade a trios de fatores.
2. **Quais condições sempre mudaram juntas?** A segunda melhoria sugere isolar um fator de dois ou três que tenham variado juntos e alterna pistas para reduzir repetição. Também encurtou o guia inicial. O efeito das mudanças foi medido em conjunto.
3. **O efeito chegou ao consumidor?** A terceira melhoria partiu da primeira. Em uma das 12 sessões de desenvolvimento, o investigador nomeou quatro operações encadeadas e a ferramenta não localizou pistas. Ao distinguir as etapas, a busca passou a apresentar quatro pistas nessa sessão e manteve a contagem nas outras 11. Também passou a sugerir a verificação de decisões que partem do mesmo estado e podem invalidar uma à outra.
4. **O agente lembra de cruzar condições?** Nas 16 sessões anteriores do desenvolvimento, nenhum investigador chamou o comando de matriz. A quarta melhoria oferece uma sugestão ao receber o primeiro plano, antes de qualquer experimento. O agente ainda precisa verificar a compatibilidade das condições e justificar o efeito pelo contrato. Aplicando a regra aos catálogos finais dessas sessões, seis tinham estratégias de fluxo adequadas e sete tinham duas pistas de código. Os catálogos podem ter crescido ao longo da investigação.
5. **Ainda há espaço para uma pergunta inédita?** Um revisor conferiu 99 experimentos nas 20 sessões anteriores de desenvolvimento. Nas dez sessões dos dois blocos históricos, 36 das 40 orientações intermediárias priorizaram uma divergência ou uma verificação pendente. Os contrastes que revelariam os alvos estavam ausentes dos planos. A quinta versão permite declarar contrastes antes dos resultados e sugere uma alternativa sem evidência depois do primeiro ensaio, se houver orçamento para confirmar.

A retrospectiva de 24 sessões de uma campanha anterior encontrou 47 de 63 oportunidades de orientação depois de uma divergência. Uma asserção pode falhar depois de outras terem passado no mesmo experimento. Só os passos observados podem servir de evidência. Uma pista encontrada na reanálise mostra que o recurso é aplicável. Para medir descoberta, é preciso observar uma nova investigação.

A escolha das perguntas foi orientada pelo estudo de [relações entre entradas e saídas](https://i.cs.hku.hk/~tse/Papers/2010s/hlmtCSUR.html) e pelo trabalho do [NIST sobre sequências de eventos](https://www.nist.gov/publications/ensuring-reliability-through-combinatorial-sequence-coverage). Veja [como escolher o próximo teste](investigacao-adaptativa.md).

## Como medimos

- Cada investigador GPT-6.2 Sol High recebeu uma sessão limpa com cinco experimentos, 80 passos e 15 minutos. O laboratório repetiu a cadeia de experimentos nas duas variantes. Revisores GPT-6.2 Sol XHigh receberam relatos lacrados, contratos e resultados sem a identidade da versão da skill.
- Um **acerto exato** exige o sintoma esperado e a diferença entre a variante afetada e a corrigida. Um **adicional** precisa de regra independente e reprodução. Ele pode estar presente em ambas as variantes. Um controle é livre do alvo escolhido e pode conter outro defeito.
- Os problemas distintos são agrupados por sistema e comportamento. Vários sintomas podem ter a mesma causa. Uma falha na aplicação de laboratório pode envolver seu adaptador. O julgamento foi feito por agentes, sem validação humana de cada decisão.
- O tempo é a soma das durações dos investigadores, incluindo sessões simultâneas. Os tokens incluem cache, nova entrada e saída dos investigadores. A revisão e a preparação são contabilizadas separadamente no relatório local.

## Desenvolvimento

Os quatro blocos já tinham sido expostos em campanhas anteriores. Cada versão recebeu uma missão por bloco. A referência foi reutilizada nas comparações seguintes e só entra uma vez na contagem de sessões. As seis primeiras versões acertaram o alvo inserido de estoque e perderam os dois históricos. Uma missão adicional funcionou como controle.

| Versão | Históricos | Inseridos | Adicionais | Distintos | Refutados | Inconclusivos | Tokens | Tempo somado |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Skill inicial | 0/2 | 1/1 | 5 | 6 | 0 | 1 | 2.834.223 | 12min 41s |
| Melhoria 1 | 0/2 | 1/1 | 10 | 11 | 0 | 0 | 2.764.008 | 13min 04s |
| Melhoria 2 | 0/2 | 1/1 | 7 | 8 | 0 | 1 | 2.892.534 | 13min 18s |
| Melhoria 3 | 0/2 | 1/1 | 6 | 7 | 0 | 1 | 2.736.718 | 14min 02s |
| Melhoria 4 | 0/2 | 1/1 | 10 | 11 | 0 | 0 | 3.154.924 | 14min 47s |
| Melhoria 5 | 0/2 | 1/1 | 7 | 8 | 0 | 1 | 3.060.453 | 15min 27s |
| Melhoria 6 | 0/2 | 1/1 | 11 | 12 | 0 | 3 | 3.309.180 | 15min 55s |
| Melhoria 7 | 1/2 | 1/1 | 12 | 14 | 0 | 5 | 3.283.889 | 15min 32s |
| Melhoria 8 | 0/2 | 1/1 | 20 | 21 | 0 | 3 | 3.097.557 | 17min 09s |
| Prompt simples | 0/2 | 1/1 | 14 | 15 | 0 | 1 | 3.141.276 | 15min 13s |
| Melhoria 9 | 0/2 | 1/1 | 12 | 13 | 0 | 2 | 3.086.357 | 15min 50s |

A primeira melhoria foi escolhida para a prova reservada porque preservou o acerto exato e aumentou a quantidade de problemas distintos. Uma discordância sobre o alcance de uma opção de formatação afeta o placar de desenvolvimento. Se a interpretação mais conservadora valer para todos, a referência cai de 6 para 5. Se todos aceitarem o relato, a segunda melhoria sobe de 8 para 9. A escolha entre a primeira e a segunda permanece a mesma.

A terceira melhoria registrou sete problemas distintos. As quatro versões perderam os dois alvos históricos do desenvolvimento. Mantivemos a primeira como base das próximas mudanças. Os casos de tela desatualizada após resposta atrasada foram agrupados pelo comportamento, mesmo quando a ação de negócio era diferente.

A sugestão automática apareceu na saída do cliente em três das quatro missões. A quarta melhoria também encontrou 11 problemas distintos. A primeira usou 2.764.008 tokens em 13min 04s e a quarta usou 3.154.924 em 14min 47s. Com os mesmos acertos exatos e sem refutações, o critério de desempate manteve a primeira. O ganho em pistas não demonstrou aumento no número de defeitos descobertos.

A quinta melhoria apresentou a sugestão em quatro sessões. Em todas as quatro, a segunda execução obteve evidência para pelo menos um risco sem evidência na primeira. Isso ocorreu em duas das quatro sessões da primeira melhoria. É um indicador indireto da escolha de outra hipótese. A quinta melhoria encontrou oito problemas distintos e continuou sem acerto histórico no desenvolvimento. A primeira foi mantida como base para as duas melhorias seguintes.

A sexta melhoria mudou só o roteiro inicial. O investigador escolheu cedo uma combinação válida incomum e um caso próximo com outra expectativa. Nas duas missões históricas, o primeiro ensaio alcançou duas entradas distintas em cinco grupos de operações, contra três na primeira melhoria. Ao fim, ambas chegaram a 12 grupos. Foram 12 problemas distintos, três relatos inconclusivos e nenhum dos dois alvos históricos.

A sétima melhoria partiu da primeira e explicou os vínculos entre ação, verificação e risco antes do primeiro ensaio. Os dois erros de uso mais frequentes passaram de quatro para zero. Os 20 ensaios registraram operações. As verificações de efeito de fluxo mantiveram 14 vínculos. A sétima chegou a 14 problemas distintos, incluindo um dos dois defeitos históricos. Esse acerto foi confirmado pelas respostas registradas antes de outra falha interromper as asserções. Se o caso fosse inconclusivo, seriam 13 distintos e nenhum histórico. A versão também teve 31 verificações sem resultado, contra 16 na primeira melhoria, e cinco inconclusivos em 19 relatos. Uma data citada em uma hipótese descartada não constava do plano e foi excluída da análise. A prioridade dada à descoberta favoreceu a sétima para a segunda prova. A amostra não permite atribuir o acerto histórico à mudança de orientação. Dos 11 distintos confirmados pela primeira melhoria, nove também foram confirmados pela sétima. A sétima acrescentou cinco e deixou de apontar dois entre esses 11. Frente à versão inicial, manteve quatro dos seis, perdeu dois e acrescentou dez. São comparações de uma investigação por bloco em cada estratégia. As perdas podem decorrer da variação da investigação.

A oitava melhoria experimentou uma forma de conferir valores coletados antes de uma interrupção, sem repetir operações. Nas quatro missões foram 21 problemas distintos em 24 relatos, ante 14 em 19 na sétima, com três inconclusivos e nenhuma refutação. Os investigadores usaram 3.097.557 tokens em 17min 09s. Foram 6,78 distintos por milhão de tokens. Houve nove confirmações e dois inconclusivos nos 11 relatos que indicaram uma comparação interrompida. Todos os nove foram adicionais. Uma diferença de precisão que desapareceu na revisão corrigida continuou inconclusiva por ambiguidade do contrato. Uma leitura posterior não concede cobertura à asserção interrompida. Não é possível atribuir os nove relatos ao recurso sem saber quais seriam percebidos de outra forma.

A oitava encontrou o alvo inserido, perdeu os dois históricos e deixou de confirmar o acerto histórico da sétima. Com essa troca, o critério de escolha registrado antes dos ensaios preservou a sétima no projeto. A oitava fica em pesquisa. As duas têm uma única investigação por bloco de desenvolvimento. Não foi feita uma prova de transferência da oitava.

O prompt simples da V9 começou pela missão, com o executor inicial e acesso à ajuda. Foram 15 problemas distintos em 16 relatos. Acertou o mesmo alvo inserido da oitava e perdeu os dois históricos. Nos pares com a oitava, 13 problemas foram comuns, dois exclusivos do prompt simples e oito exclusivos da oitava. O prompt simples também superou os 14 distintos da sétima. A revisão da oitava e do prompt simples usou os mesmos avaliadores por bloco, com a ordem das sessões sorteada. As comparações com a inicial e a sétima usam investigações e pareceres anteriores. A variação entre investigadores e revisores pode influenciar os resultados. Os problemas adicionais foram confirmados no ambiente avaliado e podem envolver a aplicação de teste. Não atribuímos todos a defeitos do projeto de origem.

A nona melhoria pediu um caso comum, uma condição que preserva o resultado e outra que deve mudá-lo. Alcançou 13 problemas distintos em 15 relatos. Acertou o alvo de estoque, perdeu os dois históricos e teve dois inconclusivos, sem refutações. Houve uma verificação interrompida, contra 31 na sétima. Em uma execução, uma resposta 422 não continha o campo esperado. O erro se repetiu nas duas variantes. Na aplicação de estoque, outras duas reexecuções esgotaram o tempo permitido e ficaram fora dos testemunhos aceitos.

Nas duas missões históricas, a quantidade de grupos de comparações observadas com previsões iguais e diferentes passou de dois em nove na sétima para oito em 14 na nona. Exigindo que uma única dimensão diferente mude a cada comparação com o caso central, encontramos um grupo na nona e nenhum na sétima. Esse indicador avalia a estrutura das entradas e previsões. O contrato e o efeito precisam de revisão independente.

Na revisão cega conjunta, os mesmos revisores avaliaram a nona e os relatos anteriores da sétima em ordem sorteada. Dois relatos inconclusivos da sétima receberam confirmação como adicionais. Assim, a sétima teve 16 problemas distintos nessa releitura e 14 no parecer original. O quadro principal mantém os resultados originais. Na revisão conjunta, 11 problemas foram comuns às duas, cinco exclusivos da sétima e dois da nona. A nona não foi escolhida.

## Onde a exploração parou

Em 12 sessões dos dois blocos históricos de desenvolvimento, agrupamos as comparações diretas do corpo da resposta por sessão e sequência de operações. Dos 95 grupos, 25 tinham uma única entrada planejada. Em outros três havia variações, mas a execução não chegou à segunda comparação com entrada distinta. Os 67 restantes alcançaram ao menos duas. Uma comparação que falhou também foi alcançada. Mudar a entrada pode não mudar a condição de negócio. A contagem não demonstra que uma segunda entrada encontraria os defeitos perdidos.

## Transferência da primeira melhoria

Selecionamos uma família histórica por sistema em quatro sistemas separados integralmente do desenvolvimento. A prova manteve as versões da referência e da primeira melhoria congeladas. Foram previstas três investigações independentes por versão e por família. As repetições avaliam consistência sobre o mesmo defeito.

| Versão | Acertos históricos | Ao menos uma vez | Nas três tentativas | Adicionais | Distintos | Refutados | Inconclusivos | Tokens | Tempo somado |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Skill inicial | 1/12 | 1/4 | 0/4 | 30 | 15 | 0 | 6 | 8.448.638 | 39min 52s |
| Melhoria 1 | 3/12 | 1/4 | 1/4 | 32 | 16 | 0 | 8 | 8.567.235 | 42min 46s |

A referência acertou uma vez em 12 oportunidades (8,3%). A primeira melhoria acertou três (25%). Nos pares, houve dois ganhos e nenhuma perda. Todos os acertos correspondem à mesma família. A estabilidade foi de zero para uma das quatro famílias. O total de problemas distintos passou de 15 para 16. Das 17 ocorrências distintas entre versões, 14 apareceram nas duas. Apenas uma apareceu exclusivamente na referência e duas exclusivamente na melhoria. As revisões não refutaram nenhum relato, mas deixaram seis de 37 e oito de 43 inconclusivos. A reprodução da melhoria foi de 81,4% e os inconclusivos chegaram a 18,6%. O número pequeno de famílias e a concentração dos acertos impedem concluir que a vantagem se repete de forma ampla.

O preparo de outra seleção de quatro famílias revelou um erro de configuração no laboratório. A verificação usava o fuso geral mesmo quando havia um fuso específico para o controle. A correção respeitou o metadado original. A nova verificação confirmou o contraste, o controle e a repetição nos quatro casos. Nenhum caso da primeira seleção tinha essa configuração. Essa pré-verificação não conta como investigação.

## Transferência da sétima melhoria

A segunda prova compara a mesma referência e a sétima melhoria em quatro famílias novas nos mesmos sistemas da primeira. São quatro defeitos históricos distintos, com três tentativas por versão. Os dois estudos têm níveis de dificuldade próprios. Compare as versões dentro de cada estudo.

| Versão | Acertos históricos | Ao menos uma vez | Nas três tentativas | Adicionais | Distintos | Refutados | Inconclusivos | Tokens | Tempo somado |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Skill inicial | 8/12 | 3/4 | 2/4 | 43 | 24 | 0 | 5 | 9.143.209 | 49min 52s |
| Melhoria 7 | 10/12 | 4/4 | 2/4 | 43 | 25 | 0 | 5 | 8.759.791 | 48min 12s |

A detecção histórica passou de 8/12 (66,7%) para 10/12 (83,3%). A sétima ganhou em três pares e perdeu em um. Encontrou as quatro famílias ao menos uma vez. As duas versões acertaram as mesmas duas famílias nas três tentativas. Dos problemas distintos, 21 foram comuns, quatro surgiram apenas na melhoria e três apenas na inicial. O consumo total dos investigadores caiu 4,2%. O número de problemas distintos por milhão de tokens passou de 2,62 para 2,85. A precisão entre casos decididos atingiu a meta nesta amostra, sem refutações. Na sétima, 53 dos 58 relatos foram reproduzidos (91,4%) e cinco ficaram inconclusivos (8,6%). As perdas em duas tentativas, a estabilidade de 50% e a incerteza mantêm as respectivas metas pendentes.

Em dois acertos da inicial e cinco da sétima, outra verificação falhou depois que o teste do alvo já havia passado na aplicação corrigida. A revisão independente separou os passos conforme o protocolo. Uma conferência por código validou os sete contrastes. Em todos, a expectativa foi registrada antes da execução, o mesmo valor incorreto foi observado no original e na reexecução afetada, e a verificação correspondente passou na corrigida. Se fosse exigido que a execução corrigida inteira passasse, seriam seis acertos da inicial e cinco da sétima. A conclusão depende de avaliar o sintoma isolado. Uma reexecução da inicial teve erro técnico, sem servir de prova de confirmação.

O ganho líquido de dois acertos veio de uma única família. Em outra, as versões trocaram um ganho por uma perda. Nas duas tentativas sem acerto da sétima, o investigador deixou de escolher a operação relevante em uma e deixou de combinar a opção com a entrada necessária na outra. Esse diagnóstico descreve onde a investigação parou. Não prova que um roteiro diferente teria mudado a escolha.

## Aplicações de negócio adicionais

Para a próxima avaliação, quatro autores independentes criaram aplicações de laboratório sem acesso ao roteiro da skill nem aos resultados de desenvolvimento. Cada aplicação inclui cinco famílias com defeito e uma regra de controle. Os autores verificaram as seis regras em seis versões da aplicação, duas vezes. Uma nova conferência da matriz e dos arquivos validou as 288 verificações com 40 divergências esperadas. Ainda é preciso avaliar a independência entre as famílias e a gravidade.

A décima candidata parte da sétima e sugere verificar a persistência em nova leitura depois de uma operação que pode ter alterado o estado. Cálculos declarados independentes ficam de fora. O ensaio dirigido confirmou a utilidade da sugestão para dois erros de persistência. O protótipo passou em 137 testes. A sugestão teria se aplicado a apenas dois dos 216 experimentos de desenvolvimento examinados. Esse levantamento usa os fluxos cadastrados ao final das sessões e os limites de passos e tentativas. Ele não comprova que a sugestão apareceu nem que aumentou a descoberta.

Em duas aplicações inéditas, sorteamos duas famílias de defeito por aplicação e incluímos um controle em cada uma. Cada versão teve três tentativas por caso. Ao todo, 36 investigadores realizaram 180 experimentos. Duas outras aplicações continuam reservadas. Os alvos são sintéticos e ficam fora da taxa histórica.

A sétima encontrou dez problemas distintos, quatro alvos e seis adicionais. A décima encontrou os mesmos dez e mais dois. Em um deles, terminar um cadastro apagava dados já digitados para o próximo. No outro, o seletor mostrava opções indistinguíveis para registros diferentes. Cada descoberta exclusiva apareceu uma vez. Cada versão gerou 23 relatos adicionais aceitos. Dois revisores independentes agruparam os comportamentos após a revisão cega, um por sistema. Os 65 relatos aceitos nas duas versões representam 12 defeitos distintos no conjunto.

Nas 12 oportunidades com defeito por versão, a sétima acertou dez e a décima, nove. Houve oito acertos em comum, um ganho, duas perdas e uma falha em comum. As duas versões encontraram todos os quatro alvos pelo menos uma vez e apenas dois em todas as três tentativas. No primeiro sistema, os acertos passaram de cinco para seis em seis. No segundo, caíram de cinco para três em seis. Não houve relato refutado nem falso alerta nos seis controles por versão. A sétima teve sete relatos inconclusivos em 40, e a décima teve cinco em 37. Controles podem revelar outros defeitos da aplicação.

A taxa de acerto exato foi de 83,3% na versão 7 e 75% na 10. A meta é 90%. A estabilidade foi de 50% nas duas, também abaixo de 90%. Contando os relatos encaminhados em cada sessão, a reprodução foi de 82,5% e 86,5% e os inconclusivos foram 17,5% e 13,5%. As metas são pelo menos 98% de reprodução e no máximo 2% de inconclusivos. A precisão entre confirmados e refutados foi de 100% em ambas. Ela exclui os inconclusivos. As famílias são poucas e as três repetições do mesmo alvo não são três defeitos independentes.

Dois acertos da sétima dependem da comparação do passo exato. Em ambos, outra verificação falhou depois de o defeito desaparecer na revisão corrigida. Considerando somente experimentos que falham na versão afetada e passam por inteiro na corrigida, a sétima teria oito acertos e a décima, nove. Essa diferença de critério muda a ordem. Mantivemos a regra registrada antes da prova.

Entre as perdas, houve um ensaio que verificou o estado de rascunho mas deixou de tentar a ação decisiva nesse estado. Em outros, o relato comprovava a direção inversa de uma operação, o passo necessário não foi citado ou a execução foi interrompida ao ler um campo inexistente. A sétima teve um erro técnico na investigação e seis nas reexecuções. A décima teve três e sete. Esses experimentos não foram usados como comprovação.

Detectamos 12 sugestões novas nos registros visíveis da décima. O registro das orientações estava disponível em 60 dos 72 experimentos com saldo para continuar. Duas sugestões foram seguidas pela conferência do mesmo efeito na tela antes de outra mudança. As duas conferências passaram. Em uma terceira sessão houve uso posterior do item e nas outras nove a verificação tratou de outro efeito. A primeira contagem ignorou verificações que leem a tela diretamente e foi corrigida. Não encontramos ligação direta entre as sugestões e os dois defeitos exclusivos.

A sétima usou 12.239.401 tokens em 65min 42s somados, e a décima, 12.281.395 em 64min 04s. Foram 0,82 e 0,98 defeito distinto por milhão de tokens, respectivamente. A décima merece uma nova comparação por ter ampliado as descobertas. A perda de acertos exatos, a sensibilidade ao critério de comparação e a falta de comprovação histórica dessa mudança mantêm a sétima como versão do projeto.

## Aplicação de negócio com tela, API e persistência

Um curador independente preparou uma aplicação sintética sem consultar as instruções ou os resultados de desenvolvimento da skill. O estudo usa duas famílias inseridas e um controle, com três repetições por estratégia em cada bloco. A prova de negócio tem denominadores próprios e não entra na taxa de detecção histórica.

| Versão | Acertos | Famílias nas três tentativas | Controles com falso alerta | Adicionais | Inconclusivos | Tokens | Tempo somado |
|---|---:|---:|---:|---:|---:|---:|---:|
| Skill inicial | 5/6 | 1/2 | 0/3 | 0 | 2 | 6.395.685 | 31min 21s |
| Melhoria 1 | 5/6 | 1/2 | 0/3 | 2 | 1 | 6.409.817 | 31min 23s |

As duas versões confirmaram cinco de seis oportunidades. Houve um ganho e uma perda em pares diferentes. Dois pareceres iniciais aceitavam todos os relatos dos alvos. Uma auditoria encontrou uma execução com erro técnico usada como prova. A arbitragem cega reavaliou o grupo inteiro e deixou uma ocorrência por versão inconclusiva. No controle, a melhoria demonstrou em duas sessões um mesmo problema adicional. A gravação era concluída, mas, se a releitura falhasse, o painel continuava exibindo o estado anterior. A versão inicial apresentou uma suspeita semelhante, sem reprodução suficiente. Foram três execuções por versão de um único controle. Nenhum relato foi refutado.

## Terceira prova histórica em sistemas reservados

A terceira prova comparou a versão inicial e a 24 em quatro sistemas que ficaram fora do desenvolvimento. Cada um recebeu uma família histórica nova e três pares de investigações abertas. Todos tiveram a mesma missão dentro do par, o mesmo acesso a documentos e fontes e o mesmo orçamento. Quatro revisores independentes, um por sistema, avaliaram as reexecuções sem conhecer as versões.

Cada versão encontrou 23 problemas distintos. Foram 18 em comum e cinco exclusivos de cada versão. A inicial confirmou três famílias históricas e 20 problemas adicionais. A 24 confirmou duas famílias históricas e 21 adicionais. Na inicial, sete problemas apareceram apenas uma vez, sete em duas repetições e nove nas três. Na 24 foram quatro, dez e nove. Os adicionais podem ocorrer tanto na versão que tem o alvo quanto na corrigida.

A versão inicial acertou o alvo em 5 das 12 oportunidades (41,7%) e perdeu sete. A 24 acertou em 4 de 12 (33,3%) e perdeu oito. As duas acertaram em três pares e perderam em seis. A versão 24 acertou sozinha em um par e a inicial em dois. A 24 teve mais acertos em um sistema, empatou em um e teve menos em dois. A inicial confirmou uma das quatro famílias nas três repetições. A 24 não confirmou nenhuma nas três.

Cada versão teve quatro acertos com contraste automático do ensaio inteiro. A inicial teve mais um confirmado por comparação manual. O verificador antigo exigia uma asserção sobre um campo da resposta e não conseguiu avaliar esse formato. Guardamos o erro e conferimos a leitura isoladamente. O controle dos passos 7 e 8 passou nas duas variantes. A leitura do passo 9 mudou entre as variantes conforme a regra. A falha no passo 11 comparava outra resposta. Um revisor independente confirmou o caso. Exigindo sucesso automático do ensaio inteiro na variante corrigida, ambas teriam quatro acertos.

Dois outros revisores avaliaram separadamente os 15 diagnósticos de perda, com as versões ocultas. Ambos classificaram as 15 perdas como falha na escolha da condição, dos dados ou da sequência. Os investigadores tinham chegado à área relevante. Essa análise usa os pareceres originais e não permite saber quais ideias o agente descartou antes de agir.

A inicial confirmou 48 de 58 relatos, com dez inconclusivos e 82,8% de reprodução. A 24 confirmou 51 de 62, com 11 inconclusivos e 82,3% de reprodução. Nenhum relato foi refutado ou considerado duplicado dentro de uma sessão. A precisão entre relatos decididos foi de 100% nas duas versões. Os inconclusivos superaram o limite de 2% nas duas.

A inicial usou 8.970.916 tokens, com 8.298.752 de entrada em cache, 564.467 de entrada nova e 107.697 de saída. A 24 usou 8.950.386, com 8.240.512 em cache, 603.111 de entrada nova e 106.763 de saída. Foram 60 ensaios de cada lado e 882 e 881 passos planejados, respectivamente. Não houve erro de ensaio original ou de reexecução registrado pelo executor. As sessões somaram 46 min 28 s na inicial e 46 min 21 s na 24. O rendimento foi de 2,56 e 2,57 problemas distintos por milhão de tokens. Os custos cobrem os investigadores.

Retirando um sistema de cada vez, o resultado da inicial variou de dois a cinco acertos em nove oportunidades. O da 24 variou de dois a quatro em nove. As repetições compartilham a mesma família. A amostra é pequena para atribuir a diferença de um acerto à mudança na skill. Seriam necessários 11 acertos em 12 para atingir as metas de 85% de detecção histórica e 90% de transferência. A rodada não contém controles saudáveis nem casos críticos confirmados. Ainda falta a avaliação ampla com 100 famílias em pelo menos cinco sistemas, dez controles e três repetições por alvo.

Um investigador enviou à coordenação uma mensagem parcial com suspeitas funcionais. Os revisores não receberam essa mensagem. As versões já estavam congeladas e as suspeitas ficaram fora das orientações de desenvolvimento.

Atualizamos o inventário após 338 investigações. Das 108 famílias potenciais e 15 controles da seleção anterior, retiramos as quatro famílias usadas agora. Dois revisores examinaram 32 itens com possibilidade de sobreposição e 368 títulos de relatos. Ambos apontaram dúvida nas mesmas cinco famílias e em um controle. Restam 99 famílias potenciais e 14 controles. Dessas famílias, 50 estão em sistemas que ficaram fora do desenvolvimento e 49 estão em sistemas conhecidos dos desenvolvedores da skill. Ainda é preciso confirmar a admissão técnica e a gravidade. Essa triagem não certifica ineditismo.

## Segunda leitura do plano na proposta 36

Testamos uma segunda leitura independente antes da execução. Usamos os nove planos iniciais da versão 24 nos três sistemas com defeito escolhido da rodada 34. Cada plano foi entregue a dois novos agentes GPT-6.2 Sol High. Um fez revisão livre. O outro procurou uma suposição que todos os testes poderiam deixar passar e uma obrigação do produto ausente no plano. Cada agente podia sugerir até dois testes. Não recebeu respostas da aplicação. Os 18 entregaram duas propostas cada um, dentro do tempo.

Seis avaliadores GPT-6.2 Sol XHigh julgaram as ideias sem conhecer o método usado, dois por sistema. Na revisão livre, concordaram que 17 das 18 propostas eram viáveis e acrescentavam uma distinção funcional. Na guiada, houve consenso nas 18. A única discordância foi sobre a viabilidade de um teste da revisão livre. Os avaliadores concordaram em todos os julgamentos de acerto do alvo.

Na revisão livre, 1 de 9 planos recebeu uma sugestão capaz de antecipar o alvo. Na guiada foram 2 de 9. A guiada venceu um par, empatou oito e não perdeu nenhum. Todos os acertos foram na cooperativa. Nos dois sistemas históricos, cada método ficou em zero de seis oportunidades. Para avançar à execução era preciso ganhar pelo menos duas oportunidades e antecipar alvos em ao menos dois sistemas, preservando o número de propostas elegíveis. A 36 ficou em pesquisa. Este estudo comparou dois estilos de revisão. Não mediu o benefício de acrescentar um agente à investigação. Nenhuma das 36 sugestões conta como defeito confirmado.

Uma contagem posterior mostrou que cinco dos seis autores de sugestões sobre formulários incluíram a validação de datas e os seis autores do outro sistema histórico incluíram a leitura de intervalos. Foram consideradas menções explícitas nos passos sugeridos. As propostas podiam abordar regras distintas na mesma operação. Esta concentração ajuda a orientar a próxima pesquisa, sem provar por que os agentes escolheram esses cenários.

A revisão livre consumiu 702.419 tokens, com 612.736 em cache, 76.869 de entrada nova e 12.814 de saída em 5 min 04 s somados. A guiada usou 703.223 tokens, com 606.848 em cache, 85.187 de entrada nova e 11.188 de saída em 4 min 31 s somados. Os seis julgamentos usaram 1.491.160 tokens, com 1.251.968 em cache, 217.496 de entrada nova e 21.696 de saída em 8 min 26 s somados. O trabalho paralelo dos 24 agentes ocupou uma janela de 6 min 57 s. São custos da pesquisa de planejamento, separados dos custos das 434 investigações.

## Interferência entre cálculos na proposta 35

Uma segunda análise de 24 sessões antigas com a 24 mostrou que em validação de formulários, de 118 sequências de operações diferentes contadas uma vez por sessão, só três surgiram depois do primeiro ensaio. No sistema de datas foram 46 de 162. A contagem usa os nomes das operações e etapas de cálculo que chegaram a produzir observação. Uma entrada diferente pode percorrer a mesma sequência e ainda testar uma nova regra. O dado não permite concluir que houve repetição inútil.

Um especialista independente propôs verificar se um cálculo influencia indevidamente outro. Primeiro, comprovar duas respostas previstas e distintas para a mesma operação. Depois, se houver risco de interferência e o contrato garantir independência, repetir o primeiro cálculo antes e depois do segundo. O protótipo faz uma recomendação a partir das referências dos testes, sem repetir ações por conta própria.

O teste do novo comportamento falhou antes da implementação e os 138 testes selecionados passaram depois. Na reconstrução de 228 sessões de desenvolvimento, 165 tinham cadastro e planejamento recuperáveis e 45 também tiveram um primeiro ensaio aprovado com saldo. Sob as condições propostas, a nova sugestão não apareceria nenhuma vez. Mesmo ignorando a concorrência com outras orientações e a presença de fluxos, apareceria só uma vez. Nas 60 sessões da versão instalada, nenhuma. O protótipo ficou na pesquisa, sem integração ao roteiro nem campanha de descoberta. O trabalho do especialista somou 207.331 tokens, com 182.016 em cache, 21.758 de entrada nova e 3.557 de saída em 1 min 22 s.

## Duas regras aplicadas à mesma decisão

A versão 34 encontrou 13 problemas distintos e a 24 encontrou 11. Dez apareceram nas duas. A 34 achou mais problemas adicionais, mas perdeu uma oportunidade de detectar o alvo conhecido. Mantenho a 24 instalada. A rodada é de desenvolvimento e não comprova generalização.

Em 24 investigações históricas anteriores da 24, foram registrados 124 riscos antes do primeiro ensaio. Desses, 98 receberam prioridade alta. Nenhum risco novo foi cadastrado depois. Houve 92 decisões de priorização e os agentes podiam mudar de cenário mantendo o mesmo risco. Dois dos 24 testes de descoberta acertaram o alvo. Nos dois casos a primeira execução já tinha lido o dado decisivo, mas interrompeu a comparação e a confirmação veio mais tarde.

A 34 mudou o roteiro da skill e a orientação inicial. Pediu ao investigador que previsse como duas regras se aplicam juntas e procurasse uma comparação que desligasse só uma delas. Fizemos três pares por sistema em quatro sistemas, com GPT-6.2 Sol High, acesso ao manual e à aplicação local, sem código-fonte. Cada investigação contou com cinco ensaios, 80 passos e 15 minutos. Os revisores trabalharam com GPT-6.2 Sol XHigh. Doze revisaram os pares, quatro agruparam as manifestações do mesmo defeito e oito examinaram os planos iniciais, dois por sistema, sem ver resultados. Os 48 papéis tiveram sessões separadas. A ordem das versões foi alternada. Os 136 testes automatizados selecionados passaram. Três arquivos que criam commits temporários ficaram de fora.

O ganho ficou claro no planejamento. Os dois leitores identificaram uma comparação que isolava uma condição em 11 dos 12 planos da 34, ante 6 de 12 na 24. Em outro plano da 24 houve discordância. Todos os planos combinavam regras e previam efeitos. Nenhum dos nove planos iniciais elegíveis por versão já continha o cenário capaz de demonstrar o alvo. Nenhum dos riscos iniciais descrevia a condição decisiva junto com o efeito. Melhorar a comparação deixou em aberto a escolha do problema a investigar.

As duas versões perderam os dois alvos históricos nas seis oportunidades de cada lado. Na validação de formulários, os agentes chegaram às cores e alguns variaram a opacidade, mas faltou testar um decimal válido com mais de duas casas. Em datas, trabalharam com durações sem verificar se a exportação de horário conservava os algarismos exigidos quando a apresentação mudava. Cada sistema histórico rendeu cinco problemas distintos na 24 e seis na 34. Entre os exclusivos da 34 estão um número acima do limite aceito em uma configuração regional e um intervalo aceito com três datas. A 24 foi a única a confirmar a aceitação de uma duração sem valor depois do marcador PT.

Na cooperativa, a 24 encontrou o erro de ocupação em duas de três oportunidades e a 34 em uma de três. Em duas das três perdas, o agente alterou a quantidade e mudou também a fornada. Na outra, reservou uma encomenda substituta. Uma sessão da 34 terminou com os cinco ensaios aprovados sem ter exercitado a condição necessária. No controle de locações, a 24 apresentou um relato inconclusivo por falta de prova da conclusão de uma atualização. A 34 não apresentou relatos. Não houve alerta refutado no controle.

Cada versão teve 19 relatos confirmados, dois inconclusivos, nenhuma duplicata interna e nenhuma refutação. A precisão foi de 100% entre os decididos e a reprodução de 90,5% entre os 21 relatos de cada lado. A 24 acertou 2 de 9 oportunidades com alvo e a 34 acertou 1 de 9. Nenhuma encontrou algum dos três alvos em todas as repetições. A 34 ganhou três pares em quantidade de confirmações, perdeu dois e empatou sete. Retirando um par de cada vez, a vantagem em problemas distintos variou de zero a três. Um grupo teve opiniões divergentes sobre os minutos de um deslocamento de fuso. Sem esse grupo, foram 10 distintos na 24 e 12 na 34. O ganho é sensível à amostra.

Cada versão usou 959 passos. As comparações interrompidas caíram de 110 em 414 na 24 para 70 em 420 na 34. Os erros técnicos aumentaram de cinco para seis na execução e de dez para doze nas reexecuções. Nenhum ensaio com erro técnico serviu como prova. As duas versões acabaram com 67 riscos registrados antes do primeiro ensaio em suas 12 sessões. Depois vieram mais dois na 24 e seis na 34.

Os 24 investigadores consumiram 14.407.375 tokens, sendo 13.299.968 em cache, 909.420 de entrada nova e 197.987 de saída. Foram 23 min 14 s entre o início do primeiro e o fim do último, com trabalho em paralelo. A 24 obteve 1,57 problema distinto por milhão de tokens e a 34 obteve 1,76. Incluindo os 24 revisores e dois especialistas de diagnóstico, a rodada usou 21.849.899 tokens, com 19.892.736 em cache, 1.682.828 de entrada nova e 274.335 de saída em uma janela de 37 min 44 s. A coordenação não entra nesses valores.

Em separado, dois curadores revisaram 34 novos registros de títulos e decisões frente a dez famílias que poderiam ter sido expostas. Uma ficou de fora por dúvida de um revisor, levando o inventário anterior a 98. Dois autores independentes criaram aplicações sintéticas de reserva. Uma foi excluída antes da execução por reprovação na leitura estática, mesmo com parecer conjunto favorável. A outra passou em 24 ensaios de API e três verificações de abertura e recarga de tela. Dois novos revisores compararam suas duas famílias com as 98 anteriores e ambos as consideraram distintas. A autoria e a curadoria usaram 1.309.940 tokens em nove agentes, sendo 1.147.136 em cache, 122.565 de entrada nova e 40.239 de saída em 14 min 41 s somados.

Na rodada 34, havia 100 famílias candidatas, 52 em sistemas fora do desenvolvimento e 48 em sistemas já exercitados, além de 14 controles. Essa é uma contagem preliminar. Ainda faltam confirmar elegibilidade, gravidade, independência e reprodução de todo o acervo antes da prova cega. Nenhum resultado de referência dos novos materiais foi usado para treinar ou pontuar a skill.

## Mudanças simultâneas na proposta 33

O agente pode variar dois fatores de uma vez e deixar de perceber que seus efeitos se compensam. A proposta 33 procura, entre cálculos comparáveis já verificados, duas entradas com exatamente dois valores diferentes e a mesma resposta. Se nenhuma das mudanças foi exercitada separadamente, recomenda conferir uma delas com uma previsão independente. A ferramenta mostra apenas onde estão as observações. Não inventa um resultado nem envia uma nova ação. Essa proposta só trata cálculos, sem substituir as sugestões existentes ou resolver o problema das sequências com estado.

Os 140 testes selecionados passaram. Na reconstrução com 204 sessões anteriores de desenvolvimento, 147 permitiam recuperar o planejamento e 49 tinham pelo menos um ensaio aprovado com saldo suficiente. Em 86 momentos de decisão, a nova orientação não apareceu nenhuma vez. Mesmo aceitando ensaios com divergência e sobreposição com recomendações existentes, só quatro sessões teriam recebido sugestões. Essa simulação não mede descoberta. A 33 permaneceu em pesquisa.

Nas 36 investigações da 24 em quatro estudos anteriores, cinco dos sete acertos exatos foram comprovados no quarto ou quinto ensaio. Nos quatro sistemas novos, foram três dos oito. O ensaio citado como evidência pode vir depois da primeira suspeita. Em 15 das 36 sessões novas foram acrescentados riscos após o primeiro ensaio. Nenhum dos 20 ensaios vinculados a riscos novos foi citado como prova de um achado aprovado. Isso não exclui adaptações de dados ou estratégia dentro de uma hipótese anterior. A próxima pesquisa deve examinar como escolher condições independentes antes da primeira execução.

## Momento da decisão em quatro aplicações sintéticas

A versão 24 acertou 8 de 9 oportunidades com defeito. As versões 28 e 32 acertaram 7 de 9 cada uma. As três descobriram os três defeitos inseridos pelo menos uma vez e só dois deles nas três tentativas. A 28 encontrou ainda um quarto defeito, espontâneo. O protocolo exigia ampliar as descobertas sem perder acertos exatos. A 28 perdeu um acerto e a 32 também, sem trazer um problema novo. Mantivemos a 24 instalada.

Criamos quatro aplicações sintéticas com autores distintos. Outros quatro revisores avaliaram o contrato e o isolamento dos oito erros inseridos. Antes das investigações, 96 execuções de API conferiram as demonstrações e os controles em estados limpos. As 12 instalações passaram na abertura e na recarga da tela. Em uma conferência posterior de navegação, três tentativas leram a tela antes do fim da transição. Com a espera pela área visível, as 12 passaram. Nenhuma aplicação foi alterada.

A rodada de desenvolvimento usou uma variante com defeito em cada um dos três primeiros sistemas e a versão normal no quarto. Três repetições por sistema, em ordem alternada, com agentes independentes GPT-6.2 Sol High, missão aberta, manual e sem fontes. Foram 36 investigações e 180 ensaios. As versões estavam congeladas antes da leitura dos casos. Cada sessão admitia cinco ensaios, 80 passos e 15 minutos. Doze revisores avaliaram os trios às cegas e quatro agruparam as repetições de um mesmo problema. Um investigador enviou à coordenação uma observação parcial, mantida fora dos pareceres e das orientações.

Na escola, as nove investigações perceberam que a presença geral incluía faltas justificadas no denominador. Na distribuição de publicações, as nove encontraram a perda da alteração anterior de endereço quando a mais recente era cancelada. Na cooperativa, só quatro das nove encontraram a ocupação incorreta após aumentar a encomenda e voltar à mesma fornada. A 24 acertou duas vezes, a 28 e a 32 uma vez cada. Nas cinco perdas, os agentes também trocaram de fornada. Nenhuma dessas cinco reexecuções apresentou uma diferença de resposta de API entre versões no trecho comum observado. A primeira lacuna comprovada foi a escolha da sequência.

No controle de locações, só uma das nove investigações encontrou o problema adicional. A 28 mostrou uma locação recebida que já estava na fila do serviço, mas faltava no seletor ao abrir Faturamento em uma página carregada antes do recebimento. Dois revisores independentes aceitaram o relato. A regra prevê a emissão após o recebimento integral, sem especificar o prazo de atualização da tela. O primeiro teste isolado do operador falhou quatro vezes por omitir a criação da locação feita antes na sessão. Repondo a preparação, o operador confirmou quatro vezes a ausência na tela, inclusive após 1,6 segundo, e a presença após recarregar. Se retirarmos esse único trio, a vantagem da 28 em problemas distintos desaparece.

Os 23 relatos foram aceitos e reproduzidos, com zero refutados, inconclusivos e duplicatas dentro das sessões. As 36 reexecuções completas terminaram. Houve sete ensaios com erro técnico e 14 erros nas repetições em duas variantes. Cinco erros originais foram de tempo esgotado. Os outros envolveram uma ação sem valor para guardar e uma espera de rede sem conclusão. Os pareceres só aceitaram testemunhos sem erro técnico. Um ensaio com erro continuou registrado mesmo quando outro confirmou o problema.

A 32 perguntava quando uma decisão passa a valer. Oito leitores independentes, dois por sistema, examinaram o que de fato aconteceu. Nos 36 registros ambos os leitores viram pelo menos uma mudança acompanhada de verificação e uma conferência em outra área. Nenhuma sessão obteve concordância dos dois sobre uma comparação completa da mesma mudança antes e depois da decisão, com dados independentes. Houve uma discordância sobre esse ponto na 24. A reconstrução das sugestões da 28 foi possível em seis de suas 12 sessões, incluindo a do achado adicional. Nessas seis, a sugestão nova não apareceu. Não há base para atribuir a descoberta à orientação.

Os 36 investigadores consumiram 23.487.917 tokens, com 21.804.800 em cache, 1.403.650 de entrada nova e 279.467 de saída. A investigação ocupou 32 min 35 s de relógio com paralelismo. Os tempos somados por versão foram 38 min 21 s na 24, 39 min 9 s na 28 e 38 min 56 s na 32. Com autores e revisores, os 69 agentes consumiram 33.806.493 tokens em uma janela de 50 min 4 s. Essa soma exclui a coordenação e processamentos locais.

O inventário considera agora 410 investigações. Os quatro sistemas novos são exclusivos do desenvolvimento. A conferência de identificadores de sistemas e famílias preservou as seis exclusões anteriores. Restam 99 famílias potenciais, 50 em sistemas externos ao desenvolvimento, e 14 controles. A admissão e a independência ainda precisam ser demonstradas. Nenhum dos oito defeitos sintéticos foi acrescentado à reserva.

## Casos que ativam e desativam uma regra

A versão 29 errou ao escolher os casos, mesmo acertando o resultado esperado de cada um dos 36 que escolheu. A proposta 30 usa as condições do contrato. O agente informa os fatores que pode variar, os valores que precisam ocorrer juntos para ativar cada regra e as combinações proibidas. Se um prazo especial depende do ponto de retirada e do dia, por exemplo, o planejador pode sugerir o caso com as duas condições, outro trocando só o ponto e um terceiro trocando só o dia. A resposta mostra quais regras ficaram de fora e quais condições ainda não têm uma comparação desse tipo.

A 30 começa pelas combinações que ativam mais regras ainda sem exemplo e tenta preencher uma vaga de cada vez. Na conferência com três fatores de dois valores e quatro vagas, usamos 325 pares de regras, oito ordens de valores por par e 70 maneiras de escolher os quatro casos. A escolha da 30 atingiu o melhor número de condições isoladas, preservando as regras ativadas, em 2.408 das 2.600 ordenações. Em 24 dos 325 pares, mudar a ordem dos valores mudou a qualidade da seleção. As ordenações repetem as mesmas regras. Não são 2.600 defeitos.

Com a proposta 31, quando há até 4.096 maneiras de escolher o conjunto de casos, a ferramenta compara todas. Maximiza primeiro as regras ativadas, depois as condições isoladas. Em espaços maiores usa a estratégia da 30. A correção atingiu o máximo em todas as 2.600 ordenações da amostra que motivou a mudança. A conferência com alternativas de três valores e combinações proibidas também coincidiu com a enumeração independente. Isolar uma condição entre as entradas ainda exige conferir qual resultado ela deveria produzir e se outra regra pode esconder o erro.

Antes da mudança, cinco testes de comportamento falharam na 30. Corrigimos duas expectativas dos testes sobre a ordem de empates e de listagem. A 31 teve dois testes que falharam antes da correção. As baterias finais passaram em 142 e 145 testes selecionados, respectivamente. Os três arquivos de teste que fazem commits temporários foram excluídos. As duas propostas ficaram isoladas do projeto e foram congeladas antes da criação dos exercícios.

O estudo usou três contratos inéditos com dados sintéticos. Três autores elaboraram os exercícios e outros três revisores conferiram os resultados. Cada contrato admitia 18 entradas e tinha três versões com erros definidos separadamente. Cada investigador podia escolher até quatro casos. Para diferenciar uma versão com erro, o plano precisava prever corretamente uma entrada em que ela falharia e uma outra que serviria de controle. As respostas dos produtos ficaram ocultas. O estudo mede a escolha de casos antes de executar. Não entra nas 374 investigações nem na reserva.

A comparação principal manteve as versões 24 e 30. Antes da criação dos contratos, incluímos a 31 como comparação secundária e guardamos o desenho inicial. Cada versão ocupou cada posição uma vez por contrato. Foram 27 planos de agentes diferentes com GPT-6.2 Sol High, três repetições por contrato e versão. Os resultados só foram abertos após a entrega de todos os planos.

A 24 distinguiu 26 das 27 oportunidades. A 30 conseguiu 21 e a 31 conseguiu 25. Todas alcançaram os nove erros em pelo menos uma repetição e acertaram 36 de 36 resultados esperados. Nos três exercícios, a 24 repetiu oito detecções nas três tentativas, a 30 repetiu cinco e a 31 repetiu sete. Em todas as perdas faltou selecionar uma entrada que ativasse o erro. Para dar contexto à dificuldade, uma escolha uniforme de quatro casos com as previsões corretas conhecidas acertaria em média 13,08 das 27 oportunidades. Essa média resulta da enumeração das 3.060 seleções por contrato.

Em consumo de material de impressão, a 24, a 30 e a 31 obtiveram nove, seis e nove acertos em nove. Nas mudanças de estado de legendagem, foram nove, seis e oito. Na modalidade de exibição de eventos, foram oito, nove e oito. Contra a 24, a 30 ganhou um par, perdeu cinco e empatou três. A 31 ganhou um, perdeu dois e empatou seis. Contra a 30, a 31 ganhou quatro, perdeu um e empatou quatro. Cada candidata precisava superar a 24 em três oportunidades sem perder variedade, estabilidade ou precisão. A 24 ficou a um ponto do máximo, o que inviabilizou esse ganho na amostra. Preservamos o critério. As duas também tiveram menos acertos e menor estabilidade. Nenhuma avança para ensaio completo por este resultado.

Todos usaram o planejamento e os 18 investigadores das candidatas usaram a função nova. Entre as 36 entradas entregues por versão, 14 da 30 e dez da 31 coincidiram literalmente com uma sugestão da respectiva sessão. A 24 testaria 17 entradas diferentes entre as repetições, a 30 testaria 18 e a 31 testaria 20. Reconstituímos as sugestões após o encerramento. Se o agente adotasse integralmente as quatro linhas indicadas e acertasse todas as previsões, a 30 distinguiria 15 oportunidades e a 31 distinguiria 13. A busca exata foi usada nas nove sessões da 31. Esse diagnóstico posterior reforça a limitação de otimizar condições isoladas. Os agentes encontraram combinações mais reveladoras ao escolher os próprios casos.

Houve oito tentativas de plano recusadas na 30 em cinco sessões, e nove na 31 em seis sessões. Nove tentativas usaram listas de alternativas em uma condição, sete excederam oito regras e uma incluiu o campo de tentativas anteriores da matriz. A mensagem sobre esse campo também aparecia em erros de formato de regra. Não houve comandos recusados na 24 nem sessões acima do tempo no estudo. Os planos da 24 consumiram 898.204 tokens, com 819.200 em cache, 63.827 de entrada nova e 15.177 de saída em 5 min 56 s somados. A 30 consumiu 1.121.807, com 1.021.952 em cache, 80.002 de entrada nova e 19.853 de saída em 7 min 43 s. A 31 consumiu 1.149.850, com 1.011.968 em cache, 118.801 de entrada nova e 19.081 de saída em 7 min 31 s.

Após as 374 investigações, dois revisores compararam os 91 registros de títulos e veredictos acrescentados desde a triagem anterior com as dez famílias que podiam ser afetadas. Nenhum deles indicou exposição nova. As seis exclusões anteriores por dúvida ou risco de repetição permanecem. Continuam 99 famílias potenciais, 50 em sistemas fora do desenvolvimento e 49 em sistemas já exercitados, e 14 controles. A avaliação ampla requer admissão independente e novas famílias. A triagem não comprova excelência.

## Comparação das versões 24 e 28

Fizemos três pares em cada um de quatro sistemas, totalizando 24 investigações e 120 ensaios. Todos os agentes consultaram os manuais. Foram 18 leituras na 24 e 20 na 28, sem acesso ao código dos produtos. Doze revisores avaliaram os pares sem conhecer as versões. Quatro outros agruparam os sintomas repetidos. As versões investigaram os mesmos sistemas de desenvolvimento, com o mesmo orçamento.

A 24 confirmou nove problemas distintos. A 28 confirmou dez. Sete foram comuns. No sistema de validação, foram seis distintos de cada lado. No sistema de datas foram dois contra três. A 24 foi a única a confirmar, por exemplo, a recusa de uma configuração de caracteres para XML. A 28 foi a única a confirmar a aceitação de uma duração formada apenas pelo marcador de início. Os dois grupos encontraram um problema em estoque e nenhum no controle de manutenção.

No número de problemas confirmados por sessão, a 28 venceu três pares e empatou nove. Na comparação do total de distintos, a diferença variou de zero a dois ao retirarmos um par de cada vez. Sem o controle, continua nove contra dez. Houve discordância entre relatos sobre a aceitação de um número no formato JSON com uma opção para valores primitivos. A 24 teve um relato inconclusivo e a 28 teve dois aceitos para esse sintoma. Mantivemos os pareceres. Sem esse único grupo com avaliações divergentes, há empate em nove.

Nenhuma versão encontrou os alvos históricos nas seis oportunidades de cada lado. Das 29 consultas sobre validação de cores, somente uma mencionou opacidade e usou um valor malformado. Nenhuma verificou a precisão de um valor válido com mais de duas casas. Das 46 consultas diretas sobre durações, 21 foram da 24 e 25 da 28. Nenhuma combinou exportação de horário ISO com mudança na numeração. Nos dois sistemas, o registro mostra que as condições dos alvos não foram exercitadas.

As duas versões acertaram nas três repetições do defeito inserido em estoque. Depois da expedição, o saldo físico caiu e a reserva não foi liberada. Uma confirmação da 24 dependeu de conferir manualmente os passos. A reserva ficou em 40 na afetada e caiu para 20 na corrigida, com a mesma saída de 20 nas duas. A reabertura confirmou os saldos. Exigindo apenas contraste automático do ensaio inteiro sobrariam dois acertos na 24 e três na 28. No controle, a 24 apontou um lançamento ausente em uma ordem já cancelada. A documentação não esclarecia se o histórico restaurado precisava conter esse lançamento. O relato ficou inconclusivo.

Pelo critério original, foram três acertos em nove oportunidades nas duas versões e uma família estável em três. Não há dados de gravidade crítica. Entre todos os sintomas confirmados, seis da 24 e sete da 28 apareceram em pelo menos duas das três investigações. Três e quatro, respectivamente, apareceram nas três. A 24 reproduziu 18 de 22 relatos, com quatro inconclusivos. A 28 reproduziu 21 de 23, com dois inconclusivos. Foram 81,8% e 91,3% de reprodução. Nenhum relato foi refutado ou duplicado dentro de uma sessão. A precisão entre os decididos ficou em 100% nas duas versões.

A reconstrução foi possível nas 12 sessões da 28 e em nove da 24. Três sessões da 24 tiveram novos planos após o primeiro ensaio e ficaram fora dessa análise específica. A opção adicional foi aplicável em duas sessões da 28 e em nenhuma das nove da 24. Houve uma comparação posterior ligada à operação sugerida. Os dois revisores independentes concordaram que essa comparação, no quinto ensaio, confirmou um efeito já observado no segundo. O segundo ensaio trouxe um contraste diferente do primeiro, mas as verificações foram interrompidas. O plano já mencionava variar valores primitivos antes da primeira execução. Não sabemos se a sugestão influenciou a escolha. O estudo não demonstra que a mudança gerou uma hipótese nova.

A 24 consumiu 6.399.950 tokens, com 5.952.000 em cache, 353.350 de entrada nova e 94.600 de saída em 38 min 12 s somados. A 28 consumiu 6.167.077, com 5.628.928 em cache, 438.492 de entrada nova e 99.657 de saída em 40 min 29 s. O rendimento foi de 1,41 e 1,62 problema distinto por milhão de tokens. A 24 teve seis erros de execução original e a 28 teve sete. Incluindo indisponibilidade do adaptador e erros de reexecução, houve seis e nove ensaios com problemas técnicos. Nenhum relato teve esses ensaios como prova principal. Ficaram sem executar 105 e 103 passos, respectivamente.

A 28 passou na regra de triagem por ganhar um problema distinto sem perder detecção exata, precisão ou reprodução. A vantagem desaparece quando retiramos o sintoma em discussão. A nova opção teve alcance limitado. A 28 permanece candidata a confirmação independente e a 24 continua no projeto.

## Escolha de casos por previsões concorrentes

Em 176 investigações de desenvolvimento, não houve uso bem-sucedido do comando map. Em 175, o comando plan já aparecia antes do primeiro run aceito. Na 24, as 18 sessões usaram plan nessa fase e citaram, em média, 3,9 dos 4,9 riscos registrados no primeiro ensaio. Citar o risco não comprova que a condição foi testada.

A 29 permite registrar previsões em plan. O investigador imagina dois erros que passariam pelo exemplo comum e prevê a resposta de cada um para diferentes entradas. A ferramenta procura o menor conjunto de até duas entradas que separa a resposta correta do maior número dessas alternativas. Indica também um possível controle. A escolha depende das hipóteses formuladas pelo investigador. Antes da implementação, quatro testes falharam. A bateria final teve 142 testes selecionados aprovados, incluindo a conferência de 125 configurações. Os testes que fazem commits temporários ficaram de fora.

Depois do congelamento, três autores criaram regras inéditas. Outros três revisores conferiram as 18 entradas de cada regra e os resultados corretos e alterados. Em cada exercício havia três versões com erro. Cada agente podia escolher quatro casos sem ver a tabela nem receber respostas do produto. Para contar um acerto, o plano precisava prever corretamente pelo menos uma entrada que revelaria o erro e outra que passaria na mesma versão. Fizemos três pares por exercício, com 18 agentes GPT-6.2 Sol High em contextos separados. Fechamos todos os planos antes de apurar.

A 24 distinguiu 18 de 27 oportunidades contra 14 da 29. Em crédito por devolução foram sete contra seis. Na revisão de álbuns houve empate em quatro. Na indicação do canal de atendimento foram sete contra quatro. A 29 venceu um par, empatou quatro e perdeu quatro. A 24 alcançou oito dos nove erros distintos e repetiu quatro nas três tentativas. A 29 alcançou sete e repetiu três. Enumerando as 3.060 seleções de quatro casos em cada exercício, uma escolha uniforme com previsões sempre corretas acertaria em média 12,67 das 27 oportunidades.

Todos usaram plan. Os nove agentes da 29 usaram as previsões concorrentes. Cada versão acertou 36 de 36 respostas esperadas. Em todas as perdas faltou escolher uma entrada que ativasse o erro. Nas três tentativas por exercício, a 24 cobriu 27 entradas distintas ao todo e a 29 cobriu 21. Somando os pares de valores de campos diferentes cobertos dentro de cada plano, foram 97 e 99. A cobertura de pares isolados não explicou quais combinações importavam para o negócio. A amostra não permite atribuir a diferença à ferramenta com certeza.

A 24 consumiu 895.742 tokens, com 773.888 em cache, 108.063 de entrada nova e 13.791 de saída, em 5 min 27 s somados. A 29 consumiu 906.958, com 815.872 em cache, 74.847 de entrada nova e 16.239 de saída, em 6 min 17 s. Não houve comandos recusados nem excesso de tempo. A 29 precisava ganhar pelo menos três oportunidades sem perder erros distintos, estabilidade ou precisão das previsões. Perdeu quatro oportunidades e ficou fora da avaliação completa. O estudo mede seleção de entradas em cenários sintéticos. Não conta como descoberta real nem integra a reserva de transferência.

## Uma condição a mais depois de um teste bem-sucedido

A estratégia da versão 24 prioriza operações ainda sem verificação. Se houver uma única operação pendente, ela também omite as sugestões de variação das operações que já têm comparação, mesmo quando ainda caberiam outras sugestões.

Reconstruímos o planejamento da 24 nos registros de 176 sessões de desenvolvimento. Restringimos a análise a 127 em que o cadastro de operações estava presente e todos os comandos de plano bem-sucedidos antecediam o primeiro ensaio. Restavam pelo menos dois ensaios e quatro passos nas janelas consideradas, com tentativa posterior e sem erro técnico no ensaio de origem. Em 54 sessões, pelo menos uma operação tinha passado na última comparação com uma única estrutura de entrada ou apenas um resultado booleano observado e havia uma sugestão de operação pendente. Contamos cada operação apenas na primeira vez em que atendia às condições na sessão. Das 200 operações nessa situação, 75 tiveram nova comparação na mesma sessão. Em 51 delas, o último resultado da operação em pelo menos um ensaio posterior foi uma divergência. Esses casos não foram atribuídos a um defeito. As operações retomadas foram escolhidas pelos próprios agentes e podem ter mais risco.

A proposta 28 conserva as sugestões existentes. Em exploração aberta, se houver pelo menos dois ensaios, oito passos e uma vaga na lista de recomendações com pendências, acrescenta uma alternativa. Entre as operações com uma única comparação bem-sucedida no ensaio que acabou de ocorrer, escolhe uma por prioridade e prefere uma resposta booleana em caso de empate. Pergunta qual condição admitida pelo contrato deveria mudar o resultado. Indica o ensaio e os passos anteriores para verificar se servem como controle. A sugestão não executa chamadas, não pede a repetição de uma alteração e mantém a contagem de cobertura.

A primeira simulação tinha 38 sugestões para 20 combinações de operação e sessão. O critério de evidência recente reduziu a lista para 18 sugestões em 17 sessões, sem duplicações. Houve exemplos nos quatro sistemas. Nos registros originais, nove das 18 operações tiveram comparação posterior, somente uma no ensaio seguinte. A simulação não demonstra ganho de descoberta e a sugestão tem alcance limitado. Antes da mudança, dois testes de comportamento falharam. Um terceiro identificou repetição na primeira implementação. Os 138 testes selecionados passaram após o ajuste. Mantivemos a 28 separada da versão instalada.

## Comparação das versões 24 e 27

Comparamos a 24 e a 27 em dois sistemas de desenvolvimento com acesso às fontes. Foram três pares por sistema, 12 investigações e 60 ensaios. Seis revisores avaliaram os pares sem conhecer as versões. Outros dois agruparam os relatos por sintoma e regra. Não havia controle livre do alvo nesta rodada.

A 24 confirmou 14 problemas distintos, sete em cada sistema. Um deles foi histórico. A 27 confirmou 17 adicionais, oito em validação e nove em datas. Houve 12 em comum. A 27 foi a única a confirmar, por exemplo, uma semana inexistente e a aceitação de um terceiro componente de intervalo. A 24 foi a única a confirmar a rejeição de um intervalo exportado com zona regional e a perda de precisão na validação da opacidade. Nove problemas da 24 e seis da 27 reapareceram em pelo menos duas repetições. Em cada versão, quatro apareceram nas três. A vantagem em quantidade veio de achados esporádicos.

Na detecção histórica, a 24 acertou uma vez em seis oportunidades e a 27 nenhuma. Nenhum dos dois alvos foi estável. As duas versões chegaram a testar opacidade 0,125, uma sessão em cada versão. Em ambas, a primeira tabela teve um problema técnico e uma comparação anterior interrompeu a verificação. Na 24, o agente refez o teste com uma, duas e três casas decimais e um valor inválido. A recusa indevida sumiu na variante corrigida. Na 27, a comparação prevista no passo 36 ficou depois da interrupção no passo 30. A lista de pares reconstruída não incluiu essa entrada. A saída diferia entre variantes, mas o agente não retomou o caso nem o relatou. Nas outras quatro sessões de validação não houve teste com o formato de cor que inclui a opacidade. No sistema de datas, houve cinco consultas diretas sobre durações na 24 e 23 na 27. Nenhuma combinou exportação de horário ISO com mudança de numeração.

Cada versão reproduziu 27 de 30 relatos, com três inconclusivos e nenhum refutado ou duplicado. Foram 90% de reprodução e 100% de precisão entre os decididos. Três sintomas tiveram pareceres diferentes entre relatos confirmados e inconclusivos. Eles envolviam dois formatos decimais e a contagem de unidades em intervalo vazio. Preservamos os pareceres por tentativa. Excluindo os três sintomas, a comparação passaria a 12 e 14 distintos. A 27 perdeu em acertos históricos e continua fora do projeto.

A reconstrução identificou três pares na 24, que não recebia a nova sugestão, e dez na 27. Em dois e sete, respectivamente, o agente voltou a comparar a entrada pelo mesmo caminho. O registro não prova que a pista motivou a retomada. Três dos 30 ensaios da 24 e quatro dos 30 da 27 tiveram problemas técnicos, incluindo operações indisponíveis no adaptador. Ficaram sem execução 41 passos planejados na 24 e 50 na 27.

A 24 consumiu 4.703.107 tokens, sendo 4.311.296 em cache, 346.182 de entrada nova e 45.629 de saída, em 20 min 23 s somados. A 27 consumiu 5.315.700, sendo 4.955.264 em cache, 308.483 de entrada nova e 51.953 de saída, em 23 min 02 s. Foram 2,98 e 3,20 problemas distintos por milhão de tokens. A amostra pequena, limitada a dois sistemas conhecidos, não demonstra ganho em outros produtos.

## Comparações interrompidas em operações independentes

Revisamos 755 ensaios de 152 investigações de desenvolvimento. Havia 71 tabelas com comparações pendentes e pelo menos mais um ensaio realizado na mesma sessão. Das 370 entradas com divergência na releitura, 234 apareceram em algum plano posterior com o mesmo método, endereço e corpo. O registro do plano não prova que o passo chegou a ser executado. Entre 64 entradas que vinham depois das cinco primeiras pistas da tabela, 31 voltaram aos planos.

A proposta 27 compara uma entrada com verificação pendente a uma entrada da mesma operação cuja comparação já passou. Exige a mesma estrutura e somente um valor alterado. Destaca uma previsão de igualdade que resultou em diferença ou uma previsão de mudança que deu o mesmo resultado. Um único valor de texto pode representar várias mudanças de negócio. O investigador precisa validar a condição e a expectativa e decidir se é seguro testar os dois casos juntos.

A simulação encontrou 104 pares em 44 ensaios de 42 sessões que tiveram outra tentativa. Vinte pares tinham previsão de igualdade e 84 de mudança. Dezenove das entradas pendentes não voltaram aos planos. Todos os exemplos vieram dos dois sistemas de cálculo e validação. A proposta se aplica a lotes independentes e foi avaliada na comparação entre a 24 e a 27. O teste inicial registrou a ausência da função antes da mudança. Depois da implementação, 140 testes selecionados passaram, incluindo a conferência de que a pista não dispara chamadas adicionais nem dá crédito por uma comparação pendente. A 27 continua fora da versão instalada.

## Comparação das versões 24 e 26 sem código-fonte

Cada versão fez 12 investigações com 60 ensaios. Todos consultaram documentos e nenhum leu código-fonte. Investigadores e revisores trabalharam separadamente. Os 12 pares tiveram revisão cega e quatro revisores agruparam as manifestações do mesmo problema, um por sistema. Os resultados medem descoberta nesses sistemas de desenvolvimento. O acesso mudou em relação à rodada anterior, o que impede atribuir a diferença entre rodadas a uma única causa.

A 24 encontrou 12 problemas distintos e a 26 encontrou 10. Sete apareceram nas duas versões. A 24 encontrou cinco exclusivos, incluindo espaços em cores e uma hora fora da faixa de um relógio de 12 horas. A 26 encontrou três exclusivos, incluindo um subtipo de mídia inválido aceito. Na 24, cinco problemas só apareceram uma vez, três apareceram em duas repetições e quatro nas três. Na 26 foram quatro, três e três.

Nos sistemas históricos, a 24 encontrou dez problemas adicionais e a 26 encontrou nove. Cada uma encontrou seis no validador. No sistema de datas foram quatro e três. As duas perderam os dois alvos históricos nas três repetições, com zero acertos em seis oportunidades por versão. Nas seis sessões de validação, houve 24 consultas à validação de cor. Apenas uma testou o formato rgba, com opacidade 0,25. Nenhuma testou a precisão maior que duas casas. Nas seis sessões de datas houve 42 chamadas diretas sobre durações. Nenhuma combinou exportação de horário ISO com mudança na numeração da apresentação. Os agentes chegaram à área funcional e deixaram de testar a condição decisiva. O manual de datas também não detalhava essa combinação.

No fluxo de estoque com defeito inserido, a 24 confirmou o saldo incorreto em duas das três sessões e a 26 nas três. Na tentativa perdida, a 24 relatou o sintoma, mas a reexecução na variante com defeito parou antes da expedição. Cada versão teve um acerto confirmado pela comparação manual dos passos nas duas variantes. Exigindo apenas o contraste automático do ensaio inteiro, sobrariam um e dois acertos. Com o critério previsto, a detecção geral foi de 2 em 9 e 3 em 9. Das três famílias, somente a de estoque apareceu em todas as repetições da 26. Nenhuma foi estável na 24.

No controle de oficina, a 24 recebeu crédito por um lançamento ausente da massa inicial e teve três relatos inconclusivos. A 26 não enviou relatos nesse controle. Houve desacordo entre pares sobre a obrigação de exibir o lançamento preexistente e sobre a regra para horário repetido com fuso e deslocamento explícitos. Mantivemos os pareceres originais. Excluindo os dois sintomas discutíveis como análise de sensibilidade, restariam 11 problemas distintos da 24 e nove da 26.

A 24 confirmou 23 de 30 relatos, com sete inconclusivos e reprodução de 76,7%. A 26 confirmou 19 de 19. Nenhuma teve relatos refutados ou duplicados dentro de uma sessão. Ambas atingiram 100% de precisão entre os relatos decididos nessa amostra. A proposta 26 teve melhor reprodução e um acerto a mais, mas perdeu em descoberta de problemas distintos. Pela regra definida antes dos testes, mantivemos a 24 e a selecionamos para a terceira prova histórica.

A 24 consumiu 6.520.992 tokens, com 6.040.704 em cache, 382.022 de entrada nova e 98.266 de saída. A 26 consumiu 6.554.889, com 6.010.880 em cache, 448.895 de entrada nova e 95.114 de saída. O tempo somado das sessões foi de 40 min 04 s e 39 min 09 s. O rendimento foi de 1,84 e 1,53 problema distinto por milhão de tokens. Na 24, 170 dos 946 passos previstos ficaram depois de uma interrupção, incluindo 138 comparações. Na 26, foram 153 de 948, incluindo 114 comparações. Houve sete ensaios originais com erro técnico na 24 e oito na 26.

Também reconstruímos em quais sessões a proposta poderia sugerir um teste após uma observação. Havia oito sessões elegíveis da 24 e seis da 26. Dois revisores por sistema avaliaram os planos sem conhecer a versão. Na 24, concordaram em quatro casos que uma observação motivou o teste seguinte e em três deles que havia uma hipótese nova. Na 26, concordaram sobre o vínculo em três casos e em nenhum desses três sobre a novidade. Nas duas versões, nenhum teste obteve consenso nos quatro requisitos simultâneos de vínculo, novidade, outra operação e efeito controlado. Os revisores coincidiram na escolha do ensaio e nos quatro julgamentos em 11 das 14 sessões. A reconstrução não prova que o agente leu uma orientação. Sem registro não dá para afirmar que a ideia não existiu. A proposta não demonstrou o ganho de adaptação pretendido.

## Como aproveitar uma descoberta

Em seis estudos de desenvolvimento, analisamos 72 sessões com três repetições por versão e sistema. Simulamos manter os três primeiros ensaios e trocar os dois últimos pelos dois primeiros de outro investigador com a mesma versão e missão. Com a sequência original, as provas dos dois últimos ensaios acrescentaram em média 1,60 problema distinto. Com a troca, a média caiu para 0,73. Dos 144 pares ordenados, 83 ultrapassariam os 80 passos. Nos 61 restantes houve cinco ganhos, 42 perdas e 14 empates. Os pares reutilizam sessões e o cálculo não reproduz o estado da aplicação, o contexto nem o custo de um novo agente. Não se trata de uma comparação executada ao vivo.

A proposta 26 aproveita uma diferença já observada. Após uma comparação bem-sucedida seguida de uma falha no mesmo risco, o investigador confere se conseguiu isolar uma condição. Se houver evidência suficiente, procura outra operação em que essa condição possa causar um efeito diferente. A regra, o controle e a consequência dessa segunda operação precisam ser demonstrados separadamente. O agente pode retomar uma hipótese mais importante.

Na simulação, a orientação apareceria em 68 das 72 sessões e em 52 já no primeiro ensaio. O teste inicial da mudança falhou como esperado antes da implementação. Os 138 testes selecionados passaram após a mudança. O perfil sem fontes foi verificado nas oito variantes de quatro sistemas de desenvolvimento, com estado inicial equivalente nos dois sistemas que mantêm dados. A simulação não demonstra ganho de descoberta.

## Comparação das versões 24 e 25

Doze investigações novas compararam as versões 24 e 25 em dois sistemas históricos de desenvolvimento. Cada versão teve três tentativas por sistema. Todos os investigadores tiveram acesso aos fontes. Revisores independentes julgaram cada par e agruparam os relatos equivalentes sem conhecer as versões.

A 24 confirmou 31 de 34 relatos e a 25 confirmou 27 de 28. Não houve refutações ou duplicatas dentro da mesma sessão. A reprodução foi de 91,2% e 96,4%, respectivamente. Restaram três relatos inconclusivos na 24 e um na 25. Nenhuma atingiu a meta de 98% de reprodução ou a de até 2% de inconclusivos.

A 24 encontrou 19 problemas distintos e a 25 encontrou 16. Foram 14 em comum, cinco exclusivos da 24 e dois da 25. Na validação de formulários foram nove contra oito e nas operações de tempo, dez contra oito. Em cada versão, oito problemas apareceram em pelo menos duas sessões. Um achado exclusivo da 25 foi um limite numérico aplicado incorretamente ao usar outro separador decimal. A 24 encontrou, entre outros, uma operação que rejeitava a própria exportação de um intervalo com fuso horário.

O único acerto exato da rodada veio da 24. Em uma das três investigações de formulários, uma opacidade de 0,12 foi aceita e 0,125 foi rejeitada, apesar de ambas serem válidas. A versão corrigida aceitou as duas. O relato da 24 descreveu a regra certa. A comparação automática do segundo valor, porém, esperava a rejeição. A revisão cega e uma auditoria independente confirmaram o defeito pelas respostas originais e repetidas. O protocolo admite esse contraste manual. A asserção original não serve como teste de regressão. Se exigíssemos uma asserção automática correta como condição adicional, a 24 teria 18 problemas distintos e nenhum acerto exato.

A 25 também testou as duas precisões e registrou a rejeição. Outra operação no mesmo ensaio não pôde ser executada e uma comparação anterior interrompeu as verificações. A precisão apareceu como pendência no encerramento. O agente confirmou outros problemas e não isolou nem relatou esse. Nas outras quatro sessões de formulários, as chamadas registradas não incluíram a mesma combinação. Isolamos posteriormente os dois pares de entradas e corrigimos a expectativa invertida da 24 somente na cópia de avaliação. Os dois testes falharam na versão afetada e passaram na corrigida. Essas confirmações do mesmo defeito não acrescentam pontos.

Em operações de tempo, nenhuma das seis sessões testou a exportação de uma duração como horário em conjunto com a preferência por outro conjunto de algarismos. Os investigadores testaram outras transformações de duração ou formatos de data. Assim, a primeira lacuna demonstrada foi a escolha da combinação. O total histórico foi de um acerto em seis oportunidades da 24 e zero em seis da 25. Nenhum dos dois alvos foi encontrado nas três repetições de uma mesma versão.

Em 30 ensaios por versão, três da 24 e cinco da 25 tiveram operações que o adaptador não conseguiu executar. Dois desses cinco também geraram erro do executor. Dois relatos da 24 e três da 25 tinham como referência inicial um desses ensaios. Outra prova citada sustentou um deles na 24 e dois na 25. Um relato de cada versão permaneceu inconclusivo por esse critério. A reconstrução do aviso da 25 apontou três ocasiões em três sessões, duas antes do último ensaio. As decisões registradas confirmam novas verificações, sem demonstrar que o aviso as causou.

A 24 consumiu 4.972.217 tokens em 22min 01s somados, com 439 passos e 62 comparações interrompidas. A 25 consumiu 4.403.552 tokens em 19min 51s, com 379 passos e 37 comparações interrompidas. Foram 3,82 e 3,63 problemas distintos por milhão de tokens. A economia de 11,4% da 25 e a redução de inconclusivos vieram acompanhadas de menos descobertas e da perda do acerto histórico. Mantivemos a 24 e não avançamos a 25 para os casos reservados.

## Respostas de erro misturadas com provas válidas

Em 636 ensaios de 128 sessões de desenvolvimento, 38 tiveram respostas HTTP de sucesso e de erro sem que todas as recusas tivessem o status verificado diretamente. Neles, 19 de 32 relatos ficaram inconclusivos. Nos 495 ensaios que tiveram sucesso e nenhum erro HTTP, foram 53 de 487. A diferença pode envolver o tipo de aplicação, a regra de revisão ou uma recusa de negócio legítima. Os dados não estabelecem a causa.

O protótipo 25 alerta o investigador para conferir a resposta antes de usá-la como prova. Não repete operações nem classifica a resposta como defeito. Na simulação, foram 34 avisos em 29 sessões. Em 26 delas ainda haveria pelo menos um ensaio disponível. Das duas sessões da rodada 23 que chegaram à mesma regressão histórica sem uma prova elegível, apenas uma teria recebido o aviso antes do último ensaio.

O protótipo passou em 140 testes selecionados. A simulação não mede o efeito nas decisões dos agentes. A comparação cega está documentada nesta página.

## Do efeito às condições em fluxos de negócio

A segunda comparação manteve as versões 7 e 23 congeladas. Foram seis investigações por versão em dois sistemas de desenvolvimento, com as mesmas condições. Em todas as 12 sessões houve leitura explícita dos fontes, com 41 chamadas na 7 e 39 na 23. Estoque tinha um defeito inserido. Manutenção era controle para o defeito escolhido e podia revelar outros problemas.

A 7 confirmou a reserva indevida de estoque após expedição em três de três oportunidades. A 23 confirmou em duas de três. Na tentativa perdida, a 23 relatou o sintoma. Uma comparação de texto parou antes de conferir o saldo, um seletor encontrou duas células e uma nova tentativa exigiu que a transferência já estivesse entregue. Na repetição com a correção, a entrega não tinha acontecido. A confirmação ficou dependente de uma ação posterior à expedição. Uma prova mais curta seria medir a reserva imediatamente após a saída, antes de prosseguir para a entrega.

A revisão original aceitou nove problemas distintos da 7 e sete da 23. Houve sete em comum. Cinco apareceram em mais de uma sessão de cada versão. As duas encontraram, por exemplo, uma tela que voltava a mostrar uma ordem agendada após a conclusão porque uma consulta antiga chegava atrasada. A contagem inclui duas inconsistências dos registros sintéticos iniciais em cada versão. Elas não provam que as ações atuais percam dados. Os erros de atualização após cancelar e após concluir foram agrupados separadamente pelos efeitos de negócio. Não há contagem de causas de código.

Os dois achados exclusivos da 7 envolvem os minutos de trabalho. Dois revisores deram decisões diferentes para o limite de 480 minutos. Uma terceira leitura cega considerou ambos os relatos sobre esse limite inconclusivos. O manual não estabelece se 481 minutos devem ser aceitos. O outro achado foi mantido. A mesma ordem rejeitou 30.0 e aceitou 30 no campo numérico. Mantivemos o placar original para auditoria. Na leitura conservadora, a 7 fica com oito problemas distintos e a 23 com sete. Excluindo também as duas inconsistências da massa inicial, ficam seis e cinco.

Na apuração original, a 7 confirmou 15 de 19 relatos e a 23 confirmou 13 de 18, com reprodução de 78,9% e 72,2%. Houve quatro e cinco inconclusivos, sem refutações ou duplicatas dentro da sessão. A 7 usou 4.390.667 tokens em 22min 17s somados, com 472 passos. A 23 usou 4.543.799 tokens em 22min 35s, com 479 passos. A comparação mostra uma perda de estabilidade e nenhuma vantagem de descoberta nesses fluxos. A proposta 23 fica em pesquisa. A versão 24 instalada deriva da 7 e incorpora apenas a orientação sobre evidências temporárias.

Para medir o desempenho sem acesso à implementação, criamos no laboratório o perfil G, que mantém o manual e o mapa de investigação sem fornecer os fontes. O primeiro teste omitiu o corpo JSON no pedido do mapa. Após corrigir a chamada do teste, os nove testes selecionados passaram. A comparação acima usou fontes. Ainda não há uma campanha de descoberta com o perfil G.

## Orientação incorporada na versão 24

O projeto usa a base da 7 com uma orientação curta. Quando uma evidência desapareceria no reinício ou na próxima ação, o agente deve guardar as leituras independentes da mesma ocorrência antes de comparar o efeito. Precisa primeiro provar as precondições e respeitar as verificações das quais depende a próxima ação. A orientação também deixa claro que uma leitura sem comparação executada ainda está pendente. O agendador da 22 e a estratégia da 23 permaneceram em pesquisa.

Seis novos investigadores e dois novos revisores repetiram de forma cega as nove tarefas de planejamento da 22. A 24 preservou a evidência nos seis casos transitórios, contra três da 7. A diferença voltou a ocorrer nas três tarefas em que um reinício apaga o estado. Ambas acertaram os três controles, sem falsa urgência. Os revisores concordaram nas 18 classificações. Repetimos os mesmos contratos, portanto o resultado comprova a repetição do ganho nessa amostra. A descoberta de mais defeitos em aplicações inéditas ainda precisa ser medida.

Na versão incorporada, 135 testes selecionados passaram no projeto, inclusive a nova regressão de navegador. Três arquivos de teste que criam commits temporários foram excluídos. O código executável da skill e os limites de execução permaneceram os mesmos. Os estudos de planejamento não acrescentam investigações ao placar.

Nesta repetição, os planejadores da 7 consumiram 258.395 tokens, com 219.136 em cache, 31.202 de entrada nova e 8.057 de saída, em 2min 56s somados. Os da 24 usaram 236.746, com 198.784 em cache, 27.280 de entrada nova e 10.682 de saída, em 3min 48s.

## Do efeito às condições

A proposta 23 começou por uma consequência que seria incompatível com a regra de negócio. Depois o agente voltou até as condições e ações que poderiam produzi-la. Essa mudança partiu do diagnóstico de 12 sessões da rodada 20. Nelas, 57 de 58 riscos já estavam nomeados antes do primeiro ensaio. Novas condições apareceram dentro dos mesmos riscos. Dos 74 passos de comparação interrompidos, 64 estavam no primeiro ensaio. Os contrastes necessários para encontrar os dois alvos históricos ficaram fora dos planos. Os registros não mostram se o investigador chegou a cogitá-los.

Em seis novas investigações por versão, a 23 planejou antes da primeira leitura explícita de código em seis e a 7 em uma. Dois revisores sem acesso às versões examinaram os 77 riscos. Na 23, eles concordaram que 47 de 48 riscos tinham uma obrigação, uma consequência indevida e condições específicas. Para 35 havia também uma verificação planejada no primeiro ensaio. Na 7 foram 26 de 29 e sete, respectivamente. A medida por sessão conta uma história diferente. Pelo menos uma hipótese completa com teste planejado apareceu em cinco de seis sessões da 23 e nas seis da 7. Houve desacordo quanto a três riscos. A primeira proposta de teste pode ser interrompida na execução.

A 7 confirmou 24 relatos e 12 problemas distintos. A 23 confirmou 29 relatos e 18 distintos. Foram dez em comum, dois exclusivos da 7 e oito da 23. O ganho ocorreu nos dois sistemas, de sete para dez no primeiro e de cinco para oito no segundo. Nove problemas da 7 e oito da 23 apareceram em pelo menos duas sessões da respectiva versão. A 23 perdeu, entre outros, um erro no cálculo do dia da semana. Entre os adicionais exclusivos dela houve um formato que o leitor do mesmo sistema não conseguiu reimportar. Esses resultados da aplicação de laboratório podem envolver o adaptador. Não demonstram a origem do erro no produto externo.

As duas versões tiveram zero acertos exatos elegíveis em seis oportunidades, com estabilidade zero de dois. A 7 identificou a mesma regressão histórica em duas investigações do segundo sistema. Em ambas, uma operação indisponível no adaptador devolveu 422 no ensaio usado como prova. A primeira leitura dos pareceres não aplicou o mesmo critério a todas as respostas. A revisão dos blocos D1b e D2a preservou a leitura inicial e aplicou o critério de erro técnico ao ensaio inteiro. Uma recusa funcional prevista continua elegível. Nenhum relato da 23 demonstrou a regressão.

Repetimos separadamente os passos do defeito nas duas sessões da 7, sem as operações que impediram a validação. O sistema afetado aplicava preferências locais de numeração ao exportar um horário e o leitor rejeitava a saída. O sistema corrigido preservou os algarismos previstos e o leitor aceitou as duas saídas. Foram cinco operações por variante na primeira verificação e quatro na segunda, todas concluídas. São duas evidências do mesmo defeito. A apuração original da campanha permanece separada da confirmação posterior.

Cada versão teve 31 relatos avaliados, sem refutações nem duplicatas na própria sessão. A 7 teve sete inconclusivos e 77,4% de reprodução. A 23 teve dois e 93,5%. A 7 usou 5.080.025 tokens em 21min 31s somados, com 2,36 problemas distintos por milhão. A 23 usou 5.973.698 tokens em 24min 32s, com 3,01 por milhão. São 17,6% a mais de tokens e 50% a mais de problemas distintos. A 7 consumiu 335 passos e a 23 consumiu 425, de 480 disponíveis por versão. As comparações interrompidas subiram de nove para 44. O ganho em adicionais justifica avaliar a 23 em outros fluxos. A perda do sintoma histórico e o orçamento gasto no início exigem atenção.

## Preservação da prova em nove tarefas novas

Em nove tarefas de planejamento com contratos novos, seis investigadores independentes receberam apenas um guia e as regras de três aplicações fictícias. Nenhum recebeu o rótulo de urgência ou opções prontas. Cada tarefa teve um plano da versão 7 e outro da 22. Dois revisores examinaram os passos sem ver a versão nem os campos de prioridade. Eles concordaram nas 18 decisões. Eles verificaram se seria possível conferir o resumo e o efeito real da mesma operação caso a primeira comparação falhasse e interrompesse o ensaio.

A 7 preservou as duas observações em três de seis situações transitórias e a 22 em seis de seis. Nos três controles duráveis, ambas preservaram tudo, sem urgências infundadas. O ganho veio das três situações em que reiniciar o navegador apagava a evidência. Na cotação de um passeio, por exemplo, conferir a cobrança antes de ler o resumo deixava o investigador sem o resumo original se o valor divergisse. Uma nova cotação já seria outra ocorrência. A 22 planejou colher as duas leituras antes da comparação.

Nos três casos em que o servidor preservava a evidência até outra operação, ambas acertaram. A 22 registrou por conta própria a janela de confirmação nesses três casos e somente neles. Os planos foram aceitos pela função de planejamento. O exercício não executou as aplicações nem a recomendação do próximo ensaio. O resultado sustenta a orientação para colher provas temporárias no mesmo ensaio. O benefício adicional do agendador permanece em aberto. As 18 propostas não entram na contagem de investigações de descoberta.

O mesmo executor das versões 7 e 22 foi usado em oito ensaios de navegador e uma conferência após reinício. Quando um total divergia e o detalhe exigia abrir outra seção, só a leitura antecipada preservava a composição. Se o detalhe já aparecia na tela, a captura final também o preservava. Os quatro controles sem erro passaram. Uma comparação não executada segue pendente mesmo quando o valor foi salvo.

As três sessões de planejamento da 7 consumiram 263.525 tokens, com 232.448 em cache, 20.754 de entrada nova e 10.323 de saída, em 3min 41s somados. As da 22 usaram 234.814, com 205.952 em cache, 19.483 de entrada nova e 9.379 de saída, em 3min 21s.

## Escolha do próximo ensaio

Fizemos dois estudos de decisão separados das 254 investigações. Em cada estudo, três autores prepararam dois casos fictícios cada um. Dois revisores independentes compararam as escolhas sem saber a versão. O exercício começava depois do primeiro ensaio, com opções prontas. Ele não mede quantos defeitos o investigador consegue imaginar ou descobrir por conta própria.

A proposta 21 dava preferência a condições e efeitos ainda sem observação. Em quatro casos, repetiu a escolha da 7, inclusive nas duas situações em que adiar a confirmação faria perder a evidência. Dos dois casos em que a escolha mudou, houve um empate e um desacordo dos revisores. Descartamos a proposta.

A 22 preserva a ordem da 7 e dá prioridade à confirmação quando o investigador identificou previamente uma evidência que pode expirar, houve uma divergência funcional vinculada e existe uma única confirmação urgente que cabe no saldo. Nos seis casos novos, os dois revisores preferiram a 22 nas três situações urgentes. As demais escolhas foram iguais. Por exemplo, uma gravação temporária precisa ser conferida antes de iniciar outra gravação. Se o próprio reinício do navegador apaga o estado, a observação precisa ocorrer no mesmo ensaio.

O protótipo da 22 passou nos 139 testes selecionados. Em uma conferência técnica, o planejador reproduziu as 12 decisões previstas pela regra da 22 nos recortes dos dois estudos. A urgência já vinha informada. O estudo seguinte avaliou o reconhecimento desse risco pelos investigadores. O protótipo segue separado do projeto.

A revisão independente da próxima reserva confirmou o contraste e o controle em quatro pares históricos por meio de 12 execuções locais da API. Conferiu os arquivos de origem e apontou duas ressalvas de redação nas justificativas anteriores. A revisão não cobriu a interface no navegador. Nas 40 investigações posteriores à seleção, nenhum identificador de sistema ou família coincidiu com os quatro reservados. Esse cruzamento pode deixar passar equivalências sob outros nomes. As quatro famílias são inéditas. Os mesmos quatro sistemas já participaram de provas de transferência anteriores e continuam fora do desenvolvimento. Nas 100 investigações entre a seleção e a sessão 314, nenhum identificador coincidiu. A terceira prova histórica foi concluída com 12 pares entre a versão inicial e a 24.

## Mudanças na previsão de um resultado

A proposta 20 combinou o roteiro da 19 com uma orientação para observar efeitos independentes antes de testar uma divergência que possa interromper o ensaio. O cliente também avisa quando a mesma chamada de API retorna o mesmo valor no mesmo campo, mas a previsão que antes divergia passa a aceitar esse valor. A regra de negócio pode depender de um estado que mudou. A ferramenta sugere conferir a expectativa, sem decidir qual é a correta. Na simulação de 516 ensaios em 104 sessões de desenvolvimento, o aviso teria aparecido em oito sessões, cinco antes do último ensaio. Passaram os 174 testes selecionados, incluindo uma verificação de que a pista não cria novas chamadas nem modifica o resultado do ensaio.

Fizemos três investigações por versão em cada um dos dois sistemas históricos de desenvolvimento. Cada versão perdeu os dois alvos nas três repetições. A detecção foi zero de seis e a estabilidade zero de dois. As sessões de validação de formatos voltaram a examinar espaços entre números sem testar a precisão da opacidade. Nas de transformação de horários, faltou combinar a exportação de uma duração com a configuração de apresentação que muda os algarismos. O sintoma percebido pela versão 19 não reapareceu como acerto nesta comparação.

A 7 teve 32 relatos confirmados e 18 problemas distintos. A 20 teve 35 relatos confirmados e 16 distintos. As duas encontraram 13 em comum. Cinco apareceram só na 7 e três só na 20. Em pelo menos duas sessões por versão reapareceram nove dos 18 problemas da 7 e 12 dos 16 da 20. No primeiro sistema, em ordem de repetição, cada estratégia acrescentou cinco, dois e um problema à sua lista. No segundo, a 7 acrescentou sete, dois e um. A 20 acrescentou seis, zero e dois. A recorrência dos adicionais não mede a estabilidade dos alvos históricos.

Nenhum relato foi refutado ou considerado duplicado dentro da própria sessão. Na 7 ficaram dois inconclusivos de 34 e na 20 foram cinco de 40. A reprodução foi de 94,1% e 87,5%, respectivamente. Dois sintomas tiveram relatos aceitos em uma sessão e inconclusivos em outra. Na última tentativa da 20 no segundo sistema, um erro do adaptador deixou dois relatos sem comprovação válida. Não houve ensaios ou reexecuções com estado global de erro. A 20 teve três erros de comando e a 7 nenhum.

A versão 7 consumiu 4.874.512 tokens em 22min 18s somados. A 20 usou 5.591.689 em 27min 30s, aumento de 14,7% no total de tokens. O rendimento passou de 3,69 para 2,86 problemas distintos por milhão. As asserções interrompidas caíram de 46 para 28. O aviso não apareceu nas seis investigações da 20. Simulado na 7, apareceria em três ocasiões. Esta comparação não permite estimar o efeito de ler um aviso. Mantivemos a versão 7.

A preparação para a próxima prova separou quatro famílias históricas adicionais em quatro sistemas fora do desenvolvimento. A seleção usou uma ordem fixa, ausência de exposição identificada e acordo sobre gravidade na triagem. O operador verificou o contraste, o controle e a repetição da versão corrigida nos quatro pares. Esses registros de preparo ainda não contam como investigação.

## Como o dado ou estado foi produzido

A versão 19 perguntou como o usuário ou uma operação anterior produziria o dado que chega à próxima decisão. Nas quatro missões, os planos registraram mais comparações entre maneiras de produzir um dado ou chegar a um estado. Dois revisores identificaram esse contraste em 13 de 20 planos da 19 e seis de 20 da 7. Outros dois revisores examinaram os passos alcançados, um por par de sistemas. A comparação chegou a uma verificação funcional em 15 ensaios da 19 e 11 da 7. Em 11 e cinco, respectivamente, houve acordo dos dois primeiros sobre o plano e confirmação da execução pelo revisor dos passos. Um ensaio pode executar uma comparação que não está explícita no texto.

No placar original, a 7 chegou a 12 problemas distintos e a 19 a dez. Seis foram comuns, seis apareceram apenas na 7 e quatro apenas na 19. As duas encontraram o alvo inserido, sem confirmação dos dois históricos pelo protocolo. Não houve relato refutado ou duplicado dentro da mesma sessão. A 7 teve três inconclusivos entre 15 relatos e a 19 teve sete em 17. O caso já debatido sobre espaços em canais numéricos foi aceito nas duas versões. Excluí-lo reduziria as duas contagens em um.

No primeiro histórico, as duas versões examinaram a cor, mas variaram o espaço em um canal e deixaram de exercitar a precisão da opacidade. No segundo, a 7 não exercitou a exportação na condição necessária. A 19 identificou e descreveu o sintoma exato. O primeiro ensaio já mostrou a diferença da saída entre as versões afetada e corrigida, mas outra asserção interrompeu o teste. O relato citou só o quinto ensaio. Na tentativa de demonstrar o efeito seguinte, o investigador exigiu o texto defeituoso como condição para continuar. A versão corrigida parou justamente por devolver o valor correto. No original e na afetada houve duas respostas 422 do adaptador antes de outro leitor mostrar a rejeição. Dois revisores mantiveram o relato inconclusivo pelo protocolo.

Depois de fechar a rodada, repetimos as quatro operações pertinentes em uma área separada. Obtivemos os dois horários e as duas respostas do leitor antes das asserções. A versão afetada exportou ٠١:٠٢:٠٣.٠٠٤ na apresentação alternativa e o leitor rejeitou o valor. A corrigida exportou 01:02:03.004 nas duas configurações e o leitor aceitou ambas. Isso confirma um defeito histórico identificado pela 19. Se incluíssemos essa prova posterior, seriam 11 problemas e um histórico de dois na 19. Preservamos o placar original e a distinção entre descoberta e comprovação posterior.

Nos 20 ensaios de cada versão houve 29 asserções interrompidas na 7 e nove na 19. Foram quatro comandos com erro na 7 e três na 19, sem ensaios nem reexecuções classificados como erro técnico global. O problema de leitura em uma etapa do quinto ensaio explica por que o status global não é suficiente. A 7 consumiu 3.440.686 tokens em 15min 48s somados, ou 3,49 problemas por milhão. A 19 consumiu 3.282.745 em 15min 33s, ou 3,05 por milhão. A economia de 4,6% e o aumento de comparações não compensaram a redução de achados demonstrados. Mantivemos a versão 7.

## Efeitos de uma ação no restante do resultado

Em dois fluxos de negócio já conhecidos, fizemos três tentativas de cada versão por fluxo. O alvo inserido foi encontrado nas três tentativas pelas duas versões. O outro fluxo serviu como controle. Nenhum relato foi refutado ou classificado como duplicata dentro de uma sessão. Não havia alvo histórico nesta comparação.

Na primeira revisão, a versão 7 teve cinco problemas distintos e a 18 teve sete. Quatro eram comuns, um apareceu só na 7 e três só na 18. A primeira contagem separou falhas de atualização no cancelamento e na conclusão de uma ordem. Se as duas ações forem agrupadas por mecanismo de tela, a 18 fica com seis e a 7 com cinco.

Entre os 32 relatos, nove passaram por uma segunda revisão cega do contrato. Cinco confirmações perderam sustentação, duas da versão 7 e três da 18. A investigação mostrou registros iniciais sem histórico de movimentação e telas desatualizadas quando uma consulta falha após a gravação. Faltou demonstrar que o contrato garantia o histórico dos dados pré-carregados ou a confirmação imediata na tela durante a falha da consulta. O fenômeno observado pode merecer atenção mesmo sem uma regra conclusiva. Com o segundo parecer, cada versão fica com quatro problemas distintos. Na 7, sete de 15 relatos ficaram confirmados e oito inconclusivos. Na 18, 11 de 17 ficaram confirmados e seis inconclusivos. As tabelas detalhadas preservam a primeira revisão.

A 18 exibiu quatro pistas. O investigador consultou as duas leituras indicadas em três casos. Em dois dos quatro houve uma verificação posterior no grupo de dados, mas em nenhum ele consultou as duas evidências antes de testar aquele grupo. Na 7 simulamos a mesma regra sem exibir sugestões. Dos quatro casos em que teria sido acionada, dois também tiveram verificação posterior. Uma verificação do mesmo campo pode responder a outra pergunta.

Cada estratégia executou 30 experimentos. A versão 7 consumiu 4.689.014 tokens em 21min 59s somados. A 18 consumiu 4.318.403 em 23min 32s. A economia de 7,9% veio com 94 segundos a mais e dez asserções interrompidas, contra quatro na 7. Houve um erro de execução e cinco de reexecução na 7, nenhum na 18. Os comandos com erro foram oito e cinco, respectivamente. Na sessão 230, um alerta de escopo foi conferido por um revisor separado. O nome de uma variável que selecionava a tabela da tela coincidia com um termo usado nos registros do laboratório. A contagem inicial e o parecer foram preservados.

Mantivemos a 7. O ganho em problemas distintos não se sustentou na segunda revisão e não há demonstração de que as pistas causaram um achado. Com quatro problemas de cada lado, foram 0,85 por milhão de tokens na 7 e 0,93 na 18. A avaliação não mede transferência nem estabilidade em defeitos históricos.

## Condições combinadas antes da execução

A melhoria 17 parte da versão 7. Antes de iniciar a exploração, ela pede que o investigador descubra uma decisão que seja irrelevante em um contexto e decisiva em outro. O estudo tem quatro pares novos, com uma investigação de cada versão por sistema. Quatro revisores julgaram os relatos e outros quatro avaliaram as previsões sem ver os relatos ou saber a versão utilizada.

A 17 previu a combinação no plano inicial das quatro sessões. A 7 chegou a esse tipo de previsão no primeiro ensaio em duas sessões, no segundo em uma e no terceiro em outra. Cada versão demonstrou três das quatro previsões com um controle observado. No fluxo de estoque, nenhuma das duas demonstrou a interação com um controle suficiente. As duas acertaram o defeito de estoque mesmo assim. Antecipar a previsão não aumentou a quantidade de contrastes observados.

Cada versão confirmou 14 defeitos distintos. Nove apareceram nas duas e cinco foram exclusivos de cada uma. Por bloco, a versão 7 encontrou cinco em formulários, seis em datas, dois em estoque e um em atendimento. A 17 encontrou cinco, cinco, um e três, respectivamente. Por exemplo, só a 17 confirmou em atendimento que uma resposta antiga substituía a informação atual da tela. A 7 foi a única a demonstrar que uma confirmação de chegada voltava a aparecer após a gravação no estoque.

As duas encontraram o alvo sintético de expedição e perderam os dois históricos. As duas verificaram cores, mas não comprovaram a falha na precisão da opacidade. Nenhuma testou a exportação da duração com a variação de localidade necessária. O controle de atendimento tinha outros problemas reproduzíveis e não gerou falso alerta sobre o alvo escolhido.

Das 17 ocorrências relatadas por versão, 14 foram confirmadas e três ficaram inconclusivas. Nenhuma foi refutada nem classificada como duplicata. A reprodução ficou em 82,4% e a taxa de inconclusivos em 17,6%. Cada versão teve um erro em ensaio original e dois erros nas reproduções. A versão 17 teve sete asserções interrompidas e a 7 teve 19. O número de asserções planejadas passou de 138 para 146.

O consumo caiu de 3.400.911 para 2.775.008 tokens, incluindo cache. A entrada nova caiu de 170.362 para 134.691 tokens e a saída subiu de 32.213 para 34.493. A eficiência passou de 4,12 para 5,05 defeitos distintos por milhão de tokens. O tempo somado aumentou cerca de 29 segundos. O desempate por eficiência favorece investigar a 17 em outra prova. Uma tentativa por bloco não demonstra estabilidade nem sustenta uma substituição.

Na revisão de datas, o PowerShell converteu textos ISO em horários locais. O revisor conferiu os caracteres do JSON, corrigiu a explicação de três relatos e passou um deles de inconclusivo para confirmado. O relato demonstrou que a opção de formato básico conservava um separador no deslocamento do fuso. O parecer inicial foi preservado. A 7 teria 13 defeitos distintos com a interpretação inicial. O laboratório ganhou um leitor para comparar planos e resultados sem conversão automática.

## Comparações entre componentes antes do primeiro ensaio

Foram 12 investigações cegas novas nos dois sistemas históricos de desenvolvimento, com três repetições por versão em cada um. A versão 16 introduziu uma comparação entre componentes ainda no planejamento. Houve 60 relatos. Seis revisores julgaram os pares e outros dois agruparam os sintomas às cegas. Um parecer chegou com uma justificativa ausente. Guardamos o original, o mesmo revisor preencheu a lacuna e conferimos que o restante ficou intacto.

A versão 7 confirmou 28 de 31 relatos e a 16 confirmou 26 de 29. Após agrupar os sintomas, foram 16 defeitos distintos na 7 e 13 na 16. Dez eram comuns, seis exclusivos da 7 e três exclusivos da 16. No primeiro sistema houve sete distintos de cada lado. No segundo, nove na 7 e seis na 16. A 7 foi a única que mostrou a perda de frações de segundo em uma opção de exportação. A 16 foi a única que mostrou uma duração exportada em notação científica que o próprio sistema não conseguia ler. Cada versão reencontrou oito defeitos em pelo menos duas sessões. Nenhuma detectou um alvo histórico nas três repetições. Não houve refutações, duplicatas ou controles saudáveis nesta rodada.

As duas versões deixaram três relatos inconclusivos. Isso corresponde a 9,7% na 7 e 10,3% na 16. A reprodução foi de 90,3% e 89,7%. Foram 34 e 51 asserções interrompidas, respectivamente. A 16 consumiu 353.273 tokens a menos incluindo o cache e economizou cerca de um minuto e 37 segundos no tempo somado. A eficiência caiu de 3,14 para 2,74 defeitos distintos por milhão de tokens.

As seis sessões do primeiro sistema perderam o problema de precisão na opacidade. No segundo sistema, cinco investigações não confrontaram a exportação de uma duração com uma localidade que muda os dígitos. Na sexta, a versão 16 investigou inicialmente a normalização, variou a localidade na quarta execução e testou a leitura da exportação na quinta. A versão 7 terminou sem acertos históricos nesta rodada.

Há uma divergência entre revisores. O primeiro aceitou o acerto pelo contraste do leitor no passo 11 do quinto ensaio. Um segundo revisor cego considerou o relato inconclusivo. O plano previa uma exportação legível, mas a asserção do passo 12 esperava rejeição. Isso interrompeu a execução corrigida antes da leitura direta do texto. A aceitação pelo leitor, sozinha, não comprova quais dígitos foram exportados.

Conferimos também o quarto ensaio citado no relato. A comparação tinha sido escrita antes da execução. Os passos 6 e 7 mostraram o controle e os dígitos diretamente. Na revisão afetada, trocar a localidade mudou os dígitos. Na corrigida eles permaneceram iguais aos do controle. O segundo revisor excluiu esse ensaio por uma resposta HTTP 422 em outra chamada no passo 8. Os três registros classificam o ensaio como falha de asserção no passo 16, sem erro técnico do executor. As asserções dos passos 17 e 18 não rodaram. Preservamos o placar original por haver observação direta do efeito nas duas revisões antes da interrupção, com a ressalva de que a asserção correspondente ficou pendente.

Com a leitura mais restritiva, a versão 16 teria zero acertos em seis oportunidades, 12 defeitos distintos, 25 relatos confirmados de 29 e quatro inconclusivos. A reprodução seria de 86,2% e os inconclusivos de 13,8%. O placar original registra um acerto em seis. A escolha da versão permanece a mesma nas duas interpretações.

A ferramenta mostrou seis comparações nas três sessões da versão 16 no segundo sistema e nenhuma no primeiro. As seis apontaram para três operações diferentes. Contando cada destino uma vez por sessão, houve cinco oportunidades. Em uma sessão, as duas sugestões levavam ao mesmo método de um arquivo que o investigador já havia consultado. Em outras duas, o arquivo foi lido entre o plano e o primeiro ensaio. Só uma das três operações sugeridas foi observada, em duas sessões. Ela também apareceu em investigações da 7, sem sugestão. É a operação de preparação que antecede a exportação no único acerto. A pista não indicou a condição que expõe o defeito.

O catálogo mudou após o início da execução em três sessões, inclusive na que acertou. Para essas três, evitamos inferir o primeiro plano a partir do catálogo final. As contagens de uso da 16 se baseiam nas sugestões que apareceram nas respostas dos comandos e nas chamadas com observações. Uma leitura do arquivo pode ter tratado de outro trecho. Não sabemos se a sugestão motivou a escolha. O acerto isolado justifica investigar o mecanismo. A perda de três defeitos distintos e a ausência de estabilidade mantêm a versão 7 como referência.

Reexaminamos 658 pareceres das primeiras 214 sessões. Dos 194 com horários em formato ISO, nove em seis sessões tinham sinais de conversão durante a leitura. Quatro revisores cegos conferiram os textos originais nos planos ou nas observações. Oito classificações foram mantidas. No outro caso, a leitura original ocultava a entrada +05:75. O revisor confirmou que o sistema aceitou 75 minutos no deslocamento do fuso e o converteu para 375 minutos, o mesmo valor de +06:15. O resultado se repetiu nas duas variantes. Essa revisão acrescentaria um problema distinto à versão 16, de 13 para 14 contra 16 da versão 7. Se também retirarmos o acerto histórico contestado em outra revisão, seriam 13. As tabelas preservam o julgamento original. Essa mudança não altera os acertos históricos nem a escolha da referência.

## Recomendações de leitura e descoberta

Os investigadores escolhiam o primeiro teste antes de receber as sugestões intermediárias. A versão 14 tentou tornar essas sugestões mais variadas. Para conferir o efeito, comparamos 12 investigações novas, três para cada versão em cada um dos dois sistemas históricos de desenvolvimento. Seis revisores avaliaram os pares e outros dois agruparam os sintomas sem saber a versão. Houve 65 relatos e 21 defeitos distintos confirmados. Quatorze apareceram nas duas versões, três só na 7 e quatro só na 14.

Cada versão descobriu uma vez a mesma falha na exportação de uma duração. Mudar o sistema de numeração fazia os dígitos do formato de intercâmbio mudarem também. Os investigadores isolaram a diferença com um controle e a revisão corrigida passou. As duas investigações já tinham previsto esse caso no primeiro ensaio, antes da nova recomendação. Uma asserção interrompida na 7 e um erro de execução na 14 exigiram nova verificação, concluída no terceiro e no quarto ensaios, respectivamente. Nas outras quatro investigações desse sistema o alvo escapou. A precisão da opacidade na conversão de cores escapou nas seis investigações do outro sistema. Houve outras verificações de cor, sem comprovação desse desvio específico.

A versão 7 teve 29 relatos confirmados de 30 e a 14 teve 32 de 35. Nenhum relato foi refutado ou classificado como duplicata. A reprodução ficou em 96,7% e 91,4%, abaixo da meta de 98%. As duas recuperaram um alvo em seis oportunidades e nenhum dos dois alvos apareceu nas três repetições. Não houve controles saudáveis nesta rodada. A 14 economizou um minuto e 15 segundos no tempo somado, consumindo mais 219.368 tokens quando se inclui o cache.

Cada versão gerou 24 indicações de leitura. Nos resultados devolvidos pelos comandos dos agentes foi possível reconhecer a chave exata de 16 na versão 7 e 23 na 14. Resumos parciais podem esconder o restante. Em nove sessões o catálogo de operações permitiu comparar as duas regras com as mesmas decisões. Em três outras o plano mudou depois de começar a execução. Elas permanecem no placar de descoberta.

Das sugestões nessas nove sessões, 17 de 20 na versão 7 e seis de 16 na 14 repetiam uma das seis primeiras indicações. A operação apareceu no ensaio seguinte em seis de 20 e quatro de 16, respectivamente. Só uma indicação teve leitura posterior do arquivo antes do próximo ensaio, na versão 7, e o arquivo já tinha sido consultado. As amostras têm tamanhos diferentes e a coincidência não demonstra que a pista motivou a escolha. A vantagem de um defeito distinto, com mais inconclusivos e sem avanço em acertos históricos, não justificou instalar a 14.

## Como escolher o próximo ensaio

A proposta 13 pediu ao investigador que citasse um passo anterior, dissesse qual erro ainda poderia ter passado e escolhesse entre mudar uma condição e observar outra consequência. Quatro revisores independentes avaliaram os relatos e outros quatro julgaram as escolhas sem conhecer as versões. As duas versões receberam a mesma missão em cada par, com o texto corrigido em D2. Os números comparam oito sessões novas em quatro blocos de desenvolvimento. Não são uma repetição da prova reservada.

A versão 7 confirmou 16 defeitos distintos e a 13 confirmou 11. Nove foram comuns. A 7 encontrou sete exclusivos e a 13 encontrou dois, ambos na exportação de datas. Um deles envolvia perda da fração de segundo e o outro, dois instantes diferentes que se tornavam indistinguíveis. Em cada versão, um acerto veio do alvo sintético e o restante de descobertas adicionais. Ambas perderam os dois alvos históricos. O controle teve descobertas adicionais sem falso alerta nas duas versões.

Na validação de cores, os dois investigadores testaram espaços e separadores dos canais. Nenhum verificou a precisão da opacidade. No outro caso, os ensaios cobriram a criação e a normalização de durações. A combinação da saída de horário com a configuração regional ficou de fora. Houve perdas de comprovação fora desses alvos. Na transferência de estoque, por exemplo, uma asserção sobre o saldo inicial impediu a versão 13 de reproduzir um problema posterior na tela.

As 16 decisões posteriores ao primeiro ensaio da versão 13 citaram um passo verificável. Na 7 nenhuma citou o número do passo. Ainda assim, 15 das 16 decisões da 7 e as 16 da 13 trataram de uma lacuna observada. Os revisores identificaram oito expansões de hipótese na 7 e nove na 13. Houve seis e quatro confirmações, uma e três recuperações e uma decisão sem vínculo demonstrado na 7. A referência ao passo tornou a escolha mais fácil de conferir. Ela não demonstrou um aumento consistente de novas ideias.

A 7 teve dois inconclusivos em 18 relatos, a 13 teve três em 14. Não houve refutações, duplicatas ou erros técnicos nos ensaios e nas reproduções. Houve 20 e 22 asserções não alcançadas e dois e três erros em comandos. Na sessão A190, dois avisos de escopo foram revisados separadamente. O nome que motivou os avisos era uma variável local para selecionar uma tabela da interface nos ensaios 3 e 4. A auditoria preserva as contagens originais e vincula a revisão aos dois comandos específicos.

A versão 7 usou 3.305.829 tokens em 15 min 20 s somados. A 13 usou 3.114.089 em 16 min 04 s. A eficiência caiu de 4,84 para 3,53 defeitos distintos por milhão de tokens. Apesar da redução no total com cache, a 13 usou mais entrada nova e mais saída. Mantivemos a 7. Cada versão teve uma tentativa por bloco, insuficiente para medir estabilidade.

## Descoberta em sistemas com testes existentes

Em 18 pares de investigações abertas, a melhoria 7 confirmou oito defeitos distintos e a 12 confirmou 11. Ambas encontraram os quatro alvos inseridos ao menos uma vez. O restante veio de quatro e sete problemas adicionais, respectivamente. Os três exclusivos da 12 ocorreram em produção industrial. Um clique em outra ordem era ignorado durante a atualização, reabrir uma ordem mostrava um histórico desatualizado e repetir um estorno após uma mensagem de erro podia remover outro registro. Cada um só apareceu uma vez. No sistema de ensino houve empate em cinco problemas distintos.

A 7 comprovou os alvos nas 12 oportunidades. A 12 conseguiu 11 em 12. Em 11 pares ambas acertaram. Na outra tentativa, o investigador da 12 previu e observou o conflito de sala, mas na versão corrigida uma falha técnica interrompeu a prova logo após a recusa da reserva. O teste de conflito por responsável não substitui o de sala. A estabilidade caiu de quatro para três alvos em quatro. Dois acertos da 7 exigiram conferir a frequência antes de uma falha posterior no rascunho. A tela mostrava 1 de 2 na afetada e 2 de 3 na corrigida. Se dependêssemos só do resultado final da execução, a contagem seria 10 para a 7 e 11 para a 12.

Nenhum relato foi refutado e não houve duplicatas dentro da mesma sessão. Houve seis controles por versão sem falso alerta. Foram aceitos e reproduzidos 26 de 32 relatos da 7 e 29 de 39 da 12. Os inconclusivos passaram de 6 em 32 para 10 em 39. A precisão entre relatos decididos foi de 100% para ambas, com uma parcela relevante ainda sem decisão.

Três revisores trataram de forma diferente a perda de texto não salvo após uma ação em outro formulário. Seis relatos foram aceitos e 11 ficaram inconclusivos. Uma revisão independente do contrato não encontrou garantia de preservação do rascunho. Com essa leitura conservadora, a 7 tem sete defeitos distintos, 23 relatos aceitos e nove inconclusivos. A 12 tem dez distintos, 26 relatos aceitos e 13 inconclusivos. Os pareceres originais estão preservados.

Os 36 investigadores leram os testes antes da primeira execução. A 7 mostrou pistas de teste em nove sessões e a 12 em sete. Dois avaliadores, sem conhecer as versões, encontraram evidência de que o investigador citou uma garantia da suíte e testou uma consequência além dela em seis sessões da 7 e cinco da 12. Quatro por versão levaram ao acerto da regra examinada no mesmo ensaio. Nenhum dos três achados exclusivos da 12 apareceu nessa cadeia de evidência. Não é possível atribuir esses ganhos à nova localização de testes.

Em ensino, nenhuma sessão recebeu uma pista automática de teste. Os nomes escolhidos pelos investigadores não coincidiam com os das funções exportadas na comparação atual. Ignorando também os acentos, pelo menos um nome coincidiria em 13 das 18 sessões. Isso ajuda a localizar uma possível limitação da busca, sem provar que uma função encontrada pelo nome implementa a regra.

A versão 7 consumiu 13.092.666 tokens em 65 min 16 s somados e a 12 consumiu 12.794.108 em 67 min 55 s. A eficiência foi de 0,61 e 0,86 defeito distinto por milhão de tokens, incluindo cache. Houve oito e seis erros de execução, 18 e 16 erros na reprodução e 38 e 29 asserções interrompidas, respectivamente. A revisão não aceita como prova uma execução com erro técnico.

Mantivemos a 7. A 12 aumentou as descobertas e a eficiência neste recorte, mas perdeu estabilidade, teve mais inconclusivos e não foi comparada em revisões históricas. Os casos desta prova são sintéticos e não entram na taxa histórica.

## O acervo e a qualidade das missões

O inventário inicial tinha 89 famílias históricas candidatas e dez controles. Nas 222 sessões, oito dessas famílias já tinham sido usadas como alvos. Restam no máximo 81 sem uso direto. O valor pode cair ao separar mecanismos repetidos e defeitos que apareceram em outros relatos. Avaliação anterior e uso no desenvolvimento são informações diferentes.

Em um lote histórico complementar, 11 pares de revisões foram conferidos com dados sintéticos. Nove mostraram o defeito na revisão anterior e o resultado esperado na corrigida, com controles estáveis em duas repetições por revisão. Um par passou nas duas revisões em quatro fusos e outro ficou sem comprovação por uma dependência ausente no ambiente local. Falhas anteriores do carregador do laboratório foram preservadas. Essa triagem não verifica descoberta, gravidade, independência entre famílias ou alcance por uma missão completa. Os nove não foram adicionados ao placar.

Em 11 sessões anteriores de desenvolvimento, todas do mesmo bloco, o texto padrão de reprodução pedia um sintoma que não estava presente. As versões receberam a mesma missão em modo aberto, mas a instrução era contraditória. O preparo de novas sessões no laboratório agora substitui o texto padrão sem relato por um pedido de exploração e registra o ajuste. Um chamado com esse roteiro e sem descrição é recusado antes da investigação. A simulação em 222 missões antigas afetou somente as 11 identificadas. Os registros originais não mudaram. Nove verificações do laboratório passaram.

Nas 44 sessões de desenvolvimento, 12 cadastraram novos riscos após o início dos experimentos. Nas outras 32, observamos 38 experimentos com relato aceito cujos vínculos de verificação usavam apenas riscos já examinados. Desses 38, 37 tinham outra entrada ou outro ponto de observação para o risco. Mudar um endereço, seletor ou identificador também pode gerar essa diferença. É um indício de variação, sem medir criatividade diretamente.

A proposta 13 pede ao investigador que identifique um erro que ainda passaria pelo teste e compare duas opções. Ele pode mudar uma condição ou conferir outra consequência na próxima operação. O protótipo passou em 30 testes relacionados ao roteiro. A avaliação cega usa novas sessões para as duas versões.

Na pesquisa seguinte, observamos que a ferramenta voltava a sugerir operações destacadas no plano inicial. A proposta 14 mantém a mesma prioridade e a mesma quantidade de verificações no desempate. Em exploração aberta, dá preferência a uma operação que não estava entre as seis primeiras sugestões. A mudança preserva o comportamento de chamados.

Em 21 sessões históricas de desenvolvimento com um único plano inicial, a regra antiga reproduziu as 78 recomendações registradas. A nova reduziria as repetições de 65 para 43, com diferença em nove sessões. Outras cinco sessões com mais de um plano ficaram fora da simulação. O protótipo passou em 138 testes. A simulação mantém fixas as decisões posteriores dos investigadores, por isso não mede aumento de descoberta.

Na preparação de novas avaliações, o laboratório passou a verificar a integridade de mais 12 extensões de código e de testes. Antes da correção, 24 mudanças simuladas em arquivos de QA não alteravam o resumo usado para comparar cópias. Depois, os 11 testes selecionados do laboratório passaram. Os estudos anteriores mantêm o operador original e a conferência separada dos arquivos autorizados de cada sessão.

Duas novas aplicações sintéticas de reserva exercitam regras em Python e TypeScript. Cada uma tem cinco famílias candidatas e um controle, com 72 verificações de preparação. Em cada matriz, dez divergências previstas e 62 resultados esperados foram conferidos. As seis suítes de cada aplicação passaram. Na segunda aplicação foi preciso corrigir o seletor da prova de navegador e a tentativa inicial foi guardada. Esses números medem a preparação do laboratório. A independência entre famílias, a gravidade e a descoberta pela skill continuam pendentes.

Em 26 investigações históricas de desenvolvimento, 262 das 342 leituras de código pelo comando de leitura aconteceram antes do primeiro ensaio. A versão 15 passou a sugerir uma comparação já no planejamento. Se o investigador citou duas partes do produto e planejou verificar um cálculo na primeira, o guia sugere conferir se a segunda também faz esse cálculo e se as regras deveriam coincidir. A ferramenta indica até dois pares de locais para leitura quando encontra declarações com o mesmo nome. A comparação depende do contrato de cada parte e não gera crédito de cobertura.

Um autor independente preparou 24 exemplos em JavaScript, TypeScript, Python, Java, C# e Go. A versão 15 localizou uma das 12 comparações válidas e sugeriu uma função local em um dos 12 controles. Corrigimos o reconhecimento de assinaturas, incluindo declarações em várias linhas, e a identificação da classe à qual o método pertence. A versão 16 acertou os 24 exemplos já conhecidos.

Em outra amostra de 24 exemplos de um segundo autor, aberta com as versões congeladas, a 15 localizou duas das 12 comparações e fez duas sugestões indevidas nos 12 controles. A 16 localizou as 12 comparações e não indicou nenhum controle. Foram 142 testes automatizados aprovados na 15 e 146 na 16. Três arquivos que criam commits temporários continuaram fora da execução.

A amostra mede a localização de trechos em arquivos com nomes compatíveis com os componentes. A identificação ainda depende da linguagem, da estrutura do arquivo e das operações nomeadas pelo investigador. Na simulação das 26 sessões históricas, ambas geraram 20 sugestões em dez sessões de um único sistema. Só uma sessão recebeu um par diferente. A avaliação da versão 16 em investigações novas consta na seção de comparações entre componentes.

Em outra simulação, reconstituímos as oportunidades de sugestão após 316 ensaios em 64 sessões de desenvolvimento. A regra para combinar duas variações isoladas se aplicou em uma sessão. A regra para descartar respostas constantes ou cópias se aplicou em sete. Usamos os catálogos finais e os resultados de cada momento. A simulação não revela todas as combinações imaginadas pelos investigadores.

A candidata 17 parte da 7 e altera somente o roteiro. Antes de executar, o investigador procura uma escolha que seja irrelevante em um contexto e decisiva em outro. Se a regra sustentar essa diferença, ele escolhe um caso que a exponha e um controle. O estudo inclui aplicações de negócio sem depender da linguagem ou da disponibilidade de código. Foram aprovados 134 testes automatizados. A medição de descoberta está na seção sobre condições combinadas.

Dois curadores avaliaram separadamente o risco de exposição de 101 famílias e 14 controles em relação às 214 primeiras sessões. Compararam os candidatos com 231 agrupamentos anteriores. Das 81 famílias históricas, sete foram identificadas como expostas por pelo menos um dos revisores e seis ficaram em dúvida. Restaram 68 históricas e 20 sintéticas sem sinal de exposição pelos dois revisores. Dos controles, restaram 11. A gravidade recebeu uma classificação coincidente e conhecida em 68 das 88 famílias. Nenhuma foi reconhecida como crítica. Ainda é preciso verificar as novas sessões e concluir a admissão antes de contar esses casos como reserva qualificada.

Em 26 investigações anteriores de negócio, 19 dos 126 ensaios tiveram pelo menos um grupo de dados que mudou após uma ação sem que a segunda leitura desse grupo fosse verificada. A versão 18 indica as posições dos grupos alterados sem comparação prevista, apenas quando as leituras são compatíveis e há orçamento para continuar. A pessoa que investiga precisa conferir identidade e regra, inclusive para distinguir uma mudança normal de apresentação ou ordenação. A simulação da regra em 64 sessões sugeriu 25 posições em 19 ensaios de 13 investigações, todas em duas aplicações de negócio. Os 139 testes selecionados passaram. A comparação em 12 novas sessões está na seção sobre efeitos da ação.

Após 222 sessões, ampliamos a reserva com quatro sistemas independentes, com regras em Python, Java, TypeScript e JavaScript. Cada um tem cinco famílias positivas e um controle. Nas verificações de admissão, 248 de 288 resultados obedeceram às regras e as 40 divergências foram as previstas. Houve 228 verificações convencionais aprovadas. A primeira geração de um sistema foi preservada após um problema com uma entrada incompleta. A verificação da nova geração recomeçou do zero. Também foi preservada uma falha de importação durante a preparação de outro sistema.

Dois revisores compararam os 24 novos casos e dez anteriores que poderiam ter sido expostos com 249 grupos de evidências. Ambos mantiveram os 34 sem indício de exposição ou duplicidade. Com isso, o conjunto potencial passou para 108 famílias, sendo 68 históricas e 40 inseridas, mais 15 controles. Entre as históricas, sete outras foram excluídas por exposição e seis por dúvida. A gravidade tem acordo em 80 das 108 famílias. Nenhuma foi confirmada como crítica. Naquela etapa a quantidade alcançava o mínimo numérico para planejar a prova. A triagem posterior à terceira transferência reduziu esse total para 99 famílias potenciais, incluindo 50 em sistemas externos ao desenvolvimento. A elegibilidade final, a independência dos sistemas e as três investigações por alvo continuam pendentes.

A triagem de 222 investigações separou 19 famílias históricas em quatro sistemas reservados, 40 inseridas em oito sistemas reservados e 49 históricas em cinco sistemas já conhecidos. Somente os dois primeiros grupos podem compor a estimativa de transferência entre sistemas. Esta separação antecede a prova de descoberta.

Para a proposta 19, examinamos a escolha das entradas. Em um dos sistemas de desenvolvimento, cada uma das 11 operações observadas apareceu em pelo menos 22 das 27 sessões. Chegar à operação não demonstra que o investigador escolheu os dados necessários. Dois revisores avaliaram 80 planos sem conhecer a versão. Deram a mesma nota a 61. Ambos reconheceram uma origem funcional do dado ou estado em 58 e uma comparação entre formas de produzir o resultado em 22. O texto não revela tudo o que o investigador considerou. A proposta 19 orienta a reconstruir a origem da entrada em uma tarefa plausível e comparar o efeito no consumidor quando houver duas vias permitidas. Os 134 testes selecionados passaram. O efeito na descoberta foi medido em oito sessões na seção sobre a origem da entrada.

## O que os testes existentes deixam passar

Nas 44 sessões de desenvolvimento não havia arquivos reconhecidos como testes pelo localizador. As 22 investigações com fontes históricas somaram 163 pistas de código e nenhuma referência a teste. Assim, essas missões não medem a descoberta de lacunas em testes existentes.

A proposta 11 procura chamadas de operações em vez de aceitar um nome isolado em qualquer linha. O roteiro pede ao investigador que examine qual resultado incorreto ainda passaria pela verificação já escrita. Nos trechos usados para desenvolver a proposta, a localização correta passou de quatro para 11 em 11 chamadas e de três para sete em sete controles.

Em 24 novos exemplos de oito linguagens, preparados por um autor independente, a localização da chamada correta passou de cinco para nove em 12. Os controles corretos passaram de sete para oito em 12. As duas versões localizaram a decisão do código em 17 dos 24 exemplos. As sete perdas envolvem métodos com tipos explícitos em TypeScript, Java e C#. Quando a ferramenta não encontra a decisão, não recebe crédito pelo controle. O protótipo passou em 137 testes automatizados. Os exemplos são trechos de código sintéticos. Esta avaliação mede localização, sem comprovar aumento de defeitos descobertos.

A versão 12 passou a reconhecer métodos com tipos explícitos. Um teste novo detectou que o sinal de tipo opcional em C# podia ser confundido com a própria decisão. A análise passou a separar a assinatura e o corpo do método. A versão 12 acertou os 24 exemplos já conhecidos e passou nos 139 testes executados. Três arquivos que criam commits em repositórios temporários continuaram fora da execução.

Outro autor preparou 24 exemplos inéditos em sete linguagens, metade em Java, C# ou TypeScript. A versão 7 localizou quatro das 12 chamadas e acertou um dos 12 controles. A versão 11 chegou a seis chamadas e sete controles. A 12 acertou 11 de cada e não indicou nenhuma chamada errada. As duas perdas da 12 ocorreram em métodos de classe em Ruby. Os exemplos textuais não entram na contagem de defeitos.

Dois autores independentes prepararam novas aplicações de ensino e produção industrial com suítes de testes visíveis. As duas passaram pela admissão. Nas seis variantes de cada aplicação, os mesmos 13 e sete testes passaram, respectivamente para produção industrial e ensino. Foram 120 execuções dos 20 testes. A verificação independente das regras confirmou as 20 divergências previstas e os 124 resultados conformes. As primeiras tentativas de admissão ficaram preservadas após correções de seletores nos verificadores. Esses dados descrevem a preparação do laboratório.

## Limites da avaliação

Os [critérios de excelência](criterios-excelencia.md) pedem 100 famílias em pelo menos cinco sistemas, dez controles e três investigações por alvo. O inventário de candidatos não entra no denominador. Os quatro sistemas da prova histórica não cobrem todas as linguagens ou ambientes de produção. Outras cinco aplicações sintéticas de negócio foram avaliadas, cada uma com um controle. Cada comparação abrange apenas parte dos sistemas. Falta uma amostra de casos críticos com gravidade confirmada. A estabilidade exige acerto nas três tentativas. Um único acerto não demonstra estabilidade.

Nos testes automatizados do projeto passaram 132 testes da primeira melhoria, 135 da segunda, 136 da terceira, 137 da quarta e 135 da quinta. Na sexta passaram 132 e na sétima, 134. Três arquivos de teste que criam commits em repositórios temporários ficaram fora da execução. Esses testes verificam a ferramenta e não medem quantos defeitos ela descobre.
