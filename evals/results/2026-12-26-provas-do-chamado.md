# Provas do chamado no Mercado Demo · 26 de dezembro de 2026

[Roteiro e limites do experimento](../experiments/2026-12-26-provas-do-chamado.md)

## O que foi exercitado

No Windows, com SQLite e Chromium locais, os roteiros abriram o painel, receberam um lote pelo simulador do Zoho, iniciaram cada tentativa pelo botão e observaram as telas em duas larguras. As respostas vieram da CLI real do Claude, com Sonnet 5.6 na execução e na revisão e Opus 5.6 na coordenação do Pesado. O motor executou as operações permitidas contra o laboratório de vendas. Os três esforços usam chamados diferentes. A intensidade, os modelos e as durações não constituem um comparativo de qualidade.

As fontes locais de Git do perfil de demonstração são exemplos independentes da instalação. A busca ajuda a localizar trechos para investigar. A prova do comportamento vem das operações na versão registrada. Não houve alteração dos repositórios dos produtos nem envio ao Zoho real.

## Rodada inicial

O Leve teve quatro casos aprovados. O Moderado teve cinco do plano e quatro da revisão aprovados. O Pesado teve três falhas em nove casos do plano e uma em cinco do revisor. Tempos ativos de 3 min 11 s, 9 min 11 s e 11 min 19 s, respectivamente. A soma das estimativas dos três chamados foi US$ 0,87. A investigação de automação detectou um seletor obsoleto e uma divergência na busca. Uma execução adicional verificou a leitura da entrada da busca após correção.

A tela podia gravar outras vendas sintéticas e uma seleção parcial podia levar chamadas desmarcadas. A exportação também podia combinar o registro de uma repetição com as imagens de outra. Esses resultados motivaram isolamento por execução, regressões de privacidade e conferência da seleção e das legendas. A primeira coleção de mídia ficou fora da demonstração final. Uma captura do roteiro foi retomada após bloqueio de arquivo no Windows. As investigações não foram iniciadas de novo por isso.

## Nova instalação e dados novos

Na versão 4.18.2 o Pesado ocupou a base A, o Moderado rodou na B e o Leve aguardou a A. Cada investigação teve uma única solicitação de início. A fila é relevante para o tempo de espera, mesmo nos chamados leves.

| Chamado | Esforço | Plano | Revisão adicional | Execuções | Tempo ativo | Tempo de agentes | Estimativa |
|---|---|---|---|---:|---:|---:|---:|
| Saldo após edição | Leve | 5 passaram | sem revisor | 5 | 3 min 39 s | 41 s | US$ 0,12 |
| Filtro por data | Moderado | 5 passaram | 5 passaram | 13 | 10 min 31 s | 80 s | US$ 0,25 |
| Cancelamento sem estorno | Pesado | 8 passaram, 2 falharam | 4 passaram, 1 falhou | 20 | 10 min 29 s | 99 s | US$ 0,41 |

O saldo permaneceu igual após editar a observação. O filtro incluiu as datas das extremidades e excluiu dias vizinhos nas amostras. Os testes não cobriram fusos, horários próximos da meia-noite nem grandes volumes.

Na concorrência, três cenários e oito execuções mostraram a mesma classe de divergência. Dois cancelamentos de uma venda de R$ 150 geraram solicitações de R$ 300. Com três, o total foi R$ 450. O caso adicional do revisor gerou R$ 779,70 para R$ 259,90 pagos. A regra FIN-018 admite uma solicitação por pagamento. A falta de estorno descrita no chamado não foi reproduzida. O livro de saldo não comprova quantos créditos chegaram ao cliente. O laboratório não simula a liquidação bancária nem cobre atraso e recusa do gateway.

Na automação, a troca de `saldo-venda` por `saldo-atual` em uma cópia passou duas vezes com vendas novas e falhou sem cancelar a venda. A outra investigação apontou defeito funcional na busca pela observação com grafia diferente. A tela separou verificações executadas de sugestões do agente. As quatro chamadas de diagnóstico e hipóteses somaram cerca de US$ 0,14 pelas estimativas arredondadas da interface.

## Conferência do material

A amostra da nova instalação inclui CT-01 do Leve, CT-01 do Moderado e CT-06 do Pesado. Os roteiros fizeram 71, 161 e 159 verificações respectivamente, incluindo navegação, mídias e respostas da API. No Pesado foram reproduzidos por inteiro os vídeos das três execuções do caso. O relato do 4521 foi conferido e aprovado apenas no simulador. O comentário inclui o caso extra do revisor. A lista de anexos do relato simulado aponta as execuções do plano original. A entrega técnica permite selecionar também as provas dos casos adicionais.

As verificações de entrega passaram em 46 de 46 para o Pesado, 45 de 45 para o Moderado e 45 de 45 para o Leve. Elas cobrem cópia, edição simultânea em duas abas, seleção parcial, restauração e exportações em texto, PDF, Word e ZIP. No primeiro ensaio de cópia dos dois chamados maiores, o roteiro lia a área de transferência após meio segundo. Esperar a confirmação do painel antes de comparar o texto inteiro eliminou a falha. No Word, as 33, 10 e 5 imagens coincidiram com o conteúdo selecionado. No PDF da falha CT-06, tabela e imagens correspondem à venda V-119. Um download sem alterações aparecia como uma edição. O teste de regressão distingue a seleção automática de uma seleção com um anexo a menos.

## Reteste e continuidade

Na 4.18.3 o motor repetiu primeiro as falhas CT-06 e CT-07 e promoveu o achado RV-03 para CT-11, com o programa original do revisor. Os 11 casos do plano e os 5 adicionais passaram. A revisão confirmou as falhas retestadas. A opinião do revisor se refere a um subconjunto de 8 casos, incluindo os 3 alvos e os 5 casos adicionais. O tempo ativo foi 15 min 13 s, com 51 s de agentes e custo estimado de US$ 0,19. A prévia da nota de versão tratou da duplicidade nos cancelamentos simultâneos. Não foi aprovada nem publicada.

A proposta de teste permanente do CT-06, executada em laboratório temporário, acusou a falha na versão antiga e passou na nova. As propostas de regressão e de atualização da Biblioteca ficaram pendentes. O cenário exclusivo da revisão, em que apenas o revisor encontra uma diferença, continua inconclusivo até análise do QA.

## Limites de interpretação

Os valores são estimativas das chamadas das investigações. Não incluem desenvolvimento, ferramentas de revisão nem todos os recursos de máquina. A execução com gravação, os testes simultâneos na máquina e a fila pesam no tempo. Os roteiros de interface foram supervisionados. Não medimos economia de tempo humano. O mesmo laboratório e defeitos conhecidos foram usados nas rodadas. Esses números validam o percurso e os vínculos de evidência nesse ambiente. Não estimam a capacidade de descobrir defeitos desconhecidos nem o ganho de usar mais agentes. Uma comparação de eficácia exigiria outros sistemas, avaliação cega e contabilização das tentativas inconclusivas.

## Falhas de gravação no reteste

A inspeção das 60 execuções das duas versões encontrou 3 gravações interrompidas entre as 22 do reteste. Em CT-08, CT-11 (segunda execução) e RV-01, o laboratório conservou o resultado mesmo sem todos os cliques. A tela identifica a interrupção. O roteiro original de vídeo de CT-11 teve 141 de 142 verificações porque exigia atalho para um clique não gravado. Uma segunda conferência dirigida verificou que a própria venda V-171 exibe os dois efeitos sem clique, sem salto indevido no vídeo e com o aviso de interrupção. Foram 145 de 145. A entrega do reteste passou em 47 verificações.

Os três programas rodaram separadamente na 4.18.3 em bases novas com uma venda nova por laboratório. Os resultados coincidiram, descontados os identificadores. Os três vídeos complementares têm 27 imagens e foram validados no Chromium. Em CT-08 as telas idênticas de cancelamento repetido exigiram conferir a sequência dos quadros, porque procurar apenas a maior semelhança sem respeitar a ordem escolhia o quadro do passo anterior. As filmagens complementares documentam novas execuções. Elas não recuperam os trechos perdidos nem determinam a causa das interrupções.
